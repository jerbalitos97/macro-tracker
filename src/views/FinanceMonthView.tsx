import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button, Sheet, snack } from '../components/ui'
import { Choices, Danger, FinanceFrame, Hero, Input, MoneyInput, OK, Row, Save, Section, WARN } from '../components/finance/parts'
import { ledgerDo } from '../lib/finance/store'
import {
  buildMonth, buildWeeks, cents, chargeOpen, currentMonth, currentWeek, defaultEnd, expectedOnCard, fundBalance, newId,
  openCharges, roleAmount, weekLeft,
} from '../lib/finance/model'
import type { Charge, Cover, Ledger, Month, Plan, Week, WindfallPart } from '../lib/finance/types'
import { dm, editEur, eur, parseEur, span } from '../lib/finance/format'
import { addDays, toISO } from '../lib/dates'

type Open =
  | { k: 'log' } | { k: 'week'; week: Week } | { k: 'charge'; id: string } | { k: 'check'; card: string }
  | { k: 'windfall' } | { k: 'month' } | null

/** Maksajat: viikkoraha, kassat ja muut. Sama lista kirjauksessa ja katteessa. */
function payers(plan: Plan, week: Week | null): { id: string; name: string; fundId?: string; weekId?: string }[] {
  return [
    ...(week ? [{ id: 'week', name: 'Viikkoraha', weekId: week.id }] : []),
    ...plan.funds.map((f) => ({ id: `f:${f.id}`, name: f.name, fundId: f.id })),
    ...plan.payers.map((n) => ({ id: `p:${n}`, name: n })),
  ]
}
const toCover = (p: { name: string; fundId?: string; weekId?: string }, amount: number): Cover =>
  ({ id: newId(), name: p.name, amount, fundId: p.fundId, weekId: p.weekId })

export function FinanceMonthView() {
  const [open, setOpen] = useState<Open>(null)
  const today = toISO(new Date())
  const close = () => setOpen(null)

  return (
    <FinanceFrame>
      {({ plan, ledger }) => {
        const month = currentMonth(ledger)
        const week = currentWeek(month)
        const shown = open?.k === 'charge' ? ledger.charges.find((c) => c.id === open.id) : undefined
        return (
          <>
            {month ? <MonthBody plan={plan} ledger={ledger} month={month} week={week} today={today} setOpen={setOpen} /> : (
              <Section title="Ei avointa kuukautta" sub={<p className="mb-3 text-[14px] text-fg-muted">Avaa kuukausi palkkapäivänä. Viikkorahat, yleiskulut ja siirrot tulevat suunnitelmasta.</p>}>
                <div className="flex"><Button type="button" onClick={() => setOpen({ k: 'month' })}>Avaa kuukausi</Button></div>
              </Section>
            )}

            {month && (
              <button
                type="button"
                onClick={() => setOpen({ k: 'log' })}
                className="fixed bottom-[calc(98px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-224px))] z-20 flex h-14 items-center gap-2 rounded-[18px] bg-gradient-to-br from-cyan to-blue px-5 text-[15px] font-semibold text-bg shadow-[0_10px_28px_-10px_rgba(34,211,238,0.65)]"
              >
                <Plus size={22} aria-hidden /> Kirjaa
              </button>
            )}

            <Sheet open={open?.k === 'log'} onClose={close} title="Kirjaa">
              <LogForm plan={plan} week={week} today={today} onDone={close} />
            </Sheet>
            <Sheet open={open?.k === 'week'} onClose={close} title="Sulje viikko">
              {open?.k === 'week' && month && <WeekForm plan={plan} ledger={ledger} month={month} week={open.week} today={today} onDone={close} />}
            </Sheet>
            <Sheet open={!!shown && !shown.void && !shown.settled} onClose={close} title={shown && `${shown.name} ${eur(shown.amount)}`}>
              {shown && <ChargeForm charge={shown} plan={plan} week={week} today={today} onDone={close} />}
            </Sheet>
            <Sheet open={open?.k === 'check'} onClose={close} title={open?.k === 'check' ? `Täsmäytä ${open.card}` : ''}>
              {open?.k === 'check' && <CheckForm ledger={ledger} card={open.card} today={today} />}
            </Sheet>
            <Sheet open={open?.k === 'windfall'} onClose={close} title="Jaa lisätulo">
              {month && <WindfallForm plan={plan} month={month} today={today} onDone={close} />}
            </Sheet>
            <Sheet open={open?.k === 'month'} onClose={close} title="Avaa kuukausi">
              <MonthForm plan={plan} prev={month} today={today} onDone={close} />
            </Sheet>
          </>
        )
      }}
    </FinanceFrame>
  )
}

