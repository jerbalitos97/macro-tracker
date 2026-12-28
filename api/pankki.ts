// OP-yhteyden hallinta sovelluksesta. Vain omistajalle.
//
// POST { action: 'status' }                                 yhteydet ja tilit
// POST { action: 'start' }                                  → { url } OP:n tunnistautumiseen
// POST { action: 'link', accountId, assetId | newAssetName } liitä tili (assetId null = irrota)
// POST { action: 'sync' }                                   Päivitä nyt
//
// Myös tila on POST: service workerin vanhat versiot välimuistittavat kaikki
// GET-pyynnöt, ja tila jäisi puhelimessa ensimmäiseen vastaukseen.

import { bankEnv, ownerCheck, REDIRECT_URL, type VercelReq, type VercelRes } from './_bankEnv.js'
import { bankStatus, linkAccount, startConnection, syncBalances } from './_bankSync.js'
import { BankError, psuHeaders } from './_enableBanking.js'

export const config = { maxDuration: 60 }

const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.status(405).json({ error: 'METHOD_NOT_ALLOWED' }); return }
  const who = await ownerCheck(req)
  if (who !== 200) { res.status(who).json({ error: who === 403 ? 'FORBIDDEN' : who === 401 ? 'UNAUTHORIZED' : 'NOT_CONFIGURED' }); return }
  const env = bankEnv()
  if (!env) { res.status(503).json({ error: 'NOT_CONFIGURED' }); return }
  const { db, api, ownerId } = env
  const body = (req.body ?? {}) as Record<string, unknown>

  try {
    switch (body.action) {
      case 'status':
        break
      case 'start':
        res.status(200).json({ url: await startConnection(db, api, ownerId, REDIRECT_URL) })
        return
      case 'link': {
        const { accountId, assetId, newAssetName } = body
        if (!isUuid(accountId) || (assetId != null && !isUuid(assetId)) || (newAssetName != null && typeof newAssetName !== 'string')) {
          throw new BankError('BAD_REQUEST', 400)
        }
        await linkAccount(db, ownerId, { accountId, assetId: assetId ?? null, newAssetName: newAssetName ?? undefined })
        break
      }
      case 'sync': {
        const sync = await syncBalances(db, api, ownerId, { psu: psuHeaders(req.headers) })
        res.status(200).json({ ...(await bankStatus(db, ownerId)), sync })
        return
      }
      default:
        throw new BankError('BAD_REQUEST', 400)
    }
    res.status(200).json(await bankStatus(db, ownerId))
  } catch (e) {
    const err = e instanceof BankError ? e : new BankError('UNEXPECTED')
    console.error('pankki', String(body.action).slice(0, 10), err.code)
    // Pankin oma 401/403 ei saa näyttää sovellukselle omalta 403:lta.
    const own = ['BAD_REQUEST', 'ACCOUNT_NOT_FOUND', 'ASSET_NOT_FOUND', 'ASSET_ALREADY_LINKED', 'CURRENCY_NOT_SUPPORTED']
    res.status(own.includes(err.code) ? err.status : 502).json({ error: err.code })
  }
}
