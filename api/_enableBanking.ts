// Enable Bankingin rajapinta: allekirjoitus, kutsut ja virheiden tulkinta.
//
// Vain palvelimelle. Yksityinen avain avaa pankkitilien lukuoikeuden, joten
// tätä tiedostoa ei saa tuoda src/:n puolelta.
//
// https://enablebanking.com/docs/api/reference/

import { sign } from 'node:crypto'

export const API_BASE = 'https://api.enablebanking.com'
const TIMEOUT_MS = 20_000
/** Rajapinta sallisi 24 h. Tunti riittää yhteen ajoon ja rajaa vuodon. */
const JWT_TTL_S = 3600
/** Sekuntikello voi heittää palvelinten välillä, ja maksimin ylitys hylätään. */
const CONSENT_MARGIN_S = 3600

export class BankError extends Error {
  /** Virhekoodi ilman vastauksen sisältöä: tämän saa kirjata lokiin ja kantaan. */
  constructor(readonly code: string, readonly status = 0) {
    super(code)
    this.name = 'BankError'
  }
}

export const isRateLimit = (e: BankError) => e.status === 429 || e.code === 'ASPSP_RATE_LIMIT_EXCEEDED'

const DEAD_SESSION = new Set(['EXPIRED_SESSION', 'CLOSED_SESSION', 'REVOKED_SESSION', 'SESSION_DOES_NOT_EXIST'])
/** Yhteyttä ei saa enää elvytettyä: ainoa tie eteenpäin on uusi tunnistautuminen. */
export const isDeadSession = (e: BankError) => DEAD_SESSION.has(e.code)

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

/** Hostingin env-kenttä voi säilyttää rivinvaihdot tai muuttaa ne \n-merkeiksi. */
export const normalizeKey = (pem: string) => pem.trim().replace(/^"|"$/g, '').replace(/\\n/g, '\n')

export function signJwt(appId: string, privateKey: string, now: Date = new Date()): string {
  const iat = Math.floor(now.getTime() / 1000)
  const head = b64({ typ: 'JWT', alg: 'RS256', kid: appId })
  const body = b64({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + JWT_TTL_S })
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), normalizeKey(privateKey))
  return `${head}.${body}.${signature.toString('base64url')}`
}

export interface Aspsp {
  name: string
  country: string
  bic?: string
  psu_types: string[]
  /** Sekunteina. */
  maximum_consent_validity: number
}

/** OP pankkilistalta. Nimeä ei kovakoodata, koska /auth vaatii sen täsmälleen
 *  sellaisena kuin lista sen antaa. BIC on pysyvä; nimi on varatie siltä
 *  varalta että BIC puuttuu (se on rajapinnassa valinnainen). */
export function findOp(list: Aspsp[]): Aspsp {
  const fi = list.filter((a) => a.country === 'FI' && a.psu_types.includes('personal'))
  const byBic = fi.filter((a) => a.bic?.toUpperCase().startsWith('OKOYFIHH'))
  const hits = byBic.length ? byBic : fi.filter((a) => /^(op|osuuspankki)\b/i.test(a.name))
  if (hits.length !== 1) throw new BankError(hits.length ? 'OP_AMBIGUOUS' : 'OP_NOT_FOUND')
  return hits[0]
}

export function consentUntil(maxValiditySeconds: number, now: Date = new Date()): string {
  if (!(maxValiditySeconds > 2 * CONSENT_MARGIN_S)) throw new BankError('CONSENT_VALIDITY_INVALID')
  return new Date(now.getTime() + (maxValiditySeconds - CONSENT_MARGIN_S) * 1000).toISOString()
}

export interface Balance {
  balance_type: string
  balance_amount: { currency: string; amount: string }
}

/**
 * Kirjattu saldo: ITBD (päivän aikana laskettu), muuten CLBD (päivän päätös).
 *
 * Käytettävissä olevaa saldoa (ITAV, CLAV) ei käytetä edes varatienä: se voi
 * sisältää luottorajan, ja varallisuus näyttäisi silloin liian suurelta.
 *
 * ALUSTAVA: vahvistetaan OP:n oikealla vastauksella. Jos kumpaakaan ei tule,
 * virhekoodi kertoo mitä tyyppejä OP lähetti, eikä mitään kirjoiteta.
 */
export function pickBalance(balances: Balance[], currency: string): { value: number; type: string } {
  for (const type of ['ITBD', 'CLBD']) {
    const hit = balances.find((b) => b.balance_type === type && b.balance_amount?.currency === currency)
    if (!hit) continue
    const raw = hit.balance_amount.amount
    const value = Number(raw)
    // Number('') on 0, ja nolla olisi juuri se arvo jota ei saa keksiä.
    if (typeof raw !== 'string' || raw.trim() === '' || !Number.isFinite(value)) throw new BankError('BALANCE_INVALID')
    return { value, type }
  }
  const got = [...new Set(balances.map((b) => String(b.balance_type).slice(0, 4)))].join(',')
  throw new BankError(`NO_BOOKED_BALANCE:${got || 'none'}`)
}

