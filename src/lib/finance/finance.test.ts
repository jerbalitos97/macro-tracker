import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  billDate, buildMonth, buildWeeks, chargeOpen, currentWeek, defaultEnd, expectedOnCard, fundBalance, planTotal,
  projectFund, recoveryMonth, reduceLedger, reducePlan, splitRaise, weekLeft,
} from './model'
import type { LedgerAction } from './model'
import { parseEur } from './format'
import { EMPTY_LEDGER, emptyPlan } from './types'
import type { Ledger, Plan } from './types'

// Luvut ovat keksittyjä: repo on julkinen.
const plan = (): Plan => ({
  ...emptyPlan(1000),
  cards: ['Kortti', 'Debit'],
  lines: [
    { id: 'bills', name: 'Yleiskulut', amount: 0, group: 'need', role: 'bills' },
    { id: 'living', name: 'Arki', amount: 450, group: 'living', role: 'living' },
    { id: 'trip', name: 'Matka', amount: 100, group: 'save', fundId: 'trip' },
    { id: 'edu', name: 'Oppi', amount: 10, group: 'own', fundId: 'edu', redirect: { months: [1, 2], fundId: 'trip' } },
    { id: 'hair', name: 'Tukka', amount: 30, group: 'own', role: 'topUp' },
  ],
  bills: [{ id: 'a', name: 'A', amount: 12.5, day: 22, via: 'Kortti' }, { id: 'b', name: 'B', amount: 7.5 }],
  funds: [{ id: 'trip', name: 'Matka', kind: 'plan' }, { id: 'edu', name: 'Oppi', kind: 'plan' }],
  rules: { raise: { investPct: 70, topUp: 20, topUpMax: 50 } },
})
const run = (l: Ledger, ...as: unknown[]): Ledger => (as as LedgerAction[]).reduce(reduceLedger, l)
const D = '2030-01-20'
const base = () => run(EMPTY_LEDGER,
  { type: 'openMonth', month: buildMonth(plan(), '2030-01-17', '2030-02-16') },
  { type: 'setBalance', id: 's', fundId: 'trip', amount: 100, date: D })

describe('kuukausi', () => {
  it('jakaa viikot tasan suunnitelman summaan, vajaa viikko saa puolet', () => {
    const w = buildWeeks('x', '2030-01-17', '2030-02-17', 900) // to–su, sitten neljä täyttä
    expect(w.map((x) => x.budget)).toEqual([100, 200, 200, 200, 200])
    const odd = buildWeeks('x', '2030-01-14', '2030-02-13', 1000)
    expect(odd.reduce((a, x) => a + x.budget, 0)).toBe(1000)
    expect(odd[0].start).toBe('2030-01-14')
    expect(odd[odd.length - 1].end).toBe('2030-02-13')
  })
  it('laskee päivät kuun vaihteen yli ja lyhyessä kuussa', () => {
    expect(billDate(5, '2030-01-17', '2030-02-16')).toBe('2030-02-05')
    expect(billDate(31, '2030-02-10', '2030-03-09')).toBe('2030-02-28')
    expect(defaultEnd('2030-01-31')).toBe('2030-02-27')
  })
  it('laskee yleiskulut riveistä ja ohjaa siirrot kuukauden mukaan', () => {
    expect(planTotal(plan())).toBe(610)
    const m = buildMonth(plan(), '2030-01-17', '2030-02-16')
    expect(m.transfers.find((t) => t.id === 'edu')).toMatchObject({ fundId: 'trip' })
    expect(buildMonth(plan(), '2030-03-17', '2030-04-16').transfers.find((t) => t.id === 'edu')).toMatchObject({ fundId: 'edu' })
  })
  it('viikon sulkeminen siirtää jämän kerran, ja avaaminen perii sen takaisin', () => {
    const l = base()
    const w = l.months[0].weeks[0]
    const a = { type: 'closeWeek', monthId: l.months[0].id, weekId: w.id, left: 40, fundId: 'trip', date: D }
    const closed = run(l, a, a)
    expect(fundBalance(closed, 'trip')).toBe(140)
    expect(currentWeek(closed.months[0])?.id).not.toBe(w.id)
    const re = run(closed, { type: 'reopenWeek', monthId: l.months[0].id, weekId: w.id })
    expect(fundBalance(re, 'trip')).toBe(100)
    expect(fundBalance(run(re, { ...a, left: -15 }), 'trip')).toBe(85)
  })
  it('siirron kuittaus ja peruutus', () => {
    const l = base(), id = l.months[0].id
    const on = run(l, { type: 'setTransfers', monthId: id, ids: ['trip', 'edu', 'living'], date: D })
    expect(fundBalance(on, 'trip')).toBe(210)
    expect(fundBalance(run(on, { type: 'setTransfers', monthId: id, ids: ['trip'], date: null }), 'trip')).toBe(110)
  })
})

