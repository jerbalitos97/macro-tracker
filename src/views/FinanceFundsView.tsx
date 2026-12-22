import { useState } from 'react'
import { Button, Sheet, snack } from '../components/ui'
import { Choices, Danger, FinanceFrame, Hero, Input, MoneyInput, OK, Row, Save, Section, WARN } from '../components/finance/parts'
import { FundChart } from '../components/finance/FundChart'
import { NoteForm, NoteList } from '../components/finance/NoteList'
import { getFinance, ledgerDo, planDo } from '../lib/finance/store'
import { cents, eventTaken, fundBalance, monthlyInto, newId, projectFund, recoveryMonth } from '../lib/finance/model'
import type { FundEvent, Ledger, Plan, PlanFund, PlanNote } from '../lib/finance/types'
import { dm, editEur, eur, monthIn, monthLong, parseEur } from '../lib/finance/format'
import { toISO } from '../lib/dates'

export function FinanceFundsView() {
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  return (
    <FinanceFrame>
      {({ plan, ledger }) => {
        const fund = plan.funds.find((f) => f.id === openId)
        const bal = plan.funds.map((f) => fundBalance(ledger, f.id))
        const missing = bal.filter((b) => b === null).length
        const list = (kind: PlanFund['kind'], title: string, hint: string) => {
          const funds = plan.funds.filter((f) => f.kind === kind)
          return funds.length > 0 && (
            <Section title={title} sub={<p className="text-[14px] text-fg-muted">{hint}</p>}>
              {funds.map((f) => {
                const b = fundBalance(ledger, f.id)
                const m = cents(plan.lines.filter((l) => l.fundId === f.id).reduce((a, l) => a + l.amount, 0))
                return (
                  <Row
                    key={f.id} title={f.name} onClick={() => setOpenId(f.id)}
                    sub={[m ? `+${eur(m)}/kk` : '', f.goal ? `tavoite ${eur(f.goal)}` : '', f.note].filter(Boolean).join(', ')}
                    right={b === null ? <span className={`text-[14px] ${WARN}`}>Lisää saldo</span> : <span className={b < 0 ? 'text-danger' : ''}>{eur(b)}</span>}
                  />
                )
              })}
            </Section>
          )
        }
        return (
          <>
            <Hero>
              <span className="text-[14px] text-[#d1fae5]">Kassoissa yhteensä</span>
              <span className="num-display text-[52px] leading-[60px]">{eur(cents(bal.reduce<number>((a, b) => a + (b ?? 0), 0)))}</span>
              <span className="text-[14px] text-[#d1fae5]">
                {!plan.funds.length ? 'Ei kassoja vielä' : missing ? `Saldo puuttuu: ${missing} / ${plan.funds.length}` : 'Kaikki saldot mukana'}
              </span>
            </Hero>
            {list('plan', 'Suunnitelmalliset', 'Saavat mennä nollaan.')}
            {list('buffer', 'Bufferit', 'Kertyvät. Käytetään vain yllätyksiin.')}
            <div className="flex"><Button type="button" variant="ghost" className="flex-1" onClick={() => setAdding(true)}>Lisää kassa</Button></div>

            <Sheet open={!!fund} onClose={() => setOpenId(null)} title={fund?.name}>
              {fund && <FundDetail key={fund.id} plan={plan} ledger={ledger} fund={fund} />}
            </Sheet>
            <Sheet open={adding} onClose={() => setAdding(false)} title="Lisää kassa">
              <FundForm onDone={() => setAdding(false)} />
            </Sheet>
          </>
        )
      }}
    </FinanceFrame>
  )
}

function FundForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<PlanFund['kind']>('plan')
  const [monthly, setMonthly] = useState('')
  const m = monthly === '' ? 0 : parseEur(monthly)
  return (
    <div className="flex flex-col gap-4">
      <Input label="Nimi" value={name} onChange={(e) => setName(e.target.value)} />
      <Choices label="Tyyppi" value={kind} onPick={setKind} options={[{ id: 'plan', name: 'Suunnitelmallinen' }, { id: 'buffer', name: 'Bufferi' }]} />
      <MoneyInput label="Kuukaudessa, €" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
      <Save disabled={!name.trim() || m === null} onClick={() => {
        const id = newId()
        planDo({ type: 'putFund', fund: { id, name: name.trim(), kind } })
        if (m) planDo({ type: 'putLine', line: { id: newId(), name: name.trim(), amount: m, group: 'own', fundId: id } })
        onDone()
      }}>Tallenna</Save>
    </div>
  )
}

