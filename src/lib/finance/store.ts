import { useEffect, useSyncExternalStore } from 'react'
import { supabase } from '../supabase'
import { newId, reduceLedger, reducePlan } from './model'
import type { LedgerAction, PlanAction } from './model'
import { EMPTY_LEDGER } from './types'
import type { Ledger, Plan } from './types'

// Kahden dokumentin synkka.
//
// Kirjaus tehdään usein kassalla tai kellarissa, joten se ei saa odottaa
// verkkoa eikä kadota sen puuttuessa. Laite pitää muistissa viimeksi nähdyn
// pilviversion (`base`) ja jonon tekoja jotka eivät ole vielä perillä.
// Näytettävä tila on aina base + jono.
//
// Tallennus: hae rivi, toista jono sen päälle, kirjoita ehdolla että `rev` on
// yhä sama. Jos toinen laite ehti väliin, ehto ei osu ja kierros alkaa alusta.
// Kummankaan laitteen kirjaus ei siis korvaa toista. Teon `aid` jää
// dokumenttiin, joten vastauksen hukkuminen matkalle ei tuplaa kirjausta.

export const FINANCE_KEY = 'friday.finance:v1'
const LOCAL_USER = 'local'
/** Riittää kattamaan mitä yksi laite voi jonottaa ennen onnistunutta synkkaa. */
const APPLIED_KEEP = 300

type Action = { aid: string }
interface Slot<A> { base: unknown; pending: A[]; synced: boolean }
interface Cache { userId: string; plan: Slot<PlanAction>; ledger: Slot<LedgerAction> }

export type FinanceStatus = 'loading' | 'ready' | 'offline'
export interface FinanceState {
  plan: Plan | null
  ledger: Ledger
  /** loading = pilvestä ei ole vielä saatu vastausta eikä välimuistia ole. */
  status: FinanceStatus
  pending: number
}

const emptyCache = (userId: string): Cache => ({
  userId,
  plan: { base: null, pending: [], synced: false },
  ledger: { base: null, pending: [], synced: false },
})

function readCache(): Cache | null {
  try {
    const c = JSON.parse(localStorage.getItem(FINANCE_KEY) ?? 'null') as Cache | null
    return c?.userId && c.plan?.pending && c.ledger?.pending ? c : null
  } catch {
    return null
  }
}

let cache: Cache = readCache() ?? emptyCache(LOCAL_USER)
let failed = false
const listeners = new Set<() => void>()

/** Puuttuva kenttä täydentyy tyhjäksi: vanha rivi ei saa kaataa näkymää. */
const asPlan = (x: unknown): Plan | null =>
  x ? { cards: [], payers: [], lines: [], bills: [], funds: [], notes: [], rules: {}, applied: [], income: 0, ...(x as object) } : null
const asLedger = (x: unknown): Ledger => ({ ...EMPTY_LEDGER, ...((x as object) ?? {}) })

function fold<D extends { applied: string[] } | null, A extends Action>(doc: D, actions: A[], reduce: (d: D, a: A) => D): D {
  for (const a of actions) {
    if (doc?.applied.includes(a.aid)) continue
    const next = reduce(doc, a)
    doc = next ? { ...next, applied: [...next.applied, a.aid].slice(-APPLIED_KEEP) } : next
  }
  return doc
}

function derive(): FinanceState {
  const synced = cache.plan.synced && cache.ledger.synced
  return {
    plan: fold(asPlan(cache.plan.base), cache.plan.pending, reducePlan),
    ledger: fold(asLedger(cache.ledger.base), cache.ledger.pending, reduceLedger),
    status: cache.userId === LOCAL_USER ? (supabase ? 'loading' : 'ready') : failed ? 'offline' : synced ? 'ready' : 'loading',
    pending: cache.plan.pending.length + cache.ledger.pending.length,
  }
}

// Vasta tässä: derive() tarvitsee yllä olevat const-funktiot.
let state: FinanceState = derive()

