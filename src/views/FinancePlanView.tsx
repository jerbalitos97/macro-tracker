import { useState } from 'react'
import { Button, Sheet, snack } from '../components/ui'
import { Choices, Danger, FinanceFrame, Input, MoneyInput, OK, Row, Save, Section, WARN } from '../components/finance/parts'
import { NoteList } from '../components/finance/NoteList'
import { planDo } from '../lib/finance/store'
import { cents, lineAmount, newId, planTotal, roleAmount, splitRaise } from '../lib/finance/model'
import type { LineGroup, Plan, PlanBill, PlanLine } from '../lib/finance/types'
import { editEur, eur, parseEur } from '../lib/finance/format'

const GROUPS: { id: LineGroup; name: string; color: string }[] = [
  { id: 'need', name: 'Välttämättömät', color: '#60a5fa' },
  { id: 'living', name: 'Arki', color: '#22d3ee' },
  { id: 'save', name: 'Säästöt ja sijoitukset', color: '#34d399' },
  { id: 'own', name: 'Omat kassat', color: '#a78bfa' },
]
const pct = (n: number) => `${n.toFixed(1).replace('.', ',')} %`

type Open = { k: 'income' } | { k: 'line'; line: PlanLine } | { k: 'bill'; bill: PlanBill } | null

export function FinancePlanView() {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  return (
    <FinanceFrame>
      {({ plan }) => {
        const rest = cents(plan.income - planTotal(plan))
        const groupSum = (g: LineGroup) => cents(plan.lines.filter((l) => l.group === g).reduce((a, l) => a + lineAmount(plan, l), 0))
        return (
          <>
            <Section title="Nettopalkka" right={
              <button type="button" className="font-medium text-accent tabular-nums" aria-label="Muokkaa nettopalkkaa" onClick={() => setOpen({ k: 'income' })}>{eur(plan.income)}</button>
            }>
              <div aria-hidden className="my-2 flex h-3.5 gap-0.5">
                {GROUPS.map((g) => <span key={g.id} className="rounded" style={{ flex: groupSum(g.id), background: g.color }} />)}
              </div>
              <ul className="flex list-none flex-col gap-1.5">
                {GROUPS.map((g) => (
                  <li key={g.id} className="flex items-center gap-2 text-[14px] text-fg-muted">
                    <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: g.color }} />
                    <span className="flex-1">{g.name}</span>
                    <span className="tabular-nums text-text">{eur(groupSum(g.id))}</span>
                  </li>
                ))}
              </ul>
              <p className={`mt-3 text-[16px] ${rest === 0 ? OK : rest < 0 ? 'text-danger' : WARN}`}>
                {rest === 0 ? 'Jokaisella eurolla on paikka' : rest < 0 ? `${eur(-rest)} yli palkan` : `${eur(rest)} jakamatta`}
              </p>
            </Section>

            {GROUPS.map((g) => {
              const lines = plan.lines.filter((l) => l.group === g.id)
              return lines.length > 0 && (
                <Section key={g.id} title={g.name}>
                  {lines.map((l) => (
                    <Row
                      key={l.id} title={l.name} right={eur(lineAmount(plan, l))}
                      sub={l.role === 'bills' ? 'Lasketaan yleiskuluista' : undefined}
                      onClick={l.role === 'bills' ? undefined : () => setOpen({ k: 'line', line: l })}
                    />
                  ))}
                </Section>
              )
            })}
            <div className="flex"><Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen({ k: 'line', line: { id: newId(), name: '', amount: 0, group: 'need' } })}>Lisää rivi</Button></div>

            <Section title="Yleiskulut" right={eur(cents(plan.bills.reduce((a, b) => a + b.amount, 0)))}>
              {plan.bills.map((b) => (
                <Row key={b.id} title={b.name} right={eur(b.amount)} sub={[b.day ? `${b.day}. päivä` : '', b.via].filter(Boolean).join(', ')} onClick={() => setOpen({ k: 'bill', bill: b })} />
              ))}
              <div className="mt-2 flex"><Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen({ k: 'bill', bill: { id: newId(), name: '', amount: 0 } })}>Lisää yleiskulu</Button></div>
            </Section>

            <Rules plan={plan} />
            <NoteList plan={plan} list="milestone" title="Prinsiipit ja tulevat muutokset" addLabel="Lisää" />

            <Sheet open={open?.k === 'income'} onClose={close} title="Nettopalkka">
              <IncomeForm plan={plan} onDone={close} />
            </Sheet>
            <Sheet open={open?.k === 'line'} onClose={close} title={open?.k === 'line' ? open.line.name || 'Uusi rivi' : ''}>
              {open?.k === 'line' && <LineForm plan={plan} line={open.line} onDone={close} />}
            </Sheet>
            <Sheet open={open?.k === 'bill'} onClose={close} title={open?.k === 'bill' ? open.bill.name || 'Uusi yleiskulu' : ''}>
              {open?.k === 'bill' && <BillForm plan={plan} bill={open.bill} onDone={close} />}
            </Sheet>
          </>
        )
      }}
    </FinanceFrame>
  )
}

const NEXT = 'Avattu kuukausi ei muutu. Uusi summa tulee voimaan seuraavassa.'

