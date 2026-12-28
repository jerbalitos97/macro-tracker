// Pankkiyhteyden lupaukset. Kaikki arvot, tunnisteet ja avaimet ovat keksittyjä.

import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const h = vi.hoisted(() => {
  Object.assign(process.env, {
    SUPABASE_URL: 'http://localhost', SUPABASE_SERVICE_ROLE_KEY: 'service', MCP_USER_ID: 'owner',
    ENABLEBANKING_APP_ID: 'app-1', CRON_SECRET: 'c'.repeat(64),
  })
  return { tables: {} as Record<string, Record<string, unknown>[]>, seq: 0, failWrites: '' }
})

// Muistinvarainen PostgREST. Unique-rajoitteet ovat mukana, koska juuri niihin
// saman päivän uusinta-ajo ja kertakäyttöinen state nojaavat.
vi.mock('@supabase/supabase-js', () => {
  class Q {
    f: ((r: Row) => boolean)[] = []
    op = 'select'; patch: Row = {}; rows: Row[] = []; conflict: string[] = []; one = false
    constructor(private t: string) { h.tables[t] ??= [] }
    select() { return this }
    order() { return this }
    limit() { return this }
    eq(k: string, v: unknown) { this.f.push((r) => r[k] === v); return this }
    neq(k: string, v: unknown) { this.f.push((r) => r[k] !== v); return this }
    is(k: string, v: unknown) { this.f.push((r) => (r[k] ?? null) === v); return this }
    gt(k: string, v: string) { this.f.push((r) => String(r[k]) > v); return this }
    lt(k: string, v: string) { this.f.push((r) => String(r[k]) < v); return this }
    maybeSingle() { this.one = true; return this }
    single() { this.one = true; return this }
    update(p: Row) { this.op = 'update'; this.patch = p; return this }
    delete() { this.op = 'delete'; return this }
    insert(r: Row) { this.op = 'insert'; this.rows = [r]; return this }
    upsert(r: Row | Row[], o: { onConflict: string }) {
      this.op = 'upsert'; this.rows = Array.isArray(r) ? r : [r]; this.conflict = o.onConflict.split(','); return this
    }
    run(): Row[] {
      const t = h.tables[this.t]
      const hit = t.filter((r) => this.f.every((x) => x(r)))
      if (this.op === 'update') hit.forEach((r) => Object.assign(r, this.patch))
      if (this.op === 'delete') h.tables[this.t] = t.filter((r) => !hit.includes(r))
      if (this.op === 'insert' || this.op === 'upsert') {
        return this.rows.map((row) => {
          const old = this.op === 'upsert' && t.find((r) => this.conflict.every((k) => r[k] === row[k]))
          if (old) return Object.assign(old, row)
          const made = { id: `${this.t}-${++h.seq}`, sync_enabled: false, asset_id: null, ...row }
          t.push(made)
          return made
        })
      }
      return hit
    }
    then<T>(ok: (v: unknown) => T) {
      if (this.op !== 'select' && h.failWrites === this.t) return Promise.resolve(ok({ data: null, error: { message: 'x' } }))
      const r = this.run()
      return Promise.resolve(ok({ data: this.one ? r[0] ?? null : r, error: null }))
    }
  }
  return {
    createClient: () => ({
      from: (t: string) => new Q(t),
      auth: { getUser: async (jwt: string) => (/^(owner|other)$/.test(jwt) ? { data: { user: { id: jwt } }, error: null } : { data: null, error: {} }) },
    }),
  }
})

import { createClient } from '@supabase/supabase-js'
import {
  BankError, accountName, consentUntil, createBankApi, findOp, pickBalance, psuHeaders, signJwt,
  type Aspsp, type Balance, type BankApi,
} from './_enableBanking.js'
import { acceptSession, consumeState, issueState, linkAccount, startConnection, syncBalances } from './_bankSync.js'
import pankki from './pankki.js'
import callback from './pankki-callback.js'
import cron from './pankki-cron.js'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
process.env.ENABLEBANKING_PRIVATE_KEY = PEM

