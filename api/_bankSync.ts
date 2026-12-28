// Pankkiyhteyden logiikka: state, session vastaanotto, tilien liitos ja synkka.
// Sama koodi ajastukselle, napille ja paluulle OP:sta, jotta niillä ei voi
// olla eri sääntöjä.
//
// Säännöt jotka eivät saa pettää:
//   · Virheessä vanha saldo jää. Nollaa ei kirjoiteta koskaan virheen takia.
//   · 429:n jälkeen ei uutta hakua samana päivänä, ei edes napista.
//   · Lokiin ja kantaan menee virhekoodi, ei saldoja eikä tilinumeroita.

import { createHash, randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  BankError, accountName, consentUntil, findOp, isDeadSession, isRateLimit, pickBalance,
  type BankApi, type PsuHeaders,
} from './_enableBanking.js'

export type Db = Pick<SupabaseClient, 'from'>

const STATE_TTL_MS = 15 * 60_000

/** Kalenteripäivä Suomessa. Vercel elää UTC:ssä. */
export const helsinkiDay = (d: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

const hash = (v: string) => createHash('sha256').update(v).digest('hex')

/** Kannan virhe ei saa näyttää tyhjältä tulokselta. */
function must<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw new BankError('DB_ERROR')
  return r.data
}

const asBankError = (e: unknown) => (e instanceof BankError ? e : new BankError('UNEXPECTED'))

// ── State ─────────────────────────────────────────────────────
export async function issueState(db: Db, userId: string, now = new Date()): Promise<string> {
  const state = randomBytes(32).toString('base64url')
  must(await db.from('bank_auth_states').delete().lt('expires_at', now.toISOString()))
  must(await db.from('bank_auth_states').insert({
    state_hash: hash(state), user_id: userId, expires_at: new Date(now.getTime() + STATE_TTL_MS).toISOString(),
  }))
  return state
}

/** Käyttää staten ja palauttaa sen omistajan, tai null. Tarkistus ja käyttö
 *  ovat yksi lause: kahdesta yhtäaikaisesta paluusta vain toinen onnistuu. */
export async function consumeState(db: Db, state: string, now = new Date()): Promise<string | null> {
  if (!state) return null
  const row = must(await db.from('bank_auth_states')
    .update({ used_at: now.toISOString() })
    .eq('state_hash', hash(state))
    .is('used_at', null)
    .gt('expires_at', now.toISOString())
    .select('user_id')
    .maybeSingle()) as { user_id: string } | null
  return row?.user_id ?? null
}

export async function startConnection(db: Db, api: BankApi, userId: string, redirectUrl: string, now = new Date()): Promise<string> {
  const aspsp = findOp(await api.aspsps())
  const state = await issueState(db, userId, now)
  return api.startAuth({ aspsp, state, redirectUrl, validUntil: consentUntil(aspsp.maximum_consent_validity, now) })
}

// ── Paluu OP:sta ──────────────────────────────────────────────
/** Vaihtaa koodin sessioksi ja tallentaa yhteyden. Tilien liitokset säilyvät,
 *  koska rivi tunnistetaan identification_hashilla eikä niihin kosketa. */