function MonthBody({ plan, ledger, month, week, today, setOpen }: {
  plan: Plan; ledger: Ledger; month: Month; week: Week | null; today: string; setOpen: (o: Open) => void
}) {
  const left = week ? weekLeft(ledger, week) : 0
  const idx = week ? month.weeks.indexOf(week) + 1 : 0
  const paid = cents(month.bills.filter((b) => b.paid).reduce((a, b) => a + b.amount, 0))
  const billTotal = cents(month.bills.reduce((a, b) => a + b.amount, 0))
  // Maksamattomat ensin, päivättömät niiden perään; kuitatut loppuun.
  const bills = [...month.bills].sort((a, b) =>
    Number(!!a.paid) - Number(!!b.paid) || (a.date ?? '9').localeCompare(b.date ?? '9'))
  const undone = month.transfers.filter((t) => !t.done)
  const cards = plan.cards.filter((c) => c !== 'Debit' && (c === plan.cards.find((x) => x !== 'Debit') || openCharges(ledger, c).length))
  const [showDone, setShowDone] = useState(false)
  const over = today > month.end || !week

  return (
    <>
      <Hero>
        <span className="text-[14px] text-[#d1fae5]">
          {week ? `Viikko ${idx}, ${span(week.start, week.end)}${week.label ? ` ${week.label}` : ''}` : span(month.start, month.end)}
        </span>
        <span className="num-display text-[56px] leading-[62px]">{week ? eur(left) : 'Valmis'}</span>
        <span className="text-[14px] text-[#d1fae5]">
          {week ? `${left < 0 ? 'yli' : 'jäljellä'}, viikkoraha ${eur(week.budget)}` : 'Kaikki viikot on suljettu'}
        </span>
        <div className="mt-4 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${month.weeks.length}, minmax(0, 1fr))` }}>
          {month.weeks.map((w, i) => {
            const label = `Viikko ${i + 1}${w.closed ? `, suljettu, jäi ${eur(w.closed.left)}` : `, ${eur(w.budget)}`}`
            return (
              <div
                key={w.id}
                aria-label={label}
                className={`flex min-h-14 flex-col items-center justify-center rounded-[14px] border text-[12px] text-[#d1fae5] ${
                  w === week ? 'border-[#6ee7b7] bg-[rgba(52,211,153,0.24)]' : 'border-transparent bg-[rgba(5,6,12,0.38)]'
                }`}
              >
                <span className="text-[16px] font-medium text-white">{w.closed ? '✓' : editEur(w.budget)}</span>
                vko {i + 1}
              </div>
            )
          })}
        </div>
        {week && (
          <div className="mt-3.5 flex">
            <Button type="button" variant="secondary" onClick={() => setOpen({ k: 'week', week })}>
              {today > week.end ? `Viikko ${idx} päättyi, sulje se` : `Sulje viikko ${idx}`}
            </Button>
          </div>
        )}
      </Hero>

      {over && (
        <div className="flex"><Button type="button" onClick={() => setOpen({ k: 'month' })}>Palkkapäivä: avaa uusi kuukausi</Button></div>
      )}

      {undone.length === 0 && !showDone && month.transfers.length > 0 && (
        <Section title="Siirrot" right={<button type="button" className="text-[14px] font-semibold text-accent" onClick={() => setShowDone(true)}>Näytä</button>} sub={<p className={`text-[14px] ${OK}`}>Kaikki siirretty</p>} />
      )}
      {(undone.length > 0 || showDone) && month.transfers.length > 0 && (
        <Section
          title="Siirrot"
          right={`${month.transfers.length - undone.length} / ${month.transfers.length}`}
          sub={<p className="text-[14px] text-fg-muted">Siirrä pankissa ja kuittaa tässä.</p>}
        >
          {month.transfers.map((t) => (
            <Row
              key={t.id} title={t.name} sub={t.note} right={eur(t.amount)} checked={!!t.done}
              onClick={() => ledgerDo({ type: 'setTransfers', monthId: month.id, ids: [t.id], date: t.done ? null : today })}
            />
          ))}
          {undone.length > 0 && <div className="mt-2 flex">
            <Button
              type="button" variant="secondary"
              onClick={() => {
                const ids = undone.map((t) => t.id)
                ledgerDo({ type: 'setTransfers', monthId: month.id, ids, date: today })
                snack({ text: `${ids.length} siirtoa kuitattu`, onAction: () => ledgerDo({ type: 'setTransfers', monthId: month.id, ids, date: null }) })
              }}
            >
              Kuittaa kaikki
            </Button>
          </div>}
        </Section>
      )}

      {cards.map((card) => {
        const list = openCharges(ledger, card)
        const un = cents(list.reduce((a, c) => a + chargeOpen(c), 0))
        return (
          <Section
            key={card} title={card} right={eur(cents(list.reduce((a, c) => a + c.amount, 0)))}
            sub={<p className={`text-[14px] ${un ? WARN : OK}`}>{!list.length ? 'Ei avoimia ostoksia' : un ? `${eur(un)} ilman maksajaa` : 'Kaikelle on maksaja'}</p>}
          >
            {list.map((c) => (
              <Row
                key={c.id} title={c.name}
                sub={c.covers.length ? c.covers.map((x) => `${x.name} ${eur(x.amount)}`).join(' + ') : 'Valitse mistä maksetaan'}
                right={<span className={chargeOpen(c) ? WARN : ''}>{eur(c.amount)}</span>}
                onClick={() => setOpen({ k: 'charge', id: c.id })}
              />
            ))}
            <div className="mt-2 flex">
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen({ k: 'check', card })}>Täsmäytä pankin saldoon</Button>
            </div>
          </Section>
        )
      })}

      {month.bills.length > 0 && (
        <Section title="Yleiskulut" right={`${eur(paid)} / ${eur(billTotal)}`}>
          {bills.map((b) => {
            const due = !b.paid && b.date && b.date <= today
            return (
              <Row
                key={b.id} title={b.name} checked={!!b.paid} right={eur(b.amount)}
                sub={(b.date || b.via) && (
                  <span className={due ? WARN : ''}>
                    {[b.date && (b.date === today && !b.paid ? 'Tänään' : dm(b.date)), b.via].filter(Boolean).join(', ')}
                  </span>
                )}
                onClick={() => ledgerDo({ type: 'toggleBill', monthId: month.id, billId: b.id, date: b.paid ? null : today })}
              />
            )
          })}
        </Section>
      )}

      {month.windfalls.filter((w) => !w.void).map((w) => (
        <Section key={w.id} title={w.name} right={eur(w.amount)}>
          {w.parts.map((p) => <Row key={p.id} title={p.name} right={eur(p.amount)} />)}
          <div className="flex justify-center">
            <Danger onClick={() => {
              ledgerDo({ type: 'voidWindfall', monthId: month.id, id: w.id, void: true })
              snack({ text: `${w.name} poistettu`, onAction: () => ledgerDo({ type: 'voidWindfall', monthId: month.id, id: w.id, void: false }) })
            }}>Poista lisätulo</Danger>
          </div>
        </Section>
      ))}
      <div className="flex"><Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen({ k: 'windfall' })}>Jaa lisätulo</Button></div>
    </>
  )
}