const db = createClient('http://localhost', 'x')
const NOW = new Date('2026-03-10T04:10:00Z')
const LATER = '2026-09-01T00:00:00Z'
const OP: Aspsp = { name: 'OP Testi', country: 'FI', bic: 'OKOYFIHH', psu_types: ['personal'], maximum_consent_validity: 15_552_000 }
const booked = (amount: string): Balance[] => [
  { balance_type: 'CLAV', balance_amount: { currency: 'EUR', amount: '999.00' } },
  { balance_type: 'ITBD', balance_amount: { currency: 'EUR', amount } },
]

const fakeApi = <T extends Partial<BankApi>>(over: T = {} as T) => ({
  aspsps: vi.fn(async () => [OP]),
  startAuth: vi.fn(async (_: Parameters<BankApi['startAuth']>[0]) => 'https://bank.example/auth'),
  createSession: vi.fn(async (_code: string) => ({
    session_id: 's-new', aspsp: { name: 'OP Testi', country: 'FI' }, access: { valid_until: LATER },
    accounts: [{ uid: 'uid-new', identification_hash: 'hash-1', currency: 'EUR', product: 'Käyttötili' }],
  })),
  deleteSession: vi.fn(async () => {}),
  balances: vi.fn(async (_uid: string) => booked('12.50')),
  ...over,
})

const values = () => h.tables.wt_asset_values
const conn = () => h.tables.bank_connections[0]

beforeEach(() => {
  h.failWrites = ''
  h.tables = {
    bank_connections: [{ id: 'c1', user_id: 'owner', session_id: 's-old', status: 'active', valid_until: LATER, last_synced_at: null, last_error: null, last_error_at: null }],
    bank_accounts: [{ id: 'a1', user_id: 'owner', connection_id: 'c1', identification_hash: 'hash-1', account_uid: 'uid-1', name: 'Tili', currency: 'EUR', asset_id: 'asset-1', sync_enabled: true }],
    wt_assets: [{ id: 'asset-1', user_id: 'owner', name: 'Tili' }, { id: 'asset-2', user_id: 'other', name: 'Vieras' }],
    wt_asset_values: [{ id: 'v1', asset_id: 'asset-1', recorded_at: '2026-03-09', value: 10, source: 'manual' }],
    bank_auth_states: [],
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.unstubAllGlobals()
})

describe('JWT', () => {
  it('RS256, oikeat kentät, tunnin voimassaolo ja pätevä allekirjoitus', () => {
    const [head, body, sig] = signJwt('app-1', PEM, NOW).split('.')
    const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString())
    expect(read(head)).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-1' })
    const claims = read(body)
    expect(claims).toMatchObject({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: NOW.getTime() / 1000 })
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(3600)
    expect(verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey(publicKey.export({ type: 'spki', format: 'pem' })), Buffer.from(sig, 'base64url'))).toBe(true)
  })
  it('avain kelpaa myös \\n-merkeiksi muutettuna', () => {
    expect(signJwt('app-1', PEM.replace(/\n/g, '\\n'), NOW)).toBe(signJwt('app-1', PEM, NOW))
  })
  it('viallinen avain ei vuoda virheeseen', async () => {
    await expect(createBankApi('app-1', 'salainen-avain', vi.fn()).aspsps()).rejects.toThrow(/^PRIVATE_KEY_INVALID$/)
  })
})