function FundDetail({ plan, ledger, fund }: { plan: Plan; ledger: Ledger; fund: PlanFund }) {
  const today = toISO(new Date())
  const now = today.slice(0, 7)
  const bal = fundBalance(ledger, fund.id)
  const [text, setText] = useState<string | null>(null)
  const [trial, setTrial] = useState<number | null>(null)
  const [edit, setEdit] = useState<FundEvent | null>(null)
  const [note, setNote] = useState<PlanNote | null>(null)
  const events = [...(fund.events ?? [])].sort((a, b) => a.month.localeCompare(b.month))
  const base = projectFund(plan, ledger, fund, now)
  const monthly = cents(plan.lines.filter((l) => l.fundId === fund.id).reduce((a, l) => a + l.amount, 0)) || monthlyInto(plan, fund.id, 6)
  const goesBelow = base.some((p) => p.balance < 0)
  const points = trial === null ? base : projectFund(plan, ledger, fund, now, trial)
  const back = recoveryMonth(points)
  const low = points.slice(1).reduce((a, p) => (p.balance < a.balance ? p : a), points[1] ?? { month: now, balance: 0 })
  const n = parseEur(text ?? '')
  const moves = ledger.moves.filter((m) => m.fundId === fund.id && !m.void).slice(-8).reverse()
  const interesting = events.length > 0 || goesBelow

  if (edit) {
    return <EventForm fund={fund} event={edit} exists={events.some((e) => e.id === edit.id)} now={now} onDone={() => setEdit(null)} />
  }

  if (note) {
    return (
      <>
        <NoteForm note={note} exists={plan.notes.some((x) => x.id === note.id)} onDone={() => setNote(null)} />
        <div className="flex justify-center">
          <button type="button" onClick={() => setNote(null)} className="min-h-11 px-4 text-[14px] font-semibold text-accent">Takaisin kassaan</button>
        </div>
      </>
    )
  }

  // Puuttuva saldo on ensimmäinen asia jonka kassa tarvitsee, tunnettu viimeinen.
  const balanceForm = (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <MoneyInput label="Saldo tilillä nyt, €" placeholder={bal === null ? 'Ei annettu' : editEur(bal)} value={text ?? ''} onChange={(e) => setText(e.target.value)} />
      </div>
      <Button type="button" variant="action" disabled={n === null} onClick={() => {
        if (n === null) return
        ledgerDo({ type: 'setBalance', id: newId(), fundId: fund.id, amount: n, date: today })
        setText(null)
        snack(`${fund.name}: saldo ${eur(n)}`)
      }}>Tallenna saldo</Button>
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      {bal === null ? (
        <>
          <p className={`text-[14px] ${WARN}`}>Anna saldo, niin kassa ja sen ennuste alkavat laskea.</p>
          {balanceForm}
        </>
      ) : (
        <p className="num-display text-[44px] leading-[50px]">{eur(bal)}</p>
      )}

      {bal !== null && interesting && (
        <div>
          <FundChart points={points} />
          <p className={`mt-2 text-[16px] ${goesBelow ? WARN : OK}`}>
            {back === undefined
              ? `Alimmillaan ${eur(low.balance)} ${monthIn(low.month, today)}.`
              : back === null
                ? 'Ei palaudu plussalle kahdessa vuodessa.'
                : `Alimmillaan ${eur(low.balance)}, taas plussalla ${monthIn(back, today)}.`}
          </p>
          <p className="text-[14px] text-fg-muted">Kuukauden saldo hankintojen jälkeen.</p>
          {goesBelow && (
            <label className="mt-3 block">
              <span className="text-[14px] text-fg-muted">
                Kokeile: {eur(trial ?? monthly)}/kk{trial !== null && trial > monthly ? `, josta ${eur(trial - monthly)} pitää ottaa muualta` : ''}
              </span>
              <input
                type="range" min={0} max={Math.max(300, monthly * 3)} step={10} value={trial ?? monthly}
                onChange={(e) => setTrial(Number(e.target.value))} className="h-11 w-full accent-[#22d3ee]"
              />
            </label>
          )}
        </div>
      )}

      <Section title="Tulevat menot">
        {events.map((e) => {
          const taken = eventTaken(ledger, e.id)
          return (
            <div key={e.id} className="flex items-center gap-1 border-t border-white/[0.08] first-of-type:border-t-0">
              <div className="min-w-0 flex-1">
                <Row
                  title={<span className={e.off ? 'line-through' : ''}>{e.name}</span>} dim={e.off || taken}
                  sub={[taken ? 'Otettu kassasta' : monthLong(e.month, today), e.note, e.off ? 'ei mukana ennusteessa' : ''].filter(Boolean).join(', ')}
                  right={e.amount < 0 ? <span className={OK}>+{eur(-e.amount)}</span> : eur(e.amount)}
                  onClick={() => setEdit(e)}
                />
              </div>
            </div>
          )
        })}
        <div className="mt-2 flex">
          <Button type="button" variant="ghost" className="flex-1" onClick={() => setEdit({ id: newId(), month: now, name: '', amount: 0 })}>Lisää meno</Button>
        </div>
      </Section>

      <NoteList plan={plan} list={`fund:${fund.id}`} title="Muistiinpanot" addLabel="Lisää muistiinpano" onEdit={setNote} />

      {moves.length > 0 && (
        <Section title="Viimeisimmät liikkeet">
          {moves.map((m) => (
            <Row key={m.id} title={m.kind === 'set' ? 'Saldo tarkistettu' : m.note ?? 'Siirto'} sub={dm(m.date)}
              right={m.kind === 'set' ? eur(m.amount) : `${m.amount > 0 ? '+' : ''}${eur(m.amount)}`} />
          ))}
        </Section>
      )}

      {bal !== null && balanceForm}
    </div>
  )
}

