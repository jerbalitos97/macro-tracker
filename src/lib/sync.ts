import { supabase } from './supabase'
import { fetchAllRows } from './fetchAll'
import type {
  AppData,
  Meal,
  WeightEntry,
  TrainingBurn,
  SpecialEvent,
  ExtraWorkout,
  DailyAdjustment,
  Settings,
} from '../types'

// ── Individual upserts (called on every mutation) ─────────────

/** Returns the `updated_at` it wrote, so the caller can tell its own write
 *  apart from a newer one made elsewhere — see pullSettingsIfNewer. */
export function syncSettings(userId: string, s: Settings): string {
  const stamp = new Date().toISOString()
  supabase
    ?.from('settings')
    .upsert({ user_id: userId, data: s, updated_at: stamp }, { onConflict: 'user_id' })
    .then(({ error }) => { if (error) console.warn('[sync] settings:', error.message) })
  return stamp
}

/** The settings row, but only when the cloud copy is newer than `since`.
 *
 *  Settings are pushed whole on every change and were pulled only at login. As
 *  long as the phone was the only writer that was enough. It no longer is: the
 *  MCP writes goal periods into this same row (api/mcp.ts, put_goal_period), and
 *  an app left open would neither show that change nor survive it — its next
 *  settings save would upload the stale copy over the top. Checking on every
 *  return to the foreground closes that gap without re-pulling everything.
 *
 *  Strictly newer, never merely different: an older cloud copy means our own
 *  last push has not landed yet, and adopting it would undo the user's edit. */
export async function pullSettingsIfNewer(
  userId: string,
  since: string | null,
): Promise<{ settings: Settings; updatedAt: string } | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('settings').select('data, updated_at').eq('user_id', userId).maybeSingle()
  if (error || !data?.updated_at) return null
  if (since && Date.parse(data.updated_at) <= Date.parse(since)) return null
  return { settings: data.data as Settings, updatedAt: data.updated_at }
}

export function syncMeal(userId: string, m: Meal) {
  supabase
    ?.from('meals')
    .upsert({
      id: m.id, user_id: userId, date: m.date, kcal: m.kcal, protein: m.protein,
      description: m.description ?? null, items: m.items ?? null,
    })
    .then(({ error }) => { if (error) console.warn('[sync] meal:', error.message) })
}

export function deleteMeal(userId: string, id: number) {
  supabase
    ?.from('meals')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteMeal:', error.message) })
}

export function syncWeight(userId: string, w: WeightEntry) {
  supabase
    ?.from('weight_entries')
    .upsert({ id: w.id, user_id: userId, date: w.date, kg: w.kg, exclude_from_trend: w.excludeFromTrend })
    .then(({ error }) => { if (error) console.warn('[sync] weight:', error.message) })
}

export function deleteWeight(userId: string, id: number) {
  supabase
    ?.from('weight_entries')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteWeight:', error.message) })
}

export function syncBurn(userId: string, b: TrainingBurn) {
  supabase
    ?.from('training_burns')
    .upsert({ id: b.id, user_id: userId, date: b.date, kcal: b.kcal, note: b.note })
    .then(({ error }) => { if (error) console.warn('[sync] burn:', error.message) })
}

export function deleteBurn(userId: string, id: number) {
  supabase
    ?.from('training_burns')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteBurn:', error.message) })
}

export function syncEvent(userId: string, e: SpecialEvent) {
  supabase
    ?.from('special_events')
    .upsert({
      id: e.id, user_id: userId, date: e.date, name: e.name,
      excess_kcal: e.excessKcal, buffer_days: e.bufferDays, buffer_direction: e.bufferDirection,
    })
    .then(({ error }) => { if (error) console.warn('[sync] event:', error.message) })
}

export function deleteEvent(userId: string, id: number) {
  supabase
    ?.from('special_events')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteEvent:', error.message) })
}

export function syncExtra(userId: string, x: ExtraWorkout) {
  supabase
    ?.from('extra_workouts')
    .upsert({ id: x.id, user_id: userId, date: x.date, kcal: x.kcal, note: x.note })
    .then(({ error }) => { if (error) console.warn('[sync] extra:', error.message) })
}

export function deleteExtra(userId: string, id: number) {
  supabase
    ?.from('extra_workouts')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteExtra:', error.message) })
}

export function syncAdjustment(userId: string, a: DailyAdjustment) {
  supabase
    ?.from('daily_adjustments')
    .upsert({ id: a.id, user_id: userId, date: a.date, kcal: a.kcal, note: a.note })
    .then(({ error }) => { if (error) console.warn('[sync] adjustment:', error.message) })
}

