// OP-yhteyden asiakaspuoli. Kaikki muutokset kulkevat /api/pankki-funktion
// kautta; selain ei näe avaimia, session tunnusta eikä pankin vastauksia.

import { supabase } from '../supabase'

export interface BankConnection {
  id: string
  aspspName: string
  status: 'active' | 'expired' | 'error'
  validUntil: string
  lastSyncedAt: string | null
  lastError: string | null
  createdAt: string
}
export interface BankAccount {
  id: string
  connected: boolean
  name: string
  currency: string
  assetId: string | null
  syncEnabled: boolean
}
export interface BankStatus {
  connections: BankConnection[]
  accounts: BankAccount[]
  sync?: { outcome: 'ok' | 'nothing' | 'rate_limited' | 'expired' | 'error'; synced: number; balanceTypes: string[] }
}

export class BankRequestError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code) }
}

export async function bankRequest<T = BankStatus>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token
  if (!token) throw new BankRequestError('UNAUTHORIZED', 401)
  let res: Response
  try {
    res = await fetch('/api/pankki', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...params, action }),
    })
  } catch {
    throw new BankRequestError('OFFLINE', 0)
  }
  const json = await res.json().catch(() => null)
  if (!res.ok || !json) throw new BankRequestError(json?.error ?? 'UNEXPECTED', res.status)
  return json as T
}

export function bankErrorText(e: unknown): string {
  switch (e instanceof BankRequestError ? e.code : '') {
    case 'OFFLINE': return 'Ei verkkoyhteyttä.'
    case 'UNAUTHORIZED': return 'Kirjaudu uudelleen sisään.'
    case 'ASSET_ALREADY_LINKED': return 'Assetiin on jo liitetty toinen tili.'
    case 'CURRENCY_NOT_SUPPORTED': return 'Vain eurotilin voi synkata.'
    case 'OP_NOT_FOUND':
    case 'OP_AMBIGUOUS': return 'OP:ta ei löytynyt pankkilistalta.'
    default: return `Pankkiyhteys ei vastannut oikein${e instanceof BankRequestError ? ` (${e.code})` : ''}.`
  }
}

const DAY = 86_400_000
const EXPIRY_WARNING_DAYS = 14
/** Ajo on kerran vuorokaudessa ja voi alkaa tunnin sisällä. Puolitoista
 *  vuorokautta tarkoittaa, että ainakin yksi on jäänyt väliin. */
const STALE_MS = 36 * 3_600_000

/** Mikä yhteydessä on vialla, vakavin ensin, tai null. */
export function bankWarning(s: BankStatus, now: Date = new Date()): { severe: boolean; text: string } | null {
  const c = s.connections[0]
  if (!c) return s.accounts.some((a) => a.syncEnabled) ? { severe: true, text: 'Yhteys OP:hen puuttuu. Saldot eivät päivity.' } : null
  const left = new Date(c.validUntil).getTime() - now.getTime()
  if (c.status === 'expired' || left <= 0) return { severe: true, text: 'Yhteys on katkennut. Saldot eivät päivity ennen kuin uusit sen.' }
  if (c.status === 'error') return { severe: true, text: `Viimeisin haku epäonnistui (${c.lastError ?? 'tuntematon virhe'}). Vanhat saldot ovat tallessa.` }
  const syncing = s.accounts.filter((a) => a.syncEnabled)
  if (syncing.some((a) => !a.connected)) return { severe: true, text: 'Osa synkattavista tileistä puuttuu uudesta yhteydestä.' }
  if (syncing.length && now.getTime() - new Date(c.lastSyncedAt ?? c.createdAt).getTime() > STALE_MS) {
    return { severe: true, text: 'Saldot eivät ole päivittyneet yli 36 tuntiin.' }
  }
  if (left <= EXPIRY_WARNING_DAYS * DAY) {
    const days = Math.ceil(left / DAY)
    return { severe: false, text: `Yhteys vanhenee ${days} päivän kuluttua. Uusi se ennen sitä.` }
  }
  if (c.lastError === 'RATE_LIMITED') return { severe: false, text: 'OP:n hakuraja tuli vastaan. Seuraava haku on huomenna.' }
  return null
}

/** Vientiä varten: liitokset ilman pankin tunnisteita. RLS rajaa omiin. */
export async function listBankAccounts() {
  if (!supabase) return null
  const { data, error } = await supabase.from('bank_accounts').select('id, name, currency, asset_id, sync_enabled')
  if (error) throw error
  return (data ?? []).map((a) => ({ id: a.id, name: a.name, currency: a.currency, assetId: a.asset_id, syncEnabled: a.sync_enabled }))
}