export interface SessionAccount {
  uid?: string | null
  identification_hash: string
  account_id?: { iban?: string } | null
  details?: string | null
  product?: string | null
  currency: string
}

/** Tilin nimi käyttäjälle. Rajapinnan `name` on tilinomistajan nimi, ei tilin,
 *  joten sitä ei käytetä. IBANista vain loppu, jotta kaksi samannimistä erottuu. */
export function accountName(a: SessionAccount): string {
  const tail = a.account_id?.iban?.replace(/\s/g, '').slice(-4)
  return `${a.details?.trim() || a.product?.trim() || 'Tili'}${tail ? ` ··${tail}` : ''}`
}

export interface Session {
  session_id: string
  accounts: SessionAccount[]
  aspsp: { name: string; country: string }
  access: { valid_until: string }
}

export type PsuHeaders = Record<string, string>

export interface BankApi {
  aspsps(): Promise<Aspsp[]>
  startAuth(p: { aspsp: Aspsp; state: string; redirectUrl: string; validUntil: string }): Promise<string>
  createSession(code: string): Promise<Session>
  deleteSession(id: string): Promise<void>
  balances(accountUid: string, psu?: PsuHeaders): Promise<Balance[]>
}

export function createBankApi(appId: string, privateKey: string, fetchFn: typeof fetch = fetch): BankApi {
  async function call<T>(method: string, path: string, body?: unknown, extra: PsuHeaders = {}): Promise<T> {
    let token: string
    try {
      token = signJwt(appId, privateKey)
    } catch {
      // Alkuperäinen virhe voi sisältää palan avaimesta.
      throw new BankError('PRIVATE_KEY_INVALID')
    }
    let res: Response
    try {
      res = await fetchFn(`${API_BASE}${path}`, {
        method,
        headers: {
          ...extra,
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new BankError('NETWORK_ERROR')
    }
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok) {
      const code = typeof json?.error === 'string' && /^[A-Z_]{1,60}$/.test(json.error) ? json.error : `HTTP_${res.status}`
      throw new BankError(code, res.status)
    }
    if (!json) throw new BankError('INVALID_RESPONSE', res.status)
    return json as T
  }

  return {
    aspsps: async () => (await call<{ aspsps: Aspsp[] }>('GET', '/aspsps?country=FI&psu_type=personal')).aspsps ?? [],
    startAuth: async ({ aspsp, state, redirectUrl, validUntil }) => {
      const { url } = await call<{ url: string }>('POST', '/auth', {
        // Vain saldot. Tilitapahtumiin ei pyydetä lupaa lainkaan.
        access: { valid_until: validUntil, balances: true, transactions: false },
        aspsp: { name: aspsp.name, country: aspsp.country },
        state,
        redirect_url: redirectUrl,
        psu_type: 'personal',
        language: 'fi',
      })
      return url
    },
    createSession: (code) => call<Session>('POST', '/sessions', { code }),
    deleteSession: async (id) => { await call('DELETE', `/sessions/${encodeURIComponent(id)}`) },
    balances: async (uid, psu) => {
      const path = `/accounts/${encodeURIComponent(uid)}/balances`
      const read = async (h?: PsuHeaders) => (await call<{ balances: Balance[] }>('GET', path, undefined, h)).balances ?? []
      try {
        return await read(psu)
      } catch (e) {
        // Pankki voi vaatia otsakkeen jota selain ei lähettänyt. Kaikki tai ei
        // mitään -säännön takia varatie on taustahaku ilman yhtäkään.
        if (psu && e instanceof BankError && e.code === 'PSU_HEADER_NOT_PROVIDED') return read()
        throw e
      }
    },
  }
}

type Headers = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

/** Otsakkeet jotka kertovat pankille, että ihminen on ruudun ääressä. Pankin
 *  oma päiväraja koskee vain taustahakuja. Ajastus ei saa lähettää näitä. */
export function psuHeaders(h: Headers): PsuHeaders | undefined {
  const ip = one(h['x-real-ip']) || one(h['x-forwarded-for']).split(',')[0].trim()
  if (!ip) return undefined
  const out: PsuHeaders = { 'Psu-Ip-Address': ip }
  const pairs: [string, string][] = [
    ['Psu-User-Agent', 'user-agent'], ['Psu-Referer', 'referer'], ['Psu-Accept', 'accept'],
    ['Psu-Accept-Encoding', 'accept-encoding'], ['Psu-Accept-Language', 'accept-language'],
  ]
  for (const [to, from] of pairs) if (one(h[from])) out[to] = one(h[from])
  return out
}
