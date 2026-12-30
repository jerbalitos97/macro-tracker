import { supabase } from './supabase'

/** PostgREST palauttaa enintään 1000 riviä pyyntöä kohti ja katkaisee loput
 *  ilman virhettä. Sivukoko on tarkoituksella sen alle: vajaa sivu tarkoittaa
 *  silloin aina loppua eikä palvelimen kattoa. */
export const PAGE_SIZE = 500

/** Kaikki käyttäjän rivit taulusta, jonka avain on numeerinen `id`.
 *
 *  Kasvava taulu (ateriat, tottumuskirjaukset) on haettava tämän kautta:
 *  paljas `select('*')` pudotti tuhannen rivin jälkeen uusimmat ateriat, ja
 *  koska pilvi korvaa paikallisen tilan, ne näyttivät tallentumattomilta.
 *
 *  Sivutus kulkee id:n eikä offsetin mukaan, joten kesken haun poistettu rivi
 *  ei siirrä seuraavaa sivua. Heittää virheestä: osittainen lista näyttäisi
 *  kutsujalle samalta kuin täysi. */
export async function fetchAllRows(table: string, userId: string): Promise<any[]> {
  if (!supabase) return []
  const rows: any[] = []
  for (;;) {
    let q = supabase.from(table).select('*').eq('user_id', userId)
    if (rows.length) q = q.gt('id', rows[rows.length - 1].id)
    const { data, error } = await q.order('id', { ascending: true }).limit(PAGE_SIZE)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...(data ?? []))
    if ((data ?? []).length < PAGE_SIZE) return rows
  }
}
