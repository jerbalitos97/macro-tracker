import { useCallback, useEffect, useState } from 'react'
import { bankErrorText, bankRequest, bankWarning, BankRequestError, type BankAccount, type BankStatus } from '../../lib/wealth/bank'
import type { Asset } from '../../lib/wealth/types'
import { Button, Card } from '../ui'

const NEW = 'new'

const when = (iso: string) =>
  new Intl.DateTimeFormat('fi-FI', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const day = (iso: string) => new Intl.DateTimeFormat('fi-FI').format(new Date(iso))

// Sama syy kuin wealthCachella: paluu näkymään ei saa heiluttaa sivua.
let cache: BankStatus | null = null

/** OP-yhteyden tila ja tilien liitokset. Näkyy vain omistajalle: palvelin
 *  vastaa muille 403, eikä heille piirretä mitään. */
export default function BankPanel({ assets, onChange }: { assets: Asset[]; onChange: () => void }) {
  const [status, setStatus] = useState(cache)
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const apply = (s: BankStatus) => { cache = s; setStatus(s) }

  const load = useCallback(async () => {
    try {
      apply(await bankRequest('status'))
      setError(null)
    } catch (e) {
      // 403 = ei omistaja, 503 = palvelinta ei ole vielä määritetty.
      if (e instanceof BankRequestError && [401, 403, 503].includes(e.status)) { cache = null; setHidden(true) }
      else setError(bankErrorText(e))
    }
  }, [])

  // Tunnistautuminen tapahtuu toisessa sovelluksessa, joten tila haetaan
  // uudelleen aina kun Fridayhin palataan.
  useEffect(() => {
    void load()
    const onShow = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [load])

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(null); setNote(null)
    try { await fn() } catch (e) { setError(bankErrorText(e)) } finally { setBusy(null) }
  }

  const connect = () => run('start', async () => {
    const { url } = await bankRequest<{ url: string }>('start')
    window.location.assign(url)
  })

  const sync = () => run('sync', async () => {
    const s = await bankRequest('sync')
    apply(s)
    if (s.sync?.outcome === 'ok') setNote(`Saldot päivitetty (${s.sync.balanceTypes.join(', ')}).`)
    if (s.sync?.outcome === 'nothing') setNote('Valitse ensin synkattavat tilit.')
    if (s.sync?.synced) onChange()
  })

  const link = (a: BankAccount, value: string) => run(a.id, async () => {
    apply(await bankRequest('link', {
      accountId: a.id,
      ...(value === NEW ? { newAssetName: a.name } : { assetId: value || null }),
    }))
    if (value === NEW) onChange()
  })

  if (hidden || (!status && !error)) return null
  const conn = status?.connections[0]
  const warning = status && bankWarning(status)
  const linked = new Set(status?.accounts.map((a) => a.assetId))

  return (
    <Card className="flex flex-col gap-3 !p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-medium leading-6 text-text">OP-saldot</h2>
        {conn && (
          <span className="text-[14px] text-fg-muted">
            {conn.lastSyncedAt ? `Päivitetty ${when(conn.lastSyncedAt)}` : 'Ei vielä päivitetty'}
          </span>
        )}
      </div>

      {warning && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-[14px] ${
          warning.severe ? 'border-danger/40 bg-danger/10 text-danger' : 'border-[#facc15]/40 bg-[#facc15]/10 text-[#fde68a]'
        }`}>
          {warning.text}
        </p>
      )}
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      {note && <p role="status" className="text-[14px] text-fg-muted">{note}</p>}

      {status && !conn && (
        <p className="text-[14px] leading-5 text-fg-muted">
          Yhdistä OP, niin tilien saldot päivittyvät joka aamu. Friday saa lukea vain saldot.
        </p>
      )}

      {status?.accounts.map((a) => (
        <label key={a.id} className="flex flex-col gap-1">
          <span className="text-[14px] text-text">{a.name}</span>
          <select
            className="min-h-12 rounded-xl border border-white/[0.18] bg-modal px-3 text-[16px] text-text disabled:opacity-50"
            value={a.syncEnabled ? a.assetId ?? '' : ''}
            disabled={busy !== null || a.currency !== 'EUR'}
            onChange={(e) => void link(a, e.target.value)}
          >
            <option value="">{a.currency === 'EUR' ? 'Ei synkata' : `Ei synkata (${a.currency})`}</option>
            {assets.filter((x) => x.id === a.assetId || !linked.has(x.id)).map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
            <option value={NEW}>+ Uusi asset tälle tilille</option>
          </select>
        </label>
      ))}

      {status && (
        <div className="flex flex-wrap items-center gap-2">
          {conn && conn.status !== 'expired' && (
            <Button type="button" variant="action" disabled={busy !== null} onClick={() => void sync()}>
              {busy === 'sync' ? 'Haetaan…' : 'Päivitä nyt'}
            </Button>
          )}
          <Button type="button" variant="action" disabled={busy !== null} onClick={() => void connect()}>
            {busy === 'start' ? 'Avataan…' : conn ? 'Uusi yhteys' : 'Yhdistä OP'}
          </Button>
          {conn && conn.status !== 'expired' && (
            <span className="text-[14px] text-fg-muted">Voimassa {day(conn.validUntil)} asti</span>
          )}
        </div>
      )}
    </Card>
  )
}
