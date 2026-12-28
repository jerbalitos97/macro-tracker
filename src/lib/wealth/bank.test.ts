import { describe, expect, it } from 'vitest'
import { bankWarning, type BankStatus } from './bank'

const NOW = new Date('2026-03-10T08:00:00Z')
const status = (c: Partial<BankStatus['connections'][0]> = {}, connected = true): BankStatus => ({
  connections: [{
    id: 'c', aspspName: 'OP', status: 'active', validUntil: '2026-08-01T00:00:00Z',
    lastSyncedAt: '2026-03-10T04:05:00Z', lastError: null, createdAt: '2026-02-01T00:00:00Z', ...c,
  }],
  accounts: [{ id: 'a', connected, name: 'Tili', currency: 'EUR', assetId: 'x', syncEnabled: true }],
})

describe('bankWarning', () => {
  it('kunnossa oleva yhteys on hiljaa', () => expect(bankWarning(status(), NOW)).toBeNull())
  it('katkennut, virheellinen ja pysähtynyt ajastus ovat vakavia', () => {
    expect(bankWarning(status({ status: 'expired' }), NOW)?.severe).toBe(true)
    expect(bankWarning(status({ validUntil: '2026-03-10T07:00:00Z' }), NOW)?.severe).toBe(true)
    expect(bankWarning(status({ status: 'error', lastError: 'ASPSP_ERROR' }), NOW)?.text).toContain('ASPSP_ERROR')
    expect(bankWarning(status({ lastSyncedAt: '2026-03-08T04:05:00Z' }), NOW)?.text).toContain('36')
    expect(bankWarning(status({}, false), NOW)?.severe).toBe(true)
    expect(bankWarning({ ...status(), connections: [] }, NOW)?.severe).toBe(true)
  })
  it('vanheneminen: varoitus alkaa 14 päivää ennen', () => {
    expect(bankWarning(status({ validUntil: '2026-03-24T07:00:00Z' }), NOW)).toEqual({ severe: false, text: expect.stringContaining('14') })
    expect(bankWarning(status({ validUntil: '2026-03-24T09:00:00Z' }), NOW)).toBeNull()
  })
  it('ei yhteyttä eikä synkattavaa: ei varoitusta', () => {
    expect(bankWarning({ connections: [], accounts: [] }, NOW)).toBeNull()
  })
})