export function deleteAdjustment(userId: string, id: number) {
  supabase
    ?.from('daily_adjustments')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .then(({ error }) => { if (error) console.warn('[sync] deleteAdjustment:', error.message) })
}

// ── Bulk push (migration: local → cloud) ──────────────────────

export async function pushAllData(userId: string, data: AppData): Promise<'ok' | 'error'> {
  if (!supabase) return 'error'
  try {
    const ops: PromiseLike<unknown>[] = [
      supabase.from('settings').upsert(
        { user_id: userId, data: data.settings, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' },
      ),
    ]
    if (data.meals.length)
      ops.push(supabase.from('meals').upsert(data.meals.map((m) => ({ ...m, user_id: userId }))))
    if (data.weights.length)
      ops.push(supabase.from('weight_entries').upsert(
        data.weights.map((w) => ({
          id: w.id, user_id: userId, date: w.date, kg: w.kg, exclude_from_trend: w.excludeFromTrend,
        })),
      ))
    if (data.burns.length)
      ops.push(supabase.from('training_burns').upsert(data.burns.map((b) => ({ ...b, user_id: userId }))))
    if (data.events.length)
      ops.push(supabase.from('special_events').upsert(
        data.events.map((e) => ({
          id: e.id, user_id: userId, date: e.date, name: e.name,
          excess_kcal: e.excessKcal, buffer_days: e.bufferDays, buffer_direction: e.bufferDirection,
        })),
      ))
    if (data.extras.length)
      ops.push(supabase.from('extra_workouts').upsert(data.extras.map((x) => ({ ...x, user_id: userId }))))
    if (data.adjustments?.length)
      ops.push(supabase.from('daily_adjustments').upsert(data.adjustments.map((a) => ({ ...a, user_id: userId }))))

    await Promise.all(ops)
    return 'ok'
  } catch (err) {
    console.error('[sync] pushAllData failed:', err)
    return 'error'
  }
}

// ── Pull all (on login) ────────────────────────────────────────

/** `null` = pilvessä ei ole vielä mitään. `'error'` = haku epäonnistui, eikä
 *  pilven sisällöstä tiedetä mitään. Näitä ei saa sekoittaa: tyhjään pilveen
 *  työnnetään paikallinen data, joten verkkovirhe kirjoittaisi sen päälle. */
export async function pullAllData(userId: string): Promise<AppData | null | 'error'> {
  if (!supabase) return null
  try {
    const [settingsRes, mealsRows, weightsRows, burnsRows, eventsRows, extrasRows, adjustmentsRows] = await Promise.all([
      supabase.from('settings').select('data').eq('user_id', userId).maybeSingle(),
      fetchAllRows('meals', userId),
      fetchAllRows('weight_entries', userId),
      fetchAllRows('training_burns', userId),
      fetchAllRows('special_events', userId),
      fetchAllRows('extra_workouts', userId),
      fetchAllRows('daily_adjustments', userId),
    ])

    if (settingsRes.error) throw new Error(`settings: ${settingsRes.error.message}`)

    // If settings row doesn't exist yet, signal "empty cloud"
    if (!settingsRes.data) return null

    const weights: WeightEntry[] = weightsRows.map((r) => ({
      id: r.id,
      date: r.date,
      kg: Number(r.kg),
      excludeFromTrend: r.exclude_from_trend,
    }))

    const events: SpecialEvent[] = eventsRows.map((r) => ({
      id: r.id,
      date: r.date,
      name: r.name,
      excessKcal: Number(r.excess_kcal),
      bufferDays: r.buffer_days,
      bufferDirection: r.buffer_direction,
    }))

    return {
      settings: settingsRes.data.data as Settings,
      meals: mealsRows.map((r) => ({
        id: r.id,
        date: r.date,
        kcal: Number(r.kcal),
        protein: Number(r.protein),
        ...(r.description ? { description: String(r.description) } : {}),
        ...(Array.isArray(r.items) ? { items: (r.items as unknown[]).map(String) } : {}),
      })),
      weights,
      burns: burnsRows.map((r) => ({ id: r.id, date: r.date, kcal: Number(r.kcal), note: r.note })),
      events,
      extras: extrasRows.map((r) => ({ id: r.id, date: r.date, kcal: Number(r.kcal), note: r.note })),
      adjustments: adjustmentsRows.map((r) => ({ id: r.id, date: r.date, kcal: Number(r.kcal), note: r.note })),
    }
  } catch (err) {
    console.error('[sync] pullAllData failed:', err)
    return 'error'
  }
}