describe('pankki ja suostumus', () => {
  it('OP löytyy BICillä nimestä riippumatta, ja epäselvä lista hylätään', () => {
    const other = { ...OP, name: 'Muu', bic: 'NDEAFIHH' }
    expect(findOp([other, { ...OP, name: 'Uusi nimi' }]).name).toBe('Uusi nimi')
    expect(() => findOp([other])).toThrow('OP_NOT_FOUND')
    expect(() => findOp([OP, { ...OP, name: 'Toinen' }])).toThrow('OP_AMBIGUOUS')
    expect(() => findOp([{ ...OP, psu_types: ['business'] }])).toThrow('OP_NOT_FOUND')
  })
  it('voimassaolo jää maksimin alle', () => {
    const ms = new Date(consentUntil(OP.maximum_consent_validity, NOW)).getTime() - NOW.getTime()
    expect(ms).toBeLessThan(OP.maximum_consent_validity * 1000)
    expect(ms).toBeGreaterThan((OP.maximum_consent_validity - 86_400) * 1000)
  })
  it('lupaa pyydetään vain saldoihin', async () => {
    const f = vi.fn(async (_u: unknown, _i?: RequestInit) => new Response(JSON.stringify({ url: 'https://x' })))
    await createBankApi('app-1', PEM, f as unknown as typeof fetch).startAuth({ aspsp: OP, state: 's', redirectUrl: 'https://r', validUntil: LATER })
    expect(JSON.parse(String(f.mock.calls[0][1]?.body)).access).toEqual({ valid_until: LATER, balances: true, transactions: false })
  })
  it('tilin nimessä ei ole omistajan nimeä eikä koko IBANia', () => {
    const a = { name: 'Omistaja', product: 'Käyttötili', account_id: { iban: 'FI00 0000 0000 0012 34' }, identification_hash: 'h', currency: 'EUR' }
    expect(accountName(a)).toBe('Käyttötili ··1234')
  })
})

describe('saldotyyppi', () => {
  it('kirjattu saldo, ei koskaan käytettävissä oleva', () => {
    expect(pickBalance(booked('1.23'), 'EUR')).toEqual({ value: 1.23, type: 'ITBD' })
    expect(() => pickBalance(booked('1').slice(0, 1), 'EUR')).toThrow('NO_BOOKED_BALANCE:CLAV')
  })
  it('puuttuva, tyhjä tai väärän valuutan summa on virhe eikä nolla', () => {
    expect(() => pickBalance([], 'EUR')).toThrow('NO_BOOKED_BALANCE')
    expect(() => pickBalance(booked(''), 'EUR')).toThrow('BALANCE_INVALID')
    expect(() => pickBalance(booked('5'), 'SEK')).toThrow('NO_BOOKED_BALANCE')
  })
  it('oikea nolla ja miinus kelpaavat', () => {
    expect(pickBalance(booked('0.00'), 'EUR').value).toBe(0)
    expect(pickBalance(booked('-4.10'), 'EUR').value).toBe(-4.1)
  })
})

describe('state', () => {
  it('toimii kerran, ja kantaan jää vain tiiviste', async () => {
    const s = await issueState(db, 'owner', NOW)
    expect(JSON.stringify(h.tables.bank_auth_states)).not.toContain(s)
    expect(await consumeState(db, s, NOW)).toBe('owner')
    expect(await consumeState(db, s, NOW)).toBeNull()
  })
  it('vanhenee, eikä arvattu kelpaa', async () => {
    const s = await issueState(db, 'owner', NOW)
    expect(await consumeState(db, s, new Date(NOW.getTime() + 16 * 60_000))).toBeNull()
    expect(await consumeState(db, 'arvaus', NOW)).toBeNull()
    expect(await consumeState(db, '', NOW)).toBeNull()
  })
  it('jokainen aloitus saa oman satunnaisen staten', async () => {
    const api = fakeApi()
    await startConnection(db, api, 'owner', 'https://r', NOW)
    await startConnection(db, api, 'owner', 'https://r', NOW)
    const [a, b] = api.startAuth.mock.calls.map((c) => c[0].state)
    expect(a).not.toBe(b)
    expect(a.length).toBeGreaterThanOrEqual(43)
  })
})