function LogForm({ plan, week, today, onDone }: { plan: Plan; week: Week | null; today: string; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [name, setName] = useState('')
  const [card, setCard] = useState(plan.cards.find((c) => c !== 'Debit') ?? 'Debit')
  const [src, setSrc] = useState('later')
  const n = parseEur(amount)
  const debit = card === 'Debit'
  const options = [...(debit ? [] : [{ id: 'later', name: 'Päätän myöhemmin' }]), ...payers(plan, week)]
  const picked = options.find((o) => o.id === src)

  const save = () => {
    if (!n || !picked) return
    const covers = picked.id === 'later' ? [] : [toCover(picked, n)]
    const id = newId()
    // Debit on jo maksettu: raha lähti tililtä samalla hetkellä.
    ledgerDo({
      type: 'addCharge',
      charge: { id, date: today, name: name.trim() || 'Nimetön ostos', amount: n, card, covers, settled: debit ? today : undefined },
    })
    snack({ text: `${eur(n)} kirjattu`, onAction: () => ledgerDo({ type: 'voidCharge', id, void: true }) })
    onDone()
  }

  return (
    <div className="flex flex-col gap-4">
      <MoneyInput label="Summa, €" big autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Input label="Mitä" placeholder="Esim. lounas" value={name} onChange={(e) => setName(e.target.value)} />
      <Choices
        label="Millä maksoit" value={card} options={plan.cards.map((c) => ({ id: c, name: c }))}
        onPick={(c) => {
          setCard(c)
          if (c === 'Debit' && src === 'later') setSrc(week ? 'week' : '')
        }}
      />
      <Choices label="Mistä rahat" value={src} options={options} onPick={setSrc} />
      <Save disabled={!n || !picked} onClick={save}>Tallenna</Save>
    </div>
  )
}

function ChargeForm({ charge, plan, week, today, onDone }: { charge: Charge; plan: Plan; week: Week | null; today: string; onDone: () => void }) {
  const open = chargeOpen(charge)
  // null = ehdota avointa summaa; se muuttuu jokaisen lisätyn katteen jälkeen.
  const [text, setText] = useState<string | null>(null)
  const n = parseEur(text ?? editEur(open))
  return (
    <div className="flex flex-col gap-4">
      {charge.covers.length > 0 && (
        <div>
          {charge.covers.map((c) => (
            <div key={c.id} className="flex min-h-[52px] items-center gap-3 border-t border-white/[0.08] first:border-t-0">
              <span className="flex-1 text-[16px]">{c.name}</span>
              <span className="tabular-nums">{eur(c.amount)}</span>
              <button
                type="button" className="min-h-11 rounded-full px-3 text-[14px] font-semibold text-accent"
                aria-label={`Poista maksaja ${c.name}`}
                onClick={() => ledgerDo({ type: 'removeCover', chargeId: charge.id, coverId: c.id })}
              >
                Poista
              </button>
            </div>
          ))}
        </div>
      )}
      {open > 0 ? (
        <>
          <MoneyInput label={`Kattamatta ${eur(open)}, lisää summa`} value={text ?? editEur(open)} onChange={(e) => setText(e.target.value)} />
          <Choices
            label="Mistä maksetaan" options={payers(plan, week)}
            onPick={(id) => {
              const p = payers(plan, week).find((x) => x.id === id)
              if (!p || !n) return
              ledgerDo({ type: 'addCover', chargeId: charge.id, cover: toCover(p, Math.min(n, open)), date: today })
              setText(null)
            }}
          />
        </>
      ) : (
        <Save onClick={() => {
          ledgerDo({ type: 'settleCharge', id: charge.id, date: today })
          snack({ text: `${charge.name} maksettu kortille`, onAction: () => ledgerDo({ type: 'settleCharge', id: charge.id, date: null }) })
          onDone()
        }}>Maksettu kortille</Save>
      )}
      <Danger onClick={() => {
        ledgerDo({ type: 'voidCharge', id: charge.id, void: true })
        snack({ text: `${charge.name} poistettu`, onAction: () => ledgerDo({ type: 'voidCharge', id: charge.id, void: false }) })
        onDone()
      }}>Poista kirjaus</Danger>
    </div>
  )
}

function WeekForm({ plan, ledger, month, week, today, onDone }: {
  plan: Plan; ledger: Ledger; month: Month; week: Week; today: string; onDone: () => void
}) {
  const left = weekLeft(ledger, week)
  const [over, setOver] = useState(left < 0)
  const [text, setText] = useState(editEur(Math.abs(left)))
  const [fund, setFund] = useState(plan.weekFundId ?? plan.funds[0]?.id)
  const n = parseEur(text)
  const unknown = fund !== undefined && fundBalance(ledger, fund) === null
  return (
    <div className="flex flex-col gap-4">
      <Choices
        label="Miten viikko meni" value={over ? 'over' : 'left'} onPick={(v) => setOver(v === 'over')}
        options={[{ id: 'left', name: 'Jäi rahaa' }, { id: 'over', name: 'Meni yli' }]}
      />
      <MoneyInput label={over ? 'Paljonko yli, €' : 'Paljonko jäi, €'} big value={text} onChange={(e) => setText(e.target.value)} />
      {plan.funds.length > 0 && (
        <Choices label={over ? 'Mistä ylitys otetaan' : 'Minne jämä menee'} value={fund} onPick={setFund} options={plan.funds.map((f) => ({ id: f.id, name: f.name }))} />
      )}
      {unknown && <p className={`text-[14px] ${WARN}`}>Tämän kassan saldoa ei ole annettu. Summa jää muistiin, mutta saldo näkyy vasta kun annat sen Kassat-välilehdellä.</p>}
      <Save disabled={n === null} onClick={() => {
        if (n === null) return
        ledgerDo({ type: 'closeWeek', monthId: month.id, weekId: week.id, left: over ? -n : n, fundId: fund, date: today })
        snack({ text: 'Viikko suljettu', onAction: () => ledgerDo({ type: 'reopenWeek', monthId: month.id, weekId: week.id }) })
        onDone()
      }}>Sulje viikko</Save>
    </div>
  )
}

function CheckForm({ ledger, card, today }: { ledger: Ledger; card: string; today: string }) {
  const [bank, setBank] = useState('')
  const exp = expectedOnCard(ledger, card, today)
  const total = cents(exp.charges + exp.bills)
  const n = parseEur(bank)
  const diff = n === null ? null : cents(n - total)
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Row title="Kirjatut ostokset" right={eur(exp.charges)} />
        <Row title="Erääntyneet yleiskulut" right={eur(exp.bills)} />
        <Row title="Kortilla pitäisi olla" right={eur(total)} />
      </div>
      <MoneyInput label="Käytetty määrä pankissa, €" value={bank} onChange={(e) => setBank(e.target.value)} />
      <p role="status" className={`min-h-6 text-[16px] ${diff !== null && Math.abs(diff) < 1 ? OK : WARN}`}>
        {diff === null ? '' : Math.abs(diff) < 1 ? 'Täsmää.' : diff > 0
          ? `${eur(diff)} on kortilla mutta ei kirjattuna.`
          : `Kirjattuna on ${eur(-diff)} enemmän kuin kortilla.`}
      </p>
    </div>
  )
}