describe('kortti ja kassat', () => {
  it('kate, viikkoraha ja poiston kumoaminen', () => {
    let l = base()
    const w = l.months[0].weeks[0]
    const before = weekLeft(l, w)
    l = run(l,
      { type: 'addCharge', charge: { id: 'c', date: D, name: 'X', amount: 59.72, card: 'Kortti', covers: [] } },
      { type: 'addCover', chargeId: 'c', cover: { id: 'k1', name: 'Matka', amount: 30, fundId: 'trip' }, date: D },
      { type: 'addCover', chargeId: 'c', cover: { id: 'k2', name: 'Viikkoraha', amount: 29.72, weekId: w.id }, date: D })
    expect(chargeOpen(l.charges[0])).toBe(0)
    expect(fundBalance(l, 'trip')).toBe(70)
    expect(weekLeft(l, w)).toBeCloseTo(before - 29.72)
    const gone = run(l, { type: 'voidCharge', id: 'c', void: true })
    expect(fundBalance(gone, 'trip')).toBe(100)
    expect(weekLeft(gone, w)).toBe(before)
    expect(fundBalance(run(gone, { type: 'voidCharge', id: 'c', void: false }), 'trip')).toBe(70)
  })
  it('tuntematon saldo ei ole nolla, ja tarkistus ohittaa vanhat liikkeet', () => {
    const l = run(base(), { type: 'setTransfers', monthId: '2030-01-17', ids: ['trip'], date: D })
    expect(fundBalance(l, 'edu')).toBeNull()
    expect(fundBalance(run(l, { type: 'setBalance', id: 's2', fundId: 'trip', amount: 5, date: D }), 'trip')).toBe(5)
  })
  it('täsmäytys laskee vain erääntyneet kuittaamattomat', () => {
    expect(expectedOnCard(base(), 'Kortti', '2030-01-21')).toEqual({ charges: 0, bills: 0 })
    expect(expectedOnCard(base(), 'Kortti', '2030-01-22')).toEqual({ charges: 0, bills: 12.5 })
  })
  it('ennuste: miinus, paluu plussalle, otettu meno ei vähennä kahdesti', () => {
    const p = plan()
    p.lines = p.lines.filter((x) => x.id !== 'edu')
    p.funds[0].events = [{ id: 'e', month: '2030-02', name: 'Reissu', amount: 500 }]
    const pts = projectFund(p, base(), p.funds[0], '2030-01')
    expect(pts.slice(0, 5).map((x) => x.balance)).toEqual([100, -300, -200, -100, 0])
    expect(recoveryMonth(pts)).toBe('2030-05')
    const taken = run(base(), { type: 'takeEvent', fundId: 'trip', event: p.funds[0].events[0], date: D })
    expect(projectFund(p, taken, p.funds[0], '2030-01')[1].balance).toBe(-300)
  })
  it('korotuksen jako täyttää kattoon asti', () => {
    expect(splitRaise(plan(), 300)).toEqual({ invest: 210, topUp: 20, buffer: 70 })
    expect(splitRaise(plan(), 10)).toEqual({ invest: 7, topUp: 3, buffer: 0 })
  })
  it('tyhjennetty kenttä pysyy tyhjänä JSONin läpi', () => {
    const a = JSON.parse(JSON.stringify({ aid: '1', type: 'putBill', bill: { id: 'a', name: 'A', amount: 1, day: undefined } }))
    expect(reducePlan(plan(), a)?.bills[0].day).toBeUndefined()
  })
  it('syöte', () => {
    expect([parseEur('59,72'), parseEur('1 200 €'), parseEur(''), parseEur('-5'), parseEur('abc')]).toEqual([59.72, 1200, null, null, null])
  })
})