function Rules({ plan }: { plan: Plan }) {
  const [raise, setRaise] = useState('')
  const { minInvest, maxHousingPct } = plan.rules
  const invest = roleAmount(plan, 'invest')
  const housing = plan.income ? (roleAmount(plan, 'housing') / plan.income) * 100 : 0
  const n = parseEur(raise)
  const split = splitRaise(plan, n ?? 0)
  if (minInvest === undefined && maxHousingPct === undefined && !split) return null
  return (
    <>
      <Section title="Säännöt">
        {minInvest !== undefined && (
          <Row title={`Sijoituksiin vähintään ${eur(minInvest)}`} sub={`Nyt ${eur(invest)}/kk`} right={<span className={invest >= minInvest ? OK : 'text-danger'}>{invest >= minInvest ? 'Täyttyy' : 'Alittuu'}</span>} />
        )}
        {maxHousingPct !== undefined && (
          <Row title={`Asuminen enintään ${maxHousingPct} %`} sub="Osuus nettopalkasta" right={<span className={housing <= maxHousingPct ? OK : WARN}>{pct(housing)}</span>} />
        )}
      </Section>
      {split && (
        <Section title="Palkankorotus">
          <MoneyInput label="Korotus netto kuukaudessa, €" value={raise} onChange={(e) => setRaise(e.target.value)} />
          {!!n && (
            <div className="mt-2">
              <Row title="Sijoituksiin" right={`+${eur(split.invest)}`} />
              <Row title={plan.lines.find((l) => l.role === 'topUp')?.name ?? 'Lisäys'} right={`+${eur(split.topUp)}`} />
              <Row title="Bufferiin, tai täytenä matkakassaan" right={`+${eur(split.buffer)}`} />
            </div>
          )}
        </Section>
      )}
    </>
  )
}

function IncomeForm({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  const [text, setText] = useState(editEur(plan.income))
  const n = parseEur(text)
  return (
    <div className="flex flex-col gap-4">
      <MoneyInput label="€ kuukaudessa" big value={text} onChange={(e) => setText(e.target.value)} />
      <p className="text-[14px] text-fg-muted">{NEXT}</p>
      <Save disabled={!n} onClick={() => { if (n) planDo({ type: 'setIncome', income: n }); onDone() }}>Tallenna</Save>
    </div>
  )
}

function LineForm({ plan, line, onDone }: { plan: Plan; line: PlanLine; onDone: () => void }) {
  const [name, setName] = useState(line.name)
  const [text, setText] = useState(line.name ? editEur(line.amount) : '')
  const [group, setGroup] = useState(line.group)
  const [fund, setFund] = useState(line.fundId ?? 'none')
  const n = parseEur(text)
  const exists = plan.lines.some((l) => l.id === line.id)
  return (
    <div className="flex flex-col gap-4">
      <MoneyInput label="€ kuukaudessa" big value={text} onChange={(e) => setText(e.target.value)} />
      <Input label="Nimi" value={name} onChange={(e) => setName(e.target.value)} />
      {!line.role && <Choices label="Ryhmä" value={group} onPick={setGroup} options={GROUPS} />}
      {!line.role && plan.funds.length > 0 && (
        <Choices label="Kassa johon siirto menee" value={fund} onPick={setFund} options={[{ id: 'none', name: 'Ei kassaa' }, ...plan.funds.map((f) => ({ id: f.id, name: f.name }))]} />
      )}
      <p className="text-[14px] text-fg-muted">{NEXT}</p>
      <Save disabled={n === null || !name.trim()} onClick={() => {
        if (n === null) return
        planDo({ type: 'putLine', line: { ...line, name: name.trim(), amount: n, group, fundId: line.role ? line.fundId : fund === 'none' ? undefined : fund } })
        onDone()
      }}>Tallenna</Save>
      {exists && !line.role && (
        <Danger onClick={() => {
          planDo({ type: 'remove', from: 'lines', id: line.id })
          snack({ text: `${line.name} poistettu`, onAction: () => planDo({ type: 'putLine', line }) })
          onDone()
        }}>Poista rivi</Danger>
      )}
    </div>
  )
}

function BillForm({ plan, bill, onDone }: { plan: Plan; bill: PlanBill; onDone: () => void }) {
  const [name, setName] = useState(bill.name)
  const [text, setText] = useState(bill.name ? editEur(bill.amount) : '')
  const [day, setDay] = useState(bill.day ? String(bill.day) : '')
  const [via, setVia] = useState(bill.via ?? 'none')
  const n = parseEur(text)
  const d = day === '' ? undefined : Number(day)
  const dayOk = d === undefined || (Number.isInteger(d) && d >= 1 && d <= 31)
  return (
    <div className="flex flex-col gap-4">
      <Input label="Nimi" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <MoneyInput label="Summa, €" value={text} onChange={(e) => setText(e.target.value)} />
        <Input label="Kuukaudenpäivä" inputMode="numeric" placeholder="Ei tiedossa" value={day} onChange={(e) => setDay(e.target.value)} />
      </div>
      {!dayOk && <p className="text-[14px] text-danger">Päivä on luku 1–31.</p>}
      <Choices label="Mistä veloitetaan" value={via} onPick={setVia} options={[{ id: 'none', name: 'Ei tiedossa' }, ...plan.cards.map((c) => ({ id: c, name: c }))]} />
      <p className="text-[14px] text-fg-muted">{NEXT}</p>
      <Save disabled={!n || !name.trim() || !dayOk} onClick={() => {
        if (!n) return
        planDo({ type: 'putBill', bill: { id: bill.id, name: name.trim(), amount: n, day: d, via: via === 'none' ? undefined : via } })
        onDone()
      }}>Tallenna</Save>
      {plan.bills.some((b) => b.id === bill.id) && (
        <Danger onClick={() => {
          planDo({ type: 'remove', from: 'bills', id: bill.id })
          snack({ text: `${bill.name} poistettu`, onAction: () => planDo({ type: 'putBill', bill }) })
          onDone()
        }}>Poista yleiskulu</Danger>
      )}
    </div>
  )
}