function EventForm({ fund, event, exists, now, onDone }: { fund: PlanFund; event: FundEvent; exists: boolean; now: string; onDone: () => void }) {
  const [name, setName] = useState(event.name)
  const [amount, setAmount] = useState(event.amount ? editEur(Math.abs(event.amount)) : '')
  const [month, setMonth] = useState(event.month)
  const [dir, setDir] = useState<'out' | 'in'>(event.amount < 0 ? 'in' : 'out')
  const [off, setOff] = useState(!!event.off)
  const { ledger } = getFinance()
  const taken = eventTaken(ledger, event.id)
  const n = parseEur(amount)
  const signed = n === null ? 0 : dir === 'in' ? -n : n
  return (
    <div className="flex flex-col gap-4">
      <Input label="Mitä" value={name} onChange={(e) => setName(e.target.value)} />
      <MoneyInput label="Summa, €" value={amount} disabled={taken} onChange={(e) => setAmount(e.target.value)} />
      <Input label="Kuukausi" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      <Choices label="Suunta" value={dir} onPick={setDir} options={[{ id: 'out', name: 'Lähtee kassasta' }, { id: 'in', name: 'Tulee kassaan' }]} />
      <Choices label="Ennusteessa" value={off ? 'off' : 'on'} onPick={(v) => setOff(v === 'off')} options={[{ id: 'on', name: 'Mukana' }, { id: 'off', name: 'Ei mukana' }]} />
      {exists && (
        <Button type="button" variant="ghost" className="flex-1" onClick={() => {
          const today = toISO(new Date())
          if (taken) ledgerDo({ type: 'untakeEvent', eventId: event.id })
          else ledgerDo({ type: 'takeEvent', fundId: fund.id, event, date: today })
          snack(taken ? 'Palautettu kassaan' : `${event.name}: ${event.amount < 0 ? 'lisätty kassaan' : 'otettu kassasta'}`)
          onDone()
        }}>{taken ? 'Peru toteutuminen' : event.amount < 0 ? 'Tuli jo kassaan' : 'Maksettu, ota kassasta'}</Button>
      )}
      <Save disabled={!name.trim() || !n || !(month >= '2000-01') || (!exists && month < now)} onClick={() => {
        planDo({ type: 'putEvent', fundId: fund.id, event: { ...event, name: name.trim(), amount: signed, month, off } })
        onDone()
      }}>Tallenna</Save>
      <button type="button" onClick={onDone} className="min-h-11 self-center px-4 text-[14px] font-semibold text-accent">Takaisin kassaan</button>
      {exists && !taken && (
        <Danger onClick={() => {
          planDo({ type: 'removeEvent', fundId: fund.id, id: event.id })
          snack({ text: `${event.name} poistettu`, onAction: () => planDo({ type: 'putEvent', fundId: fund.id, event }) })
          onDone()
        }}>Poista</Danger>
      )}
    </div>
  )
}