// ── Synkka: vale-Supabase jossa rev-ehto toimii kuin kannassa ──
describe('synkka', () => {
  const rows: Record<string, { data: unknown; rev: number } | null> = {}
  let hook: (() => void) | null = null
  let loseReply = false
  const from = (t: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => {
      const r = rows[t] ? structuredClone(rows[t]) : null
      const h = hook; hook = null; h?.()
      return { data: r, error: null }
    } }) }),
    update: (v: { data: unknown; rev: number }) => ({ eq: () => ({ eq: (_: string, rev: number) => ({ select: async () => {
      if (rows[t]?.rev !== rev) return { data: [], error: null }
      rows[t] = structuredClone({ data: v.data, rev: v.rev })
      if (loseReply) { loseReply = false; return { data: null, error: { message: 'network' } } }
      return { data: [{ rev: v.rev }], error: null }
    } }) }) }),
    insert: async (v: { data: unknown }) => { rows[t] = structuredClone({ data: v.data, rev: 1 }); return { error: null } },
  })

  beforeEach(() => {
    vi.resetModules()
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k),
    })
    vi.doMock('../supabase', () => ({ supabase: { from } }))
    rows.fin_plans = { data: plan(), rev: 1 }
    rows.fin_ledgers = { data: base(), rev: 1 }
    hook = null
  })
  const set = (id: string, amount: number) => ({ type: 'setBalance' as const, id, fundId: 'edu', amount, date: D })
  const settle = async (s: typeof import('./store')) => { for (let i = 0; i < 6; i++) await s.syncFinance() }

  it('toisen laitteen väliin tullut kirjaus säilyy', async () => {
    const s = await import('./store')
    await s.startFinance('u')
    hook = null
    const other = run(rows.fin_ledgers!.data as Ledger, { type: 'setBalance', id: 'o', fundId: 'trip', amount: 777, date: D })
    // Ensimmäinen luku kuuluu suunnitelmalle; väliin kirjoitetaan sen jälkeen.
    hook = () => { hook = () => { rows.fin_ledgers = { data: other, rev: 2 } } }
    s.ledgerDo(set('m', 5))
    await settle(s)
    const l = rows.fin_ledgers!.data as Ledger
    expect(fundBalance(l, 'trip')).toBe(777)
    expect(fundBalance(l, 'edu')).toBe(5)
    expect(s.getFinance().pending).toBe(0)
  })
  it('kadonnut vastaus ei tuplaa kirjausta', async () => {
    const s = await import('./store')
    await s.startFinance('u')
    loseReply = true
    s.ledgerDo(set('m', 5))
    await settle(s)
    expect((rows.fin_ledgers!.data as Ledger).moves.filter((m) => m.id === 'm')).toHaveLength(1)
    expect(s.getFinance().pending).toBe(0)
  })
  it('näkymätön rivi ei tyhjennä välimuistia', async () => {
    const s = await import('./store')
    await s.startFinance('u')
    rows.fin_plans = null
    await s.syncFinance()
    expect(s.getFinance().plan?.income).toBe(1000)
    expect(s.getFinance().status).toBe('offline')
  })
  it('toisen käyttäjän välimuistia ei näytetä', async () => {
    const s = await import('./store')
    await s.startFinance('u')
    rows.fin_plans = null
    rows.fin_ledgers = null
    await s.startFinance('v')
    expect(s.getFinance().plan).toBeNull()
  })
})