describe('yhteyden uusinta', () => {
  it('tili tunnistetaan hashilla: liitos säilyy, uid vaihtuu, vanha yhteys poistuu', async () => {
    const api = fakeApi()
    await acceptSession(db, api, 'owner', 'code')
    expect(h.tables.bank_accounts).toHaveLength(1)
    expect(h.tables.bank_accounts[0]).toMatchObject({ account_uid: 'uid-new', asset_id: 'asset-1', sync_enabled: true, connection_id: conn().id })
    expect(h.tables.bank_connections).toHaveLength(1)
    expect(conn().session_id).toBe('s-new')
    expect(api.deleteSession).toHaveBeenCalledWith('s-old')
  })
  it('tyhjä tililista ei korvaa toimivaa yhteyttä', async () => {
    const base = fakeApi()
    const api = fakeApi({ createSession: async () => ({ ...(await base.createSession('code')), accounts: [] }) })
    await expect(acceptSession(db, api, 'owner', 'code')).rejects.toThrow('NO_LINKED_ACCOUNTS')
    expect(conn().session_id).toBe('s-old')
  })
  it('uusi tili ei synkkaa ennen kuin se valitaan', async () => {
    h.tables.bank_accounts = []
    await acceptSession(db, fakeApi(), 'owner', 'code')
    expect(h.tables.bank_accounts[0]).toMatchObject({ sync_enabled: false, asset_id: null })
    expect(h.tables.wt_assets).toHaveLength(2)
  })
})

