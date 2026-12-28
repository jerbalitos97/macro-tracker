// Aamun saldohaku. Vercel Cron kutsuu tätä kerran päivässä (vercel.json) ja
// lähettää Authorization: Bearer <CRON_SECRET>.
//
// Ei käyttäjäotsakkeita: kukaan ei ole ruudun ääressä.

import { bankEnv, type VercelReq, type VercelRes } from './_bankEnv.js'
import { syncBalances } from './_bankSync.js'
import { BankError } from './_enableBanking.js'
import { tokenMatches } from './feedback-queue.js'

export const config = { maxDuration: 60 }

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store')
  if (!tokenMatches(String(req.headers.authorization ?? ''), process.env.CRON_SECRET ?? '')) {
    res.status(401).json({ error: 'UNAUTHORIZED' })
    return
  }
  const env = bankEnv()
  if (!env) { res.status(503).json({ error: 'NOT_CONFIGURED' }); return }
  try {
    const { outcome, synced, errors } = await syncBalances(env.db, env.api, env.ownerId)
    // Virhe näkyy myös Vercelin cron-lokissa punaisena.
    res.status(outcome === 'error' || outcome === 'expired' ? 502 : 200).json({ outcome, synced, errors })
  } catch (e) {
    const code = e instanceof BankError ? e.code : 'UNEXPECTED'
    console.error('pankki-cron', code)
    res.status(502).json({ error: code })
  }
}