function commit() {
  // Ilman pilveä ei ole mihin jonottaa: teko on perillä kun se on tallessa täällä.
  if (!supabase) {
    cache.plan = { base: fold(asPlan(cache.plan.base), cache.plan.pending, reducePlan), pending: [], synced: true }
    cache.ledger = { base: fold(asLedger(cache.ledger.base), cache.ledger.pending, reduceLedger), pending: [], synced: true }
  }
  try { localStorage.setItem(FINANCE_KEY, JSON.stringify(cache)) } catch { /* täynnä: tila elää muistissa ja pilvessä */ }
  state = derive()
  listeners.forEach((l) => l())
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export function ledgerDo(a: DistributiveOmit<LedgerAction, 'aid'>) {
  cache.ledger.pending = [...cache.ledger.pending, { ...a, aid: newId() } as LedgerAction]
  commit()
  void syncFinance()
}
export function planDo(a: DistributiveOmit<PlanAction, 'aid'>) {
  cache.plan.pending = [...cache.plan.pending, { ...a, aid: newId() } as PlanAction]
  commit()
  void syncFinance()
}

async function syncDoc<A extends Action>(
  table: 'fin_plans' | 'fin_ledgers', userId: string, slot: () => Slot<A>, apply: (base: unknown, pending: A[]) => unknown,
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error } = await supabase!.from(table).select('data, rev').eq('user_id', userId).maybeSingle()
    if (error) throw error
    if (cache.userId !== userId) return
    // Riviä ei koskaan poisteta. Jos se oli ja nyt sitä ei näy, istunto on
    // vanhentunut ja RLS piilottaa sen — välimuistia ei saa tyhjentää siitä.
    if (!row && slot().base) throw new Error('finance sync: row not visible')
    const sent = slot().pending
    if (!sent.length) {
      Object.assign(slot(), { base: row?.data ?? null, synced: true })
      return
    }
    const next = apply(row?.data ?? null, sent)
    if (next === null) return
    const updated_at = new Date().toISOString()
    let ok: boolean
    if (row) {
      const res = await supabase!.from(table).update({ data: next, rev: row.rev + 1, updated_at })
        .eq('user_id', userId).eq('rev', row.rev).select('rev')
      if (res.error) throw res.error
      ok = (res.data ?? []).length === 1
    } else {
      const res = await supabase!.from(table).insert({ user_id: userId, data: next, updated_at })
      // 23505: toinen laite loi rivin juuri. Uusi kierros löytää sen.
      if (res.error && res.error.code !== '23505') throw res.error
      ok = !res.error
    }
    if (cache.userId !== userId) return
    if (ok) {
      const done = new Set(sent.map((a) => a.aid))
      Object.assign(slot(), { base: next, synced: true, pending: slot().pending.filter((a) => !done.has(a.aid)) })
      return
    }
  }
  throw new Error('finance sync: conflict')
}

/** Vasta kun kirjautuminen on varmistunut; ennen sitä kysely näkisi tyhjää. */
let active = false
let running: Promise<void> | null = null
let again = false

/** Yksi synkka kerrallaan; kesken tullut pyyntö ajetaan perään. */
export function syncFinance(): Promise<void> {
  if (!supabase || !active) return Promise.resolve()
  if (running) { again = true; return running }
  const userId = cache.userId
  running = (async () => {
    try {
      await syncDoc<PlanAction>('fin_plans', userId, () => cache.plan, (b, p) => fold(asPlan(b), p, reducePlan))
      await syncDoc<LedgerAction>('fin_ledgers', userId, () => cache.ledger, (b, p) => fold(asLedger(b), p, reduceLedger))
      failed = false
    } catch {
      failed = true
    }
    commit()
  })().finally(() => {
    running = null
    if (again) { again = false; void syncFinance() }
  })
  return running
}

/** Kytkee varaston kirjautuneeseen käyttäjään. Toisen käyttäjän välimuisti
 *  hylätään: samalla laitteella voi käydä useampi ihminen. */
export function startFinance(userId: string): Promise<void> {
  if (cache.userId !== userId) {
    cache = emptyCache(userId)
    failed = false
    commit()
  }
  active = true
  return syncFinance()
}

/** Uloskirjautuminen: rahatiedot eivät jää laitteelle. */
export function stopFinance() {
  active = false
  if (cache.userId === LOCAL_USER) return
  cache = emptyCache(LOCAL_USER)
  localStorage.removeItem(FINANCE_KEY)
  state = derive()
  listeners.forEach((l) => l())
}

export const getFinance = (): FinanceState => state
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function useFinance(): FinanceState {
  const s = useSyncExternalStore(subscribe, getFinance)
  useEffect(() => {
    void syncFinance()
    const wake = () => { if (document.visibilityState === 'visible') void syncFinance() }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [])
  return s
}
