// Pankkifunktioiden yhteinen ympäristö ja omistajan tarkistus.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createBankApi, type BankApi } from './_enableBanking.js'

export interface VercelReq {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}
export interface VercelRes {
  status: (code: number) => VercelRes
  setHeader: (k: string, v: string) => void
  json: (body: unknown) => void
  end: (body?: string) => void
}

/** Täsmälleen sama osoite kuin Enable Bankingin Control Panelissa. Kiinteä eikä
 *  pyynnöstä päätelty: Host-otsake on pyytäjän käsissä. */
export const REDIRECT_URL =
  process.env.ENABLEBANKING_REDIRECT_URL || 'https://macro-tracker-nine-olive.vercel.app/api/pankki-callback'

export interface BankEnv { db: SupabaseClient; api: BankApi; ownerId: string }

/** null jos yksikin muuttuja puuttuu. Omistaja on sama kuin MCP:n käyttäjä. */
export function bankEnv(): BankEnv | null {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MCP_USER_ID, ENABLEBANKING_APP_ID, ENABLEBANKING_PRIVATE_KEY } = process.env
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !MCP_USER_ID || !ENABLEBANKING_APP_ID || !ENABLEBANKING_PRIVATE_KEY) return null
  return {
    db: createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }),
    api: createBankApi(ENABLEBANKING_APP_ID, ENABLEBANKING_PRIVATE_KEY),
    ownerId: MCP_USER_ID,
  }
}

const header = (req: VercelReq, name: string) => {
  const v = req.headers[name]
  return (Array.isArray(v) ? v[0] : v) ?? ''
}

/** 200 = omistaja. Supabase vahvistaa tokenin; pyynnön omiin väitteisiin
 *  käyttäjästä ei luoteta. Ylläpitäjyys tai wealth-työkalu ei riitä. */
export async function ownerCheck(req: VercelReq): Promise<200 | 401 | 403 | 503> {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MCP_USER_ID } = process.env
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !MCP_USER_ID) return 503
  const jwt = header(req, 'authorization').replace(/^Bearer\s+/i, '')
  if (!jwt) return 401
  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db.auth.getUser(jwt)
  if (error || !data?.user) return 401
  return data.user.id === MCP_USER_ID ? 200 : 403
}