describe('synkka', () => {
  it('saman päivän uusinta-ajo päivittää saman rivin', async () => {
    await syncBalances(db, fakeApi(), 'owner', { now: NOW })
    const r = await syncBalances(db, fakeApi({ balances: async () => booked('20.00') }), 'owner', { now: NOW })
    expect(r.outcome).toBe('ok')
    expect(values().filter((v) => v.recorded_at === '2026-03-10')).toMatchObject([{ value: 20, source: 'op' }])
    expect(values()).toHaveLength(2)
    expect(conn()).toMatchObject({ status: 'active', last_synced_at: NOW.toISOString() })
  })
  it('päivä on Suomen päivä, ei UTC:n', async () => {
    await syncBalances(db, fakeApi(), 'owner', { now: new Date('2026-03-10T22:30:00Z') })
    expect(values().at(-1)!.recorded_at).toBe('2026-03-11')
  })
  it('vanhentunut sessio: ei kirjoitusta, tila expired, ei uusia kutsuja', async () => {
    const api = fakeApi({ balances: vi.fn(async () => { throw new BankError('EXPIRED_SESSION', 401) }) })
    expect((await syncBalances(db, api, 'owner', { now: NOW })).outcome).toBe('expired')
    expect(conn()).toMatchObject({ status: 'expired', last_error: 'EXPIRED_SESSION', last_synced_at: null })
    await syncBalances(db, api, 'owner', { now: NOW })
    expect(api.balances).toHaveBeenCalledTimes(1)
    expect(values()).toHaveLength(1)
  })
  it('valid_until ohi: pankkia ei kutsuta lainkaan', async () => {
    conn().valid_until = '2026-03-01T00:00:00Z'
    const api = fakeApi()
    expect((await syncBalances(db, api, 'owner', { now: NOW })).outcome).toBe('expired')
    expect(api.balances).not.toHaveBeenCalled()
  })
  it('429: ei uutta hakua samana päivänä, seuraavana kyllä', async () => {
    const limited = fakeApi({ balances: vi.fn(async () => { throw new BankError('ASPSP_RATE_LIMIT_EXCEEDED', 429) }) })
    h.tables.bank_accounts.push({ ...h.tables.bank_accounts[0], id: 'a2', account_uid: 'uid-2', asset_id: 'asset-3' })
    expect((await syncBalances(db, limited, 'owner', { now: NOW })).outcome).toBe('rate_limited')
    expect(limited.balances).toHaveBeenCalledTimes(1)
    expect(conn().status).toBe('active')
    expect(values()).toHaveLength(1)

    const api = fakeApi()
    const psu = { 'Psu-Ip-Address': '192.0.2.1' }
    expect((await syncBalances(db, api, 'owner', { now: new Date('2026-03-10T15:00:00Z'), psu })).outcome).toBe('rate_limited')
    expect(api.balances).not.toHaveBeenCalled()
    expect((await syncBalances(db, api, 'owner', { now: new Date('2026-03-11T04:00:00Z') })).outcome).toBe('ok')
    expect(conn().last_error).toBeNull()
  })
  it('virheessä vanha saldo jää, muut tilit päivittyvät ja yhteys toipuu', async () => {
    h.tables.bank_accounts.push({ ...h.tables.bank_accounts[0], id: 'a2', account_uid: 'uid-2', asset_id: 'asset-3' })
    const api = fakeApi({ balances: async (uid) => { if (uid === 'uid-1') throw new BankError('ASPSP_ERROR', 500); return booked('7.00') } })
    expect(await syncBalances(db, api, 'owner', { now: NOW })).toMatchObject({ outcome: 'error', synced: 1 })
    expect(values().filter((v) => v.asset_id === 'asset-1')).toMatchObject([{ value: 10 }])
    expect(conn()).toMatchObject({ status: 'error', last_synced_at: null })
    expect((await syncBalances(db, fakeApi(), 'owner', { now: NOW })).outcome).toBe('ok')
    expect(conn().status).toBe('active')
  })
  it('epäonnistunut tallennus ei näytä onnistuneelta', async () => {
    h.failWrites = 'wt_asset_values'
    expect(await syncBalances(db, fakeApi(), 'owner', { now: NOW })).toMatchObject({ outcome: 'error', synced: 0 })
    expect(conn().last_synced_at).toBeNull()
  })
  it('lokissa ei ole saldoa eikä tilin tunnistetta', async () => {
    await syncBalances(db, fakeApi({ balances: async () => booked('31337.00').slice(0, 1) }), 'owner', { now: NOW })
    const log = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(log).toContain('NO_BOOKED_BALANCE')
    for (const secret of ['999', '31337', 'uid-1', 'hash-1', 's-old']) expect(log).not.toContain(secret)
  })
  it('ajastus ei lähetä käyttäjäotsakkeita, nappi lähettää', async () => {
    const f = vi.fn(async (_u: unknown, _i?: RequestInit) => new Response(JSON.stringify({ balances: booked('1') })))
    const api = createBankApi('app-1', PEM, f as unknown as typeof fetch)
    await syncBalances(db, api, 'owner', { now: NOW })
    await syncBalances(db, api, 'owner', { now: NOW, psu: psuHeaders({ 'x-forwarded-for': '192.0.2.1, 10.0.0.1' }) })
    const sent = f.mock.calls.map((c) => (c[1]?.headers as Record<string, string>)['Psu-Ip-Address'])
    expect(sent).toEqual([undefined, '192.0.2.1'])
  })
})

describe('tilin liitos', () => {
  const extra = () => h.tables.bank_accounts.push({ id: 'a2', user_id: 'owner', currency: 'EUR', asset_id: null, sync_enabled: false })
  it('yksi tili per asset', async () => {
    extra()
    await expect(linkAccount(db, 'owner', { accountId: 'a2', assetId: 'asset-1' })).rejects.toThrow('ASSET_ALREADY_LINKED')
  })
  it('toisen käyttäjän assetiin tai tiliin ei pääse', async () => {
    extra()
    await expect(linkAccount(db, 'owner', { accountId: 'a2', assetId: 'asset-2' })).rejects.toThrow('ASSET_NOT_FOUND')
    await expect(linkAccount(db, 'other', { accountId: 'a1', assetId: null })).rejects.toThrow('ACCOUNT_NOT_FOUND')
  })
  it('uusi asset syntyy vain pyynnöstä, ja irrotus lopettaa synkan', async () => {
    extra()
    await linkAccount(db, 'owner', { accountId: 'a2', newAssetName: 'Säästöt' })
    const made = h.tables.wt_assets.at(-1)!
    expect(made).toMatchObject({ user_id: 'owner', name: 'Säästöt' })
    expect(h.tables.bank_accounts[1]).toMatchObject({ asset_id: made.id, sync_enabled: true })
    await linkAccount(db, 'owner', { accountId: 'a2', assetId: null })
    expect(h.tables.bank_accounts[1]).toMatchObject({ asset_id: null, sync_enabled: false })
  })
  it('valuuttatiliä ei voi synkata', async () => {
    extra(); h.tables.bank_accounts[1].currency = 'USD'
    await expect(linkAccount(db, 'owner', { accountId: 'a2', newAssetName: 'x' })).rejects.toThrow('CURRENCY_NOT_SUPPORTED')
  })
})

