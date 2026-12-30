import { beforeEach, expect, it, vi } from 'vitest'

// Käyttäytyy kuten PostgREST: korkeintaan 1000 riviä, ei virhettä katkaisusta.
const db = vi.hoisted(() => ({ rows: [] as { id: number }[], failAfter: Infinity }))
vi.mock('./supabase', () => ({
  supabase: {
    from: () => {
      let after = -Infinity
      let cap = 1000
      const q: any = {
        select: () => q, eq: () => q, order: () => q,
        gt: (_: string, v: number) => { after = v; return q },
        limit: (n: number) => { cap = Math.min(1000, n); return q },
        maybeSingle: async () => ({ data: { data: {} }, error: null }),
        then: (ok: any) => ok(after >= db.failAfter
          ? { data: null, error: { message: 'katkesi' } }
          : { data: db.rows.filter((r) => r.id > after).slice(0, cap), error: null }),
      }
      return q
    },
  },
}))
import { fetchAllRows } from './fetchAll'
import { pullAllData } from './sync'

beforeEach(() => { db.failAfter = Infinity })
const fill = (n: number) => { db.rows = Array.from({ length: n }, (_, i) => ({ id: i + 1 })) }

it.each([0, 499, 500, 1000, 1008, 2300])('hakee kaikki %i riviä', async (n) => {
  fill(n)
  expect((await fetchAllRows('meals', 'u')).map((r) => r.id)).toEqual(db.rows.map((r) => r.id))
})

it('kesken jäänyt haku on virhe, ei vajaa lista eikä tyhjä pilvi', async () => {
  fill(1008)
  db.failAfter = 500
  expect(await pullAllData('u')).toBe('error')
})