export async function acceptSession(db: Db, api: BankApi, userId: string, code: string): Promise<number> {
  const s = await api.createSession(code)
  if (!s.accounts?.length) {
    // Rajoitetussa tilassa linkittämättömät tilit puuttuvat vastauksesta.
    // Tyhjä yhteys ei saa korvata toimivaa.
    await api.deleteSession(s.session_id).catch(() => {})
    throw new BankError('NO_LINKED_ACCOUNTS')
  }
  const conn = must(await db.from('bank_connections').insert({
    user_id: userId, provider: 'enablebanking', aspsp_name: s.aspsp.name,
    session_id: s.session_id, status: 'active', valid_until: s.access.valid_until,
  }).select('id').single()) as { id: string }

  // Sama tunniste kahdesti samassa lauseessa kaataisi koko tallennuksen.
  const accounts = [...new Map(s.accounts.map((a) => [a.identification_hash, a])).values()]
  must(await db.from('bank_accounts').upsert(
    accounts.map((a) => ({
      user_id: userId, connection_id: conn.id, identification_hash: a.identification_hash,
      account_uid: a.uid ?? null, name: accountName(a), currency: a.currency,
    })),
    { onConflict: 'user_id,identification_hash' },
  ))

  // Vasta nyt vanha saa mennä. Session sulkeminen on siivousta: jos se ei
  // onnistu, uusi yhteys toimii silti.
  const old = must(await db.from('bank_connections').select('id, session_id').eq('user_id', userId).neq('id', conn.id)) as
    { id: string; session_id: string }[]
  for (const o of old) {
    await api.deleteSession(o.session_id).catch(() => {})
    must(await db.from('bank_connections').delete().eq('id', o.id))
  }
  return accounts.length
}

// ── Synkka ────────────────────────────────────────────────────
interface ConnRow {
  id: string; status: string; valid_until: string
  last_synced_at: string | null; last_error: string | null; last_error_at: string | null
}
interface AccountRow { id: string; account_uid: string | null; asset_id: string | null; currency: string }

const RATE_LIMITED = 'RATE_LIMITED'

export function rateLimitedToday(c: Pick<ConnRow, 'last_error' | 'last_error_at'>, now: Date): boolean {
  return c.last_error === RATE_LIMITED && !!c.last_error_at && helsinkiDay(new Date(c.last_error_at)) === helsinkiDay(now)
}

export type SyncOutcome = 'ok' | 'nothing' | 'rate_limited' | 'expired' | 'error'
export interface SyncResult { outcome: SyncOutcome; synced: number; errors: string[]; balanceTypes: string[] }

export async function syncBalances(
  db: Db, api: BankApi, userId: string, opts: { psu?: PsuHeaders; now?: Date } = {},
): Promise<SyncResult> {
  const now = opts.now ?? new Date()
  const res: SyncResult = { outcome: 'nothing', synced: 0, errors: [], balanceTypes: [] }
  const conns = must(await db.from('bank_connections')
    .select('id, status, valid_until, last_synced_at, last_error, last_error_at').eq('user_id', userId)) as ConnRow[]

  for (const c of conns) {
    const mark = async (patch: Record<string, unknown>) =>
      void must(await db.from('bank_connections').update(patch).eq('id', c.id))
    const fail = async (status: string, code: string) => {
      res.errors.push(code)
      // Yhteyden id ja koodi riittävät selvittämiseen; mitään muuta ei kirjata.
      console.error('pankkisynkka', c.id, code)
      await mark({ status, last_error: code, last_error_at: now.toISOString() })
    }

    if (c.status === 'expired') { res.outcome = 'expired'; continue }
    if (new Date(c.valid_until) <= now) { res.outcome = 'expired'; await fail('expired', 'EXPIRED_SESSION'); continue }
    if (rateLimitedToday(c, now)) { res.outcome = 'rate_limited'; continue }

    const accounts = (must(await db.from('bank_accounts').select('id, account_uid, asset_id, currency')
      .eq('user_id', userId).eq('connection_id', c.id).eq('sync_enabled', true)) as AccountRow[]).filter((a) => a.asset_id)
    if (!accounts.length) continue

    let failed: BankError | null = null
    for (const a of accounts) {
      try {
        if (!a.account_uid) throw new BankError('ACCOUNT_NOT_AVAILABLE')
        const { value, type } = pickBalance(await api.balances(a.account_uid, opts.psu), a.currency)
        must(await db.from('wt_asset_values').upsert(
          { asset_id: a.asset_id, value, recorded_at: helsinkiDay(now), source: 'op' },
          { onConflict: 'asset_id,recorded_at' },
        ))
        res.synced++
        if (!res.balanceTypes.includes(type)) res.balanceTypes.push(type)
      } catch (e) {
        failed = asBankError(e)
        // Nämä koskevat koko yhteyttä: seuraava tili vain kuluttaisi rajaa.
        if (isRateLimit(failed) || isDeadSession(failed)) break
      }
    }

    if (!failed) {
      res.outcome = 'ok'
      await mark({ status: 'active', last_synced_at: now.toISOString(), last_error: null, last_error_at: null })
    } else if (isRateLimit(failed)) {
      res.outcome = 'rate_limited'
      // Yhteys on kunnossa, tälle päivälle on vain haettu tarpeeksi.
      await fail('active', RATE_LIMITED)
    } else if (isDeadSession(failed)) {
      res.outcome = 'expired'
      await fail('expired', failed.code)
    } else {
      res.outcome = 'error'
      await fail('error', failed.code)
    }
  }
  return res
}