// Samat funktiot joita Vercel kutsuu.
describe('pääsy', () => {
  const call = async (fn: typeof pankki, req: Partial<Parameters<typeof pankki>[0]>) => {
    const out = { status: 0, body: undefined as unknown }
    const res = {
      status(c: number) { out.status = c; return res }, setHeader() {},
      json(b: unknown) { out.body = b }, end(b?: string) { out.body = b },
    }
    await fn({ method: 'POST', headers: {}, ...req }, res)
    return out
  }
  const noNetwork = () => { const f = vi.fn(); vi.stubGlobal('fetch', f); return f }

  it('toinen käyttäjä ja kirjautumaton eivät saa mitään eivätkä muuta mitään', async () => {
    const f = noNetwork()
    const before = JSON.stringify(h.tables)
    for (const action of ['status', 'start', 'link', 'sync']) {
      const other = await call(pankki, { headers: { authorization: 'Bearer other' }, body: { action } })
      expect(other).toEqual({ status: 403, body: { error: 'FORBIDDEN' } })
      expect((await call(pankki, { body: { action } })).status).toBe(401)
      expect((await call(pankki, { headers: { authorization: 'Bearer väärä' }, body: { action } })).status).toBe(401)
    }
    expect(f).not.toHaveBeenCalled()
    expect(JSON.stringify(h.tables)).toBe(before)
  })
  it('omistaja näkee tilan ilman session tunnusta', async () => {
    const r = await call(pankki, { headers: { authorization: 'Bearer owner' }, body: { action: 'status' } })
    expect(r.status).toBe(200)
    expect(JSON.stringify(r.body)).not.toMatch(/s-old|uid-1|hash-1/)
  })
  it('callback hylkää väärän, toistetun ja toisen käyttäjän staten', async () => {
    const f = noNetwork()
    const other = await issueState(db, 'other')
    for (const state of ['arvaus', other]) {
      expect((await call(callback, { method: 'GET', query: { state, code: 'c' } })).status).toBe(400)
    }
    const mine = await issueState(db, 'owner')
    expect((await call(callback, { method: 'GET', query: { state: mine, error: 'access_denied' } })).status).toBe(200)
    expect((await call(callback, { method: 'GET', query: { state: mine, code: 'c' } })).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
    expect(conn().session_id).toBe('s-old')
  })
  it('callback ei tulosta osoitteen parametreja', async () => {
    const r = await call(callback, { method: 'GET', query: { state: '<script>x', error_description: '<script>y' } })
    expect(String(r.body)).not.toContain('<script>')
  })
  it('ajastus vaatii secretin', async () => {
    const f = noNetwork()
    expect((await call(cron, { method: 'GET' })).status).toBe(401)
    expect((await call(cron, { method: 'GET', headers: { authorization: 'Bearer owner' } })).status).toBe(401)
    expect(f).not.toHaveBeenCalled()
    f.mockImplementation(async () => new Response(JSON.stringify({ balances: booked('3') })))
    conn().valid_until = '2999-01-01T00:00:00Z'
    const r = await call(cron, { method: 'GET', headers: { authorization: `Bearer ${'c'.repeat(64)}` } })
    expect(r).toEqual({ status: 200, body: { outcome: 'ok', synced: 1, errors: [] } })
  })
})
