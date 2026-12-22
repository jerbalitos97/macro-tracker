import { addDays, daysBetween, fromISO, getWeekdayNum } from '../dates'
import type {
  Charge, Cover, FundEvent, Ledger, Month, Move, Plan, PlanBill, PlanFund, PlanLine, PlanNote, Week, Windfall,
} from './types'
import { emptyPlan } from './types'

// Talouden laskenta. Puhtaita funktioita: näkymä lähettää teon, tämä sanoo
// mitä siitä seuraa. Teot ovat dataa eivätkä funktioita, jotta ne voi jonottaa
// verkon puuttuessa ja toistaa tuoreen version päälle (ks. store.ts). Siksi
// jokainen teko kantaa omat id:nsä ja päivänsä — toisto ei saa keksiä uusia.

/** Sentit pois liukuluvuista: 59.72 - 30 - 29.72 on muuten 3.5e-15. */
export const cents = (n: number): number => Math.round(n * 100) / 100
const sum = (xs: number[]): number => cents(xs.reduce((a, b) => a + b, 0))

export const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`

// ── Teot ──────────────────────────────────────────────────────

export type LedgerAction = { aid: string } & (
  | { type: 'openMonth'; month: Month }
  | { type: 'toggleBill'; monthId: string; billId: string; date: string | null }
  | { type: 'setTransfers'; monthId: string; ids: string[]; date: string | null }
  | { type: 'closeWeek'; monthId: string; weekId: string; left: number; fundId?: string; date: string }
  | { type: 'reopenWeek'; monthId: string; weekId: string }
  | { type: 'addCharge'; charge: Charge }
  | { type: 'voidCharge'; id: string; void: boolean }
  | { type: 'settleCharge'; id: string; date: string | null }
  | { type: 'addCover'; chargeId: string; cover: Cover; date: string }
  | { type: 'removeCover'; chargeId: string; coverId: string }
  | { type: 'addWindfall'; monthId: string; windfall: Windfall }
  | { type: 'voidWindfall'; monthId: string; id: string; void: boolean }
  | { type: 'setBalance'; id: string; fundId: string; amount: number; date: string }
  | { type: 'takeEvent'; fundId: string; event: { id: string; name: string; amount: number }; date: string }
  | { type: 'untakeEvent'; eventId: string }
)

export type PlanAction = { aid: string } & (
  | { type: 'init'; income: number }
  | { type: 'setIncome'; income: number }
  | { type: 'putLine'; line: PlanLine }
  | { type: 'putBill'; bill: PlanBill }
  | { type: 'putFund'; fund: Omit<PlanFund, 'events'> }
  | { type: 'putEvent'; fundId: string; event: FundEvent }
  | { type: 'removeEvent'; fundId: string; id: string }
  | { type: 'putNote'; note: PlanNote }
  | { type: 'remove'; from: 'lines' | 'bills' | 'notes'; id: string }
)

/** Korvaa koko rivin. Yhdistäminen jättäisi tyhjennetyn kentän eloon, koska
 *  `undefined` katoaa kun teko kulkee JSONin läpi. */
const put = <T extends { id: string }>(xs: T[], x: T): T[] =>
  xs.some((y) => y.id === x.id) ? xs.map((y) => (y.id === x.id ? x : y)) : [...xs, x]

const refs = {
  week: (id: string) => `week:${id}`,
  transfer: (month: string, id: string) => `transfer:${month}:${id}`,
  cover: (id: string) => `cover:${id}`,
  part: (id: string) => `part:${id}`,
  event: (id: string) => `event:${id}`,
}

/** Lisää liikkeen, tai herättää saman viitteen aiemmin perutun. */
function pushMove(moves: Move[], m: Omit<Move, 'id' | 'kind'> & { ref: string }): Move[] {
  return [...moves.filter((x) => x.ref !== m.ref), { ...m, id: m.ref, kind: 'move' }]
}
const setVoid = (moves: Move[], hit: Set<string>, v: boolean): Move[] =>
  moves.map((m) => (m.ref && hit.has(m.ref) ? { ...m, void: v } : m))

export function reduceLedger(l: Ledger, a: LedgerAction): Ledger {
  const month = (id: string, f: (m: Month) => Month): Month[] => l.months.map((m) => (m.id === id ? f(m) : m))
  const charge = (id: string, f: (c: Charge) => Charge): Charge[] => l.charges.map((c) => (c.id === id ? f(c) : c))

  switch (a.type) {
    case 'openMonth':
      // Kaksi laitetta voi avata saman kuukauden; ensimmäinen voittaa.
      return l.months.some((m) => m.id === a.month.id) ? l : { ...l, months: [...l.months, a.month] }

    case 'toggleBill':
      return {
        ...l,
        months: month(a.monthId, (m) => ({
          ...m, bills: m.bills.map((b) => (b.id === a.billId ? { ...b, paid: a.date ?? undefined } : b)),
        })),
      }

    case 'setTransfers': {
      const m = l.months.find((x) => x.id === a.monthId)
      if (!m) return l
      let moves = l.moves
      for (const t of m.transfers) {
        if (!a.ids.includes(t.id) || !!t.done === !!a.date || !t.fundId) continue
        const ref = refs.transfer(m.id, t.id)
        moves = a.date
          ? pushMove(moves, { ref, date: a.date, fundId: t.fundId, amount: t.amount, note: t.name })
          : setVoid(moves, new Set([ref]), true)
      }
      return {
        ...l, moves,
        months: month(m.id, (x) => ({
          ...x, transfers: x.transfers.map((t) => (a.ids.includes(t.id) ? { ...t, done: a.date ?? undefined } : t)),
        })),
      }
    }

    case 'closeWeek': {
      const w = l.months.find((m) => m.id === a.monthId)?.weeks.find((x) => x.id === a.weekId)
      if (!w || w.closed) return l
      return {
        ...l,
        moves: a.fundId && a.left !== 0
          ? pushMove(l.moves, { ref: refs.week(w.id), date: a.date, fundId: a.fundId, amount: a.left, note: 'Viikon jämä' })
          : l.moves,
        months: month(a.monthId, (m) => ({
          ...m, weeks: m.weeks.map((x) => (x.id === w.id ? { ...x, closed: { left: a.left, fundId: a.fundId } } : x)),
        })),
      }
    }

    case 'reopenWeek':
      return {
        ...l,
        moves: setVoid(l.moves, new Set([refs.week(a.weekId)]), true),
        months: month(a.monthId, (m) => ({
          ...m, weeks: m.weeks.map((w) => (w.id === a.weekId ? { ...w, closed: undefined } : w)),
        })),
      }

    case 'addCharge': {
      if (l.charges.some((c) => c.id === a.charge.id)) return l
      let moves = l.moves
      for (const c of a.charge.covers) moves = coverMove(moves, c, a.charge.date, a.charge.name)
      return { ...l, moves, charges: [...l.charges, a.charge] }
    }

    case 'voidCharge': {
      const c = l.charges.find((x) => x.id === a.id)
      if (!c) return l
      return {
        ...l,
        charges: charge(a.id, (x) => ({ ...x, void: a.void })),
        moves: setVoid(l.moves, new Set(c.covers.map((x) => refs.cover(x.id))), a.void),
      }
    }

    case 'settleCharge':
      return { ...l, charges: charge(a.id, (c) => ({ ...c, settled: a.date ?? undefined })) }

    case 'addCover': {
      const c = l.charges.find((x) => x.id === a.chargeId)
      if (!c || c.covers.some((x) => x.id === a.cover.id)) return l
      return {
        ...l,
        charges: charge(a.chargeId, (x) => ({ ...x, covers: [...x.covers, a.cover] })),
        moves: coverMove(l.moves, a.cover, a.date, c.name),
      }
    }

    case 'removeCover':
      return {
        ...l,
        charges: charge(a.chargeId, (c) => ({ ...c, covers: c.covers.filter((x) => x.id !== a.coverId) })),
        moves: setVoid(l.moves, new Set([refs.cover(a.coverId)]), true),
      }

    case 'addWindfall': {
      const m = l.months.find((x) => x.id === a.monthId)
      if (!m || m.windfalls.some((w) => w.id === a.windfall.id)) return l
      let moves = l.moves
      for (const p of a.windfall.parts) {
        if (p.fundId) {
          moves = pushMove(moves, {
            ref: refs.part(p.id), date: a.windfall.date, fundId: p.fundId, amount: p.amount, note: a.windfall.name,
          })
        }
      }
      return { ...l, moves, months: month(a.monthId, (x) => ({ ...x, windfalls: [...x.windfalls, a.windfall] })) }
    }

    case 'voidWindfall': {
      const w = l.months.find((x) => x.id === a.monthId)?.windfalls.find((x) => x.id === a.id)
      if (!w) return l
      return {
        ...l,
        moves: setVoid(l.moves, new Set(w.parts.map((p) => refs.part(p.id))), a.void),
        months: month(a.monthId, (m) => ({
          ...m, windfalls: m.windfalls.map((x) => (x.id === a.id ? { ...x, void: a.void } : x)),
        })),
      }
    }

    case 'setBalance':
      return { ...l, moves: [...l.moves, { id: a.id, date: a.date, fundId: a.fundId, kind: 'set', amount: a.amount }] }

    case 'takeEvent':
      return {
        ...l,
        moves: pushMove(l.moves, {
          ref: refs.event(a.event.id), date: a.date, fundId: a.fundId, amount: cents(-a.event.amount), note: a.event.name,
        }),
      }

    case 'untakeEvent':
      return { ...l, moves: setVoid(l.moves, new Set([refs.event(a.eventId)]), true) }
  }
}

function coverMove(moves: Move[], c: Cover, date: string, note: string): Move[] {
  return c.fundId ? pushMove(moves, { ref: refs.cover(c.id), date, fundId: c.fundId, amount: -c.amount, note }) : moves
}

export function reducePlan(p: Plan | null, a: PlanAction): Plan | null {
  if (a.type === 'init') return p ?? emptyPlan(a.income)
  if (!p) return p
  const events = (fundId: string, f: (es: FundEvent[]) => FundEvent[]): Plan => ({
    ...p, funds: p.funds.map((x) => (x.id === fundId ? { ...x, events: f(x.events ?? []) } : x)),
  })
  switch (a.type) {
    case 'setIncome': return { ...p, income: a.income }
    case 'putLine': return { ...p, lines: put(p.lines, a.line) }
    case 'putBill': return { ...p, bills: put(p.bills, a.bill) }
    case 'putFund': return { ...p, funds: put<PlanFund>(p.funds, { ...a.fund, events: p.funds.find((f) => f.id === a.fund.id)?.events }) }
    case 'putNote': return { ...p, notes: put(p.notes, a.note) }
    case 'putEvent': return events(a.fundId, (es) => put(es, a.event))
    case 'removeEvent': return events(a.fundId, (es) => es.filter((e) => e.id !== a.id))
    case 'remove':
      if (a.from === 'lines') return { ...p, lines: p.lines.filter((x) => x.id !== a.id) }
      if (a.from === 'bills') return { ...p, bills: p.bills.filter((x) => x.id !== a.id) }
      return { ...p, notes: p.notes.filter((x) => x.id !== a.id) }
  }
}

// ── Luvut ─────────────────────────────────────────────────────

/** Kassan saldo, tai null kun sitä ei ole koskaan annettu. Tuntematon ei ole
 *  nolla: pelkistä liikkeistä laskettu summa näyttäisi saldolta olematta se. */
export function fundBalance(l: Ledger, fundId: string): number | null {
  let bal: number | null = null
  for (const m of l.moves) {
    if (m.fundId !== fundId || m.void) continue
    if (m.kind === 'set') bal = m.amount
    else if (bal !== null) bal += m.amount
  }
  return bal === null ? null : cents(bal)
}

export const eventTaken = (l: Ledger, eventId: string): boolean =>
  l.moves.some((m) => m.ref === refs.event(eventId) && !m.void)

export const chargeOpen = (c: Charge): number => Math.max(0, cents(c.amount - sum(c.covers.map((x) => x.amount))))
export const openCharges = (l: Ledger, card?: string): Charge[] =>
  l.charges.filter((c) => !c.void && !c.settled && (card === undefined || c.card === card))

export const weekSpent = (l: Ledger, weekId: string): number =>
  sum(l.charges.filter((c) => !c.void).flatMap((c) => c.covers).filter((c) => c.weekId === weekId).map((c) => c.amount))
export const weekLeft = (l: Ledger, w: Week): number => cents(w.budget - weekSpent(l, w.id))

export const currentMonth = (l: Ledger): Month | null =>
  l.months.length ? [...l.months].sort((a, b) => a.start.localeCompare(b.start))[l.months.length - 1] : null
export const currentWeek = (m: Month | null): Week | null => m?.weeks.find((w) => !w.closed) ?? null

export const lineAmount = (p: Plan, line: PlanLine): number =>
  line.role === 'bills' ? sum(p.bills.map((b) => b.amount)) : line.amount
export const planTotal = (p: Plan): number => sum(p.lines.map((x) => lineAmount(p, x)))
export const roleAmount = (p: Plan, role: PlanLine['role']): number =>
  sum(p.lines.filter((x) => x.role === role).map((x) => lineAmount(p, x)))

/** Paljonko kassaan menee kuussa (1–12), ohjaukset huomioiden. */
export const monthlyInto = (p: Plan, fundId: string, monthNum: number): number =>
  sum(p.lines.filter((x) => targetFund(x, monthNum) === fundId).map((x) => lineAmount(p, x)))
const targetFund = (x: PlanLine, monthNum: number): string | undefined =>
  x.redirect?.months.includes(monthNum) ? x.redirect.fundId : x.fundId

/** Mitä kortilla pitäisi olla pankin mukaan: avoimet ostot ja ne kortilta
 *  menevät yleiskulut joiden päivä on ohi mutta joita ei ole kuitattu. */
export function expectedOnCard(l: Ledger, card: string, today: string): { charges: number; bills: number } {
  const m = currentMonth(l)
  return {
    charges: sum(openCharges(l, card).map((c) => c.amount)),
    bills: sum((m?.bills ?? []).filter((b) => b.via === card && !b.paid && b.date && b.date <= today).map((b) => b.amount)),
  }
}

export interface RaiseSplit { invest: number; topUp: number; buffer: number }
export function splitRaise(p: Plan, raise: number): RaiseSplit | null {
  const r = p.rules.raise
  if (!r) return null
  const invest = cents(raise * r.investPct / 100)
  const room = Math.max(0, r.topUpMax - roleAmount(p, 'topUp'))
  const topUp = Math.min(r.topUp, room, cents(raise - invest))
  return { invest, topUp, buffer: cents(raise - invest - topUp) }
}

// ── Ennuste ───────────────────────────────────────────────────

export const addMonths = (ym: string, n: number): string => {
  const [y, m] = ym.split('-').map(Number)
  const i = y * 12 + (m - 1) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

export interface FundPoint { month: string; balance: number }

/** Ensimmäinen piste on saldo nyt. Siitä eteenpäin jokainen kuukausi on
 *  edellinen + kuukausisumma − sen kuun hankinnat. Myöhässä tai kesken oleva
 *  hankinta (kuukausi jo alkanut, ei otettu kassasta) kaatuu ensi kuulle. */
export function projectFund(
  p: Plan, l: Ledger, fund: PlanFund, nowMonth: string, monthlyOverride?: number,
): FundPoint[] {
  const start = fundBalance(l, fund.id)
  if (start === null) return []
  const pending = (fund.events ?? []).filter((e) => !e.off && !eventTaken(l, e.id))
  const last = pending.reduce((x, e) => (e.month > x ? e.month : x), nowMonth)
  const out: FundPoint[] = [{ month: nowMonth, balance: start }]
  for (let i = 1; i <= 24; i++) {
    const month = addMonths(nowMonth, i)
    const due = pending.filter((e) => e.month === month || (i === 1 && e.month < month))
    const into = monthlyOverride ?? monthlyInto(p, fund.id, Number(month.slice(5)))
    const balance = cents(out[i - 1].balance + into - sum(due.map((e) => e.amount)))
    out.push({ month, balance })
    // Vähintään kahdeksan kuukautta, viimeisen hankinnan yli, ja miinuksesta
    // takaisin plussalle asti — muuten kuva loppuisi kesken vajeen.
    if (i >= 8 && month >= last && balance >= 0) break
  }
  return out
}

/** Kuukausi jona kassa on palannut nollaan, jos se käy miinuksella. */
export function recoveryMonth(points: FundPoint[]): string | null | undefined {
  const firstBelow = points.findIndex((x) => x.balance < 0)
  if (firstBelow === -1) return undefined
  return points.slice(firstBelow).find((x) => x.balance >= 0)?.month ?? null
}

// ── Kuukauden avaus ───────────────────────────────────────────

/** Viikot maanantaista sunnuntaihin, reunoilla vajaat. Vajaa viikko painaa
 *  puolikkaan: kuukausi joka alkaa kesken viikon saa siihen puolet rahasta.
 *  Täydet pyöristetään kymppiin ja erotus jää ensimmäiselle viikolle, joten
 *  summa on aina tasan se mikä suunnitelmassa on. */
export function buildWeeks(monthId: string, start: string, end: string, total: number): Week[] {
  const spans: { start: string; end: string }[] = []
  for (let s = start; s <= end;) {
    const sunday = addDays(s, (7 - getWeekdayNum(s)) % 7)
    const e = sunday < end ? sunday : end
    spans.push({ start: s, end: e })
    s = addDays(e, 1)
  }
  if (!spans.length) return []
  const weight = (x: { start: string; end: string }) => (daysBetween(x.start, x.end) === 6 ? 1 : 0.5)
  const unit = total / spans.reduce((a, x) => a + weight(x), 0)
  const budgets = spans.map((x) => Math.floor((unit * weight(x)) / 10) * 10)
  budgets[0] = cents(total - sum(budgets.slice(1)))
  return spans.map((x, i) => ({ id: `${monthId}-w${i + 1}`, ...x, budget: budgets[i] }))
}

const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate()

/** Ensimmäinen päivä jaksossa jolla on tämä kuukaudenpäivä. 31. osuu
 *  lyhyessä kuussa viimeiseen päivään. */
export function billDate(day: number, start: string, end: string): string | undefined {
  for (let i = 0; i < 3; i++) {
    const [y, m] = addMonths(start.slice(0, 7), i).split('-').map(Number)
    const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, daysInMonth(y, m))).padStart(2, '0')}`
    if (d >= start && d <= end) return d
  }
  return undefined
}

export function buildMonth(p: Plan, start: string, end: string, weeks?: Week[]): Month {
  const id = start
  const monthNum = Number(start.slice(5, 7))
  return {
    id, start, end, income: p.income,
    weeks: weeks ?? buildWeeks(id, start, end, roleAmount(p, 'living')),
    bills: p.bills.map((b) => ({
      id: b.id, name: b.name, amount: b.amount, via: b.via, date: b.day ? billDate(b.day, start, end) : undefined,
    })),
    transfers: p.lines.filter((x) => lineAmount(p, x) > 0).map((x) => {
      const fundId = targetFund(x, monthNum)
      const redirected = fundId !== x.fundId
      return {
        id: x.id, name: x.name, amount: lineAmount(p, x), fundId,
        note: redirected ? `→ ${p.funds.find((f) => f.id === fundId)?.name ?? ''}` : undefined,
      }
    }),
    windfalls: [],
  }
}

/** Oletusloppu: päivä ennen samaa päivää seuraavassa kuussa. */
export function defaultEnd(start: string): string {
  const [y, m] = addMonths(start.slice(0, 7), 1).split('-').map(Number)
  const day = Math.min(fromISO(start).getDate(), daysInMonth(y, m))
  return addDays(`${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, -1)
}