// ── Tila ja tilien liitos ─────────────────────────────────────
export async function bankStatus(db: Db, userId: string, now = new Date()) {
  const [conns, accounts] = await Promise.all([
    db.from('bank_connections')
      .select('id, provider, aspsp_name, status, valid_until, last_synced_at, last_error, created_at').eq('user_id', userId)
      .order('created_at', { ascending: false }),
    db.from('bank_accounts').select('id, connection_id, name, currency, asset_id, sync_enabled').eq('user_id', userId).order('name'),
  ])
  return {
    connections: (must(conns) as (Omit<ConnRow, 'last_error_at'> & Record<string, unknown>)[]).map((c) => ({
      id: c.id, provider: c.provider, aspspName: c.aspsp_name,
      status: new Date(c.valid_until) <= now ? 'expired' : c.status,
      validUntil: c.valid_until, lastSyncedAt: c.last_synced_at, lastError: c.last_error, createdAt: c.created_at,
    })),
    accounts: (must(accounts) as Record<string, unknown>[]).map((a) => ({
      id: a.id, connected: a.connection_id !== null, name: a.name, currency: a.currency,
      assetId: a.asset_id, syncEnabled: a.sync_enabled,
    })),
  }
}

export async function linkAccount(
  db: Db, userId: string, p: { accountId: string; assetId?: string | null; newAssetName?: string },
): Promise<void> {
  const acc = must(await db.from('bank_accounts').select('id, currency').eq('id', p.accountId).eq('user_id', userId).maybeSingle()) as
    { id: string; currency: string } | null
  if (!acc) throw new BankError('ACCOUNT_NOT_FOUND', 404)

  let assetId = p.assetId ?? null
  const newName = p.newAssetName?.trim().slice(0, 100)
  if (assetId || newName) {
    // Wealth laskee kaiken yhteen yhtenä valuuttana ilman kurssimuunnosta.
    if (acc.currency !== 'EUR') throw new BankError('CURRENCY_NOT_SUPPORTED', 400)
  }
  if (assetId) {
    // Palvelin ohittaa RLS:n, joten assetin omistaja on tarkistettava itse.
    const own = must(await db.from('wt_assets').select('id').eq('id', assetId).eq('user_id', userId).maybeSingle())
    if (!own) throw new BankError('ASSET_NOT_FOUND', 404)
    const taken = must(await db.from('bank_accounts').select('id').eq('asset_id', assetId).neq('id', acc.id).maybeSingle())
    if (taken) throw new BankError('ASSET_ALREADY_LINKED', 409)
  } else if (newName) {
    const created = must(await db.from('wt_assets')
      .insert({ user_id: userId, name: newName, estimated_annual_return: 0, monthly_contribution: 0 })
      .select('id').single()) as { id: string }
    assetId = created.id
  }
  must(await db.from('bank_accounts').update({ asset_id: assetId, sync_enabled: assetId !== null }).eq('id', acc.id).eq('user_id', userId))
}