function WindfallForm({ plan, month, today, onDone }: { plan: Plan; month: Month; today: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [parts, setParts] = useState<WindfallPart[]>([])
  const [text, setText] = useState<string | null>(null)
  const [other, setOther] = useState('')
  const total = parseEur(amount)
  const rest = total === null ? 0 : cents(total - parts.reduce((a, p) => a + p.amount, 0))
  const n = parseEur(text ?? editEur(Math.max(0, rest)))
  const add = (label: string, fundId?: string) => {
    if (!n || rest <= 0) return
    setParts([...parts, { id: newId(), name: label, amount: Math.min(n, rest), fundId }])
    setText(null)
    setOther('')
  }
  return (
    <div className="flex flex-col gap-4">
      <Input label="Mistä" placeholder="Esim. bonus" value={name} onChange={(e) => setName(e.target.value)} />
      <MoneyInput label="Summa, €" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {parts.length > 0 && (
        <div>
          {parts.map((p) => (
            <Row key={p.id} title={p.name} right={
              <>{eur(p.amount)}<button type="button" aria-label={`Poista ${p.name}`} className="ml-2 min-h-11 px-2 text-[14px] font-semibold text-accent" onClick={() => setParts(parts.filter((x) => x !== p))}>Poista</button></>
            } />
          ))}
        </div>
      )}
      {rest > 0 && (
        <>
          <MoneyInput label={`Jakamatta ${eur(rest)}, lisää osa`} value={text ?? editEur(rest)} onChange={(e) => setText(e.target.value)} />
          <Choices label="Minne" options={plan.funds.map((f) => ({ id: f.id, name: f.name }))} onPick={(id) => add(plan.funds.find((f) => f.id === id)!.name, id)} />
          <div className="flex items-end gap-2">
            <div className="flex-1"><Input label="Tai muu kohde" value={other} onChange={(e) => setOther(e.target.value)} /></div>
            <Button type="button" variant="action" disabled={!other.trim()} onClick={() => add(other.trim())}>Lisää</Button>
          </div>
        </>
      )}
      {rest < 0 && <p className="text-[14px] text-danger">Osat ovat {eur(-rest)} yli summan.</p>}
      <Save disabled={!total || rest !== 0} onClick={() => {
        if (!total) return
        ledgerDo({ type: 'addWindfall', monthId: month.id, windfall: { id: newId(), date: today, name: name.trim() || 'Lisätulo', amount: total, parts } })
        snack('Lisätulo jaettu')
        onDone()
      }}>Tallenna</Save>
    </div>
  )
}

function MonthForm({ plan, prev, today, onDone }: { plan: Plan; prev: Month | null; today: string; onDone: () => void }) {
  const [start, setStart] = useState(prev && prev.end >= today ? addDays(prev.end, 1) : today)
  const [end, setEnd] = useState(() => defaultEnd(start))
  const [budgets, setBudgets] = useState<Record<string, string>>({})
  const living = roleAmount(plan, 'living')
  const valid = !!start && !!end && start <= end && (!prev || start > prev.start)
  const weeks = valid ? buildWeeks(start, start, end, living) : []
  const edited = weeks.map((w) => ({ ...w, budget: parseEur(budgets[w.id] ?? editEur(w.budget)) }))
  const total = cents(edited.reduce((a, w) => a + (w.budget ?? 0), 0))
  const openWeeks = prev?.weeks.filter((w) => !w.closed).length ?? 0
  const unpaid = prev?.bills.filter((b) => !b.paid).length ?? 0
  const ok = valid && edited.every((w) => w.budget !== null) && !openWeeks

  return (
    <div className="flex flex-col gap-4">
      {openWeeks > 0 && <p className={`text-[14px] ${WARN}`}>Sulje ensin nykyisen kuukauden viikot. Avoinna: {openWeeks}.</p>}
      {unpaid > 0 && <p className={`text-[14px] ${WARN}`}>Yleiskuluja kuittaamatta: {unpaid}. Ne eivät siirry uuteen kuukauteen.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Alkaa" type="date" value={start} onChange={(e) => {
          setStart(e.target.value)
          if (e.target.value) setEnd(defaultEnd(e.target.value))
          setBudgets({})
        }} />
        <Input label="Päättyy" type="date" value={end} onChange={(e) => { setEnd(e.target.value); setBudgets({}) }} />
      </div>
      {!valid && <p className="text-[14px] text-danger">Tarkista päivät. Uusi kuukausi alkaa edellisen jälkeen.</p>}
      {weeks.map((w, i) => (
        <div key={w.id} className="flex items-center gap-3">
          <span className="flex-1 text-[16px]">Viikko {i + 1}<span className="block text-[14px] text-fg-muted">{span(w.start, w.end)}</span></span>
          <input
            aria-label={`Viikko ${i + 1}, €`} inputMode="decimal" value={budgets[w.id] ?? editEur(w.budget)}
            onChange={(e) => setBudgets({ ...budgets, [w.id]: e.target.value })}
            className="h-12 w-28 rounded-xl border border-white/[0.18] bg-[var(--surface-2)] px-4 text-right text-base text-text"
          />
        </div>
      ))}
      <p className={`text-[14px] ${total === living ? OK : WARN}`}>Viikoille {eur(total)}, suunnitelmassa {eur(living)}.</p>
      <Save disabled={!ok} onClick={() => {
        ledgerDo({ type: 'openMonth', month: buildMonth(plan, start, end, edited.map((w) => ({ ...w, budget: w.budget ?? 0 }))) })
        snack('Kuukausi avattu')
        onDone()
      }}>Avaa kuukausi</Save>
    </div>
  )
}
