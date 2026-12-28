// Paluu OP-mobiilista. Rekisteröity Enable Bankingiin redirect-osoitteena.
//
// Sivu ei vaadi kirjautumista, koska iPhonella OP palaa Safariin eikä
// kotivalikon Fridayhin, eikä niillä ole yhteistä istuntoa. Käyttäjä tunnetaan
// statesta: sen voi luoda vain kirjautunut omistaja, ja se toimii kerran.

import { bankEnv, type VercelReq, type VercelRes } from './_bankEnv.js'
import { acceptSession, consumeState, syncBalances } from './_bankSync.js'
import { BankError, psuHeaders } from './_enableBanking.js'

export const config = { maxDuration: 60 }

const page = (title: string, text: string) => `<!doctype html>
<html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0f14;color:#e6edf0;font:17px/1.5 -apple-system,system-ui,sans-serif}
main{max-width:22rem;padding:2rem}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;color:#a9b6ba}</style></head>
<body><main><h1>${title}</h1><p>${text}</p></main></body></html>`

export default async function handler(req: VercelReq, res: VercelRes) {
  // Tekstit ovat aina vakioita: osoitteen parametreja ei tulosteta sivulle.
  const show = (code: number, title: string, text: string) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.status(code).end(page(title, text))
  }
  if (req.method !== 'GET') { show(405, 'Väärä pyyntö', 'Avaa Friday ja yritä uudelleen.'); return }
  const env = bankEnv()
  if (!env) { show(503, 'Yhteyttä ei ole määritetty', 'Palvelimelta puuttuu asetuksia.'); return }
  const { db, api, ownerId } = env
  const q = (k: string) => { const v = req.query?.[k]; return (Array.isArray(v) ? v[0] : v) ?? '' }

  try {
    const userId = await consumeState(db, q('state'))
    if (!userId || userId !== ownerId) {
      show(400, 'Linkki ei kelpaa', 'Se on vanhentunut tai jo käytetty. Aloita uudelleen Fridayn Wealth-näkymästä.')
      return
    }
    if (q('error') || !q('code')) {
      show(200, 'Yhteyttä ei luotu', 'Tunnistautuminen keskeytyi. Voit aloittaa uudelleen Fridayn Wealth-näkymästä.')
      return
    }
    await acceptSession(db, api, userId, q('code'))
  } catch (e) {
    const code = e instanceof BankError ? e.code : 'UNEXPECTED'
    console.error('pankki-callback', code)
    if (code === 'NO_LINKED_ACCOUNTS') {
      show(200, 'Yhtään tiliä ei löytynyt', 'Linkitä tilit ensin Enable Bankingin Control Panelissa ja yritä sitten uudelleen.')
    } else {
      show(502, 'Yhteyden luonti epäonnistui', 'Yritä uudelleen Fridayn Wealth-näkymästä.')
    }
    return
  }
  // Uusittu yhteys päivittää saldot heti. Virhe tässä ei tee yhteydestä
  // epäonnistunutta, ja se näkyy joka tapauksessa Wealthissa.
  await syncBalances(db, api, ownerId, { psu: psuHeaders(req.headers) }).catch(() => {})
  show(200, 'Yhteys OP:hen on valmis', 'Palaa Fridayhin ja avaa Wealth.')
}
