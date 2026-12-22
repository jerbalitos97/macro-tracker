import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react'
import type { Settings, SpecialEvent, ExtraWorkout, Meal, WeightEntry, TrainingBurn, DailyAdjustment, AppData, Habit, HabitEntry } from './types'
import { toISO, addDays } from './lib/dates'
import { computeDays } from './lib/compute'
import { computeWeightTrend } from './lib/weight'
import { getActiveGoal } from './lib/goalPeriods'
import { compensationTag } from './lib/compensation'
import { loadData, saveData, exportJSON, importJSON, storageUsedBytes } from './lib/storage'
import {
  syncSettings, syncMeal, deleteMeal as syncDeleteMeal,
  syncWeight, deleteWeight as syncDeleteWeight,
  syncBurn, deleteBurn as syncDeleteBurn,
  syncEvent, deleteEvent as syncDeleteEvent,
  syncExtra, deleteExtra as syncDeleteExtra,
  syncAdjustment, deleteAdjustment as syncDeleteAdjustment,
  pushAllData, pullAllData, pullSettingsIfNewer,
} from './lib/sync'
import {
  listHabits, syncHabit, archiveHabit as archiveHabitRemote, reorderHabits,
  listEntries as listHabitEntries, syncEntry as syncHabitEntry,
} from './lib/habits'
import { useAuth } from './contexts/AuthContext'
import { NavBar, AppBar } from './components/NavBar'
import type { View } from './components/NavBar'
import { SyncBadge } from './components/SyncBadge'
import type { SyncStatus } from './components/SyncBadge'
import { MigrationPrompt } from './components/MigrationPrompt'
import { SurplusPrompt } from './components/SurplusPrompt'
import { getAcknowledgedSurpluses, acknowledgeSurplus } from './lib/surplusAck'
import { LoginView } from './views/LoginView'
import { ResetPasswordView } from './views/ResetPasswordView'
import { LogCalendarView } from './views/LogCalendarView'
import { recoveryTokenFromUrl } from './lib/passwordReset'
import { LockScreen, LockOfferSheet, useAppLock } from './components/AppLock'
import { getLock, takeLockOffer } from './lib/appLock'
import { HomeView } from './views/HomeView'
import { SnackbarHost } from './components/ui/Snackbar'
import { WealthView, prefetchWealth } from './views/WealthView'
import { FinanceMonthView } from './views/FinanceMonthView'
import { FinanceFundsView } from './views/FinanceFundsView'
import { FinancePlanView } from './views/FinancePlanView'
import { startFinance } from './lib/finance/store'
import { WealthSettingsView } from './views/WealthSettingsView'
import { WorkoutView } from './views/WorkoutView'
import { GroceryView, prefetchGrocery } from './views/GroceryView'
import { sharedListIdFromUrl } from './lib/grocery'
import { TodayView } from './views/TodayView'
import { CalendarView } from './views/CalendarView'
import { WeightView } from './views/WeightView'
import { AnalysisView } from './views/AnalysisView'
import { PlanningView } from './views/PlanningView'
import { HabitsView } from './views/HabitsView'
import { SettingsView } from './views/SettingsView'
import { TasksView, TasksCalendarView } from './views/TasksView'
import { MobilityView } from './views/MobilityView'
import { TestiView } from './views/TestiView'
import { AdminView } from './views/AdminView'
import { useTools } from './contexts/ToolsContext'
import { isViewAllowed } from './lib/viewAccess'
import { LazyMotion, domMax, m } from 'motion/react'

// Views swap instantly — no entrance animation on the wrapper at all.
//
// Two earlier versions both read as flicker on the phone:
//  1. opacity + translateY: the transform made the wrapper the containing
//     block for position:fixed descendants, so the Tavat FAB sat at y=355
//     instead of y=660 for the length of the animation, then snapped.
//  2. opacity only: there is no exit animation, so the old view vanished at
//     once and the new one started from opacity 0 — every navigation showed a
//     frame of bare background before the content faded up.
// A tab switch in a native app is a cut, and a cut cannot flicker. `initial:
// false` keeps the m.div (and its `key`, which remounts the view) but skips
// the entrance. Motion inside a view stays where it means something: rows
// arriving (.list-stagger), sheets, pressed states.
const VIEW_MOTION = { initial: false } as const

const DEFAULT_SETTINGS: Settings = {
  startDate: toISO(new Date()),
  endDate: addDays(toISO(new Date()), 42),
  startWeight: 74.7,
  targetWeight: 72.9,
  tdee: {
    rest: 2350,
    single: 2750,
    double: 3050,
    volleyball: 2750,
  },
  weeklyPattern: {
    1: 'rest',
    2: 'single',
    3: 'rest',
    4: 'double',
    5: 'volleyball',
    6: 'single',
    0: 'rest',
  },
  proteinTarget: 170,
}

export default function App() {
  const { user, loading: authLoading, enabled: authEnabled, signOut } = useAuth()
  const { tools: grantedTools, loading: toolsLoading, viewAs, stopViewAs } = useTools()
  const viewMotion = VIEW_MOTION

  // A ?g=<listId> share link deep-links straight into the Grocery tool.
  const [view, setView] = useState<View>(() => (sharedListIdFromUrl() ? 'grocery' : 'home'))
  // Palaute kirjoitetaan launcherissa, mutta se koskee yleensä näkymää josta
  // sinne juuri palattiin. Talteen automaatiolle vihjeeksi.
  const [lastToolView, setLastToolView] = useState<View | undefined>(undefined)
  const [recoveryToken, setRecoveryToken] = useState<string | null>(() => recoveryTokenFromUrl())
  const appLock = useAppLock(user?.id)
  // Salasanalla kirjautumisen jälkeen tarjotaan lukkoa, jos sitä ei vielä ole.
  const [lockOffer, setLockOffer] = useState(false)
  useEffect(() => {
    if (user && takeLockOffer() && !getLock(user.id)) setLockOffer(true)
  }, [user])
  useEffect(() => {
    if (view !== 'home') setLastToolView(view)
  }, [view])
  // Each view starts at its top. The document is one scroller shared by every
  // view, so without this a view opened from a scrolled launcher (or the
  // launcher reopened from a scrolled tool) inherited the old offset, and when
  // the new view was shorter the browser clamped it — a visible jump. Layout
  // effect, so the reset lands before the first paint of the new view.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [view])

  // Talouden varasto odottaa varmistunutta kirjautumista: jonossa olevat
  // kirjaukset lähtevät vasta kun tiedetään kenen ne ovat.
  useEffect(() => {
    if (user && grantedTools.includes('wealth')) void startFinance(user.id)
  }, [user, grantedTools])

  // Warm the caches of the tools that live entirely in the cloud, so their
  // first open shows data instead of a spinner followed by a full repaint.
  // Idle-time and best-effort: a failed prefetch just means the view loads
  // itself as before.
  useEffect(() => {
    if (!user) return
    const run = () => {
      if (grantedTools.includes('grocery')) void prefetchGrocery(user.id)
      if (grantedTools.includes('wealth')) void prefetchWealth()
    }
    const t = window.setTimeout(run, 600)
    return () => window.clearTimeout(t)
  }, [user, grantedTools])

  // Portti. Kortin piilottaminen ruudukosta ei riitä: `view` säilyy komponentin
  // tilassa, ja jakolinkki (?g=…) osoittaa suoraan yhteen työkaluun. Ilman tätä
  // käyttäjä joka joskus näki työkalun jää siihen kiinni sen jälkeen kun oikeus
  // on otettu pois. Odotetaan että oikeudet on ladattu, jotta ensimmäinen
  // render ei heitä ulos näkymästä johon käyttäjällä on oikeus.
  useEffect(() => {
    if (toolsLoading) return
    if (!isViewAllowed(view, grantedTools)) setView('home')
  }, [view, grantedTools, toolsLoading])
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS)
  /** `updated_at` of the settings row this device last saw or wrote. */
  const settingsStamp = useRef<string | null>(null)
  const [events, setEvents] = useState<SpecialEvent[]>([])
  const [extras, setExtras] = useState<ExtraWorkout[]>([])
  const [meals, setMeals] = useState<Meal[]>([])
  const [weights, setWeights] = useState<WeightEntry[]>([])
  const [burns, setBurns] = useState<TrainingBurn[]>([])
  const [adjustments, setAdjustments] = useState<DailyAdjustment[]>([])
  const [habits, setHabits] = useState<Habit[]>([])
  const [habitEntries, setHabitEntries] = useState<HabitEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedDate, setSelectedDate] = useState(toISO(new Date()))
  const [saveError, setSaveError] = useState<'quota' | 'error' | null>(null)

  // Cloud sync state
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [showMigration, setShowMigration] = useState(false)
  const [migrating, setMigrating] = useState(false)
  const [ackedSurpluses, setAckedSurpluses] = useState<Set<string>>(() => getAcknowledgedSurpluses())

  // Auto-clear the "synced" badge so it doesn't permanently sit over the
  // navbar tabs. 'syncing' / 'error' / 'offline' stay visible until they change.
  useEffect(() => {
    if (syncStatus !== 'synced') return
    const t = setTimeout(() => setSyncStatus('idle'), 2200)
    return () => clearTimeout(t)
  }, [syncStatus])

  // ── Load from localStorage on mount ──────────────────────────
  useEffect(() => {
    const data = loadData()
    if (data) {
      if (data.settings) setSettingsState(data.settings)
      if (data.events) setEvents(data.events)
      if (data.extras) setExtras(data.extras)
      if (data.meals) setMeals(data.meals)
      if (data.weights) setWeights(data.weights)
      if (data.burns) setBurns(data.burns)
      if (data.adjustments) setAdjustments(data.adjustments)
    }
    setLoaded(true)
  }, [])

  // ── Persist to localStorage on every change ───────────────────
  useEffect(() => {
    if (!loaded) return
    const status = saveData({ settings, events, extras, meals, weights, burns, adjustments })
    setSaveError(status !== 'ok' ? status : null)
  }, [settings, events, extras, meals, weights, burns, adjustments, loaded])

  // ── Pull from Supabase on login ───────────────────────────────
  useEffect(() => {
    if (!user || !loaded) return

    const pull = async () => {
      setSyncStatus('syncing')
      const cloudData = await pullAllData(user.id)

      if (cloudData) {
        // Cloud has data → use it as source of truth
        setSettingsState(cloudData.settings)
        setEvents(cloudData.events)
        setExtras(cloudData.extras)
        setMeals(cloudData.meals)
        setWeights(cloudData.weights)
        setBurns(cloudData.burns)
        setAdjustments(cloudData.adjustments ?? [])
        setSyncStatus('synced')
        setShowMigration(false)
        // Remember which version of the settings row this is, so a later
        // foreground check can tell a newer one apart from our own.
        pullSettingsIfNewer(user.id, null).then((r) => {
          if (r) settingsStamp.current = r.updatedAt
        })
      } else {
        // Cloud is empty — check if there's local data to migrate
        const localData = loadData()
        const hasLocal =
          localData &&
          (localData.meals.length > 0 ||
            localData.weights.length > 0 ||
            localData.burns.length > 0)
        if (hasLocal) {
          setShowMigration(true)
        } else {
          // No local data either — push current settings as initial cloud record
          await pushAllData(user.id, {
            settings,
            events,
            extras,
            meals,
            weights,
            burns,
            adjustments,
          })
        }
        setSyncStatus('synced')
      }
    }

    pull()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loaded])

  // ── Settings: pick up changes made elsewhere ──────────────────
  // The MCP can write goal periods into the settings row while the app sits
  // open in the background. Without this the app would keep showing the old
  // plan and its next settings save would overwrite the new one.
  useEffect(() => {
    if (!user || !loaded) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      pullSettingsIfNewer(user.id, settingsStamp.current).then((r) => {
        if (!r) return
        settingsStamp.current = r.updatedAt
        setSettingsState(r.settings)
      })
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [user, loaded])

  // ── Habits: pull from cloud on login ──────────────────────────
  useEffect(() => {
    if (!user) {
      setHabits([])
      setHabitEntries([])
      return
    }
    let cancelled = false
    Promise.all([listHabits(user.id), listHabitEntries(user.id)]).then(([hs, es]) => {
      if (cancelled) return
      setHabits(hs)
      setHabitEntries(es)
    })
    return () => { cancelled = true }
  }, [user])

  // ── Migration: push local data to cloud ───────────────────────
  const handleMigrate = useCallback(async () => {
    if (!user) return
    setMigrating(true)
    setSyncStatus('syncing')
    const localData = loadData()
    if (localData) {
      const result = await pushAllData(user.id, localData)
      if (result === 'ok') {
        setSyncStatus('synced')
      } else {
        setSyncStatus('error')
      }
    }
    setMigrating(false)
    setShowMigration(false)
  }, [user])

  // ── Settings mutation ─────────────────────────────────────────
  const setSettings = useCallback(
    (s: Settings) => {
      setSettingsState(s)
      if (user) settingsStamp.current = syncSettings(user.id, s)
    },
    [user],
  )

  // ── Computed values ───────────────────────────────────────────
  const computed = useMemo(
    () => computeDays(settings, events, extras, meals, burns, adjustments),
    [settings, events, extras, meals, burns, adjustments],
  )

  const appData: AppData = useMemo(
    () => ({ settings, events, extras, meals, weights, burns, adjustments }),
    [settings, events, extras, meals, weights, burns, adjustments],
  )

  const usedBytes = useMemo(() => storageUsedBytes(appData), [appData])

  const handleExport = () => exportJSON(appData)
  const handleImport = async (json: string) => {
    const data = importJSON(json)
    if (!data) { alert('Tiedosto ei ole kelvollinen varmuuskopio.'); return }
    if (!window.confirm('Tämä korvaa kaiken nykyisen datan. Jatketaanko?')) return
    const next: AppData = {
      settings: data.settings ?? settings,
      events: data.events ?? [],
      extras: data.extras ?? [],
      meals: data.meals ?? [],
      weights: data.weights ?? [],
      burns: data.burns ?? [],
      adjustments: data.adjustments ?? [],
    }
    if (data.settings) setSettings(data.settings)
    setEvents(next.events)
    setExtras(next.extras)
    setMeals(next.meals)
    setWeights(next.weights)
    setBurns(next.burns)
    setAdjustments(next.adjustments)
    if (user) {
      setSyncStatus('syncing')
      const result = await pushAllData(user.id, next)
      setSyncStatus(result === 'ok' ? 'synced' : 'error')
    }
  }

  const todayISO = toISO(new Date())
  // Kirjaustila: tälle päivälle ei ole tavoitejaksoa. Silloin Tänään ja
  // Kalenteri näyttävät pelkät kirjaukset, ja Analyysi piilotetaan — sillä ei
  // ole mitään mitä verrata.
  const logOnly = !computed.days.some((d) => d.date === todayISO)
  // Kodin Fitness-ruutu näyttää saman luvun kuin Tänään-näkymän rengas:
  // budjetti + päivän kulutukset − syöty (TodayView laskee samoin).
  const fitnessRemaining = useMemo(() => {
    const day = computed.days.find((d) => d.date === todayISO)
    if (!day) return undefined
    const burned = burns.filter((b) => b.date === todayISO).reduce((s, b) => s + b.kcal, 0)
    return day.budget + burned - day.consumed
  }, [computed, burns, todayISO])
  // The surplus can only be spread inside the goal that is actually running.
  const goalEndDate = getActiveGoal(settings, todayISO).endDate

  // ── Surplus prompt: did yesterday earn extra deficit? ────────
  const surplusOffer = useMemo(() => {
    if (!loaded) return null
    const yesterday = addDays(todayISO, -1)
    if (ackedSurpluses.has(yesterday)) return null
    const day = computed.days.find((d) => d.date === yesterday)
    if (!day || day.actualDeficit === undefined || day.actualDeficit === null) return null
    const extra = day.actualDeficit - day.dailyDeficitBase
    // Only nudge when the surplus is meaningful — ~one snack worth or more.
    if (extra < 200) return null
    return { date: yesterday, surplus: Math.round(extra) }
  }, [loaded, computed, todayISO, ackedSurpluses])

  const applySurplusToDate = useCallback(
    (date: string, addKcal: number, sourceDate: string) => {
      if (!user) return
      const existing = adjustments.find((a) => a.date === date)
      const newKcal = (existing?.kcal ?? 0) + addKcal
      const tag = `bonus ${sourceDate.slice(5)}`
      const noteParts = [existing?.note, tag].filter(Boolean)
      const updated: DailyAdjustment = existing
        ? { ...existing, kcal: newKcal, note: noteParts.join(' · ') }
        : { id: Date.now() + Math.floor(Math.random() * 1000), date, kcal: newKcal, note: tag }
      setAdjustments((prev) => [...prev.filter((a) => a.date !== date), updated])
      syncAdjustment(user.id, updated)
    },
    [user, adjustments],
  )

  // Shared by the analysis screen's tasoitus suggestion and by settling a
  // single past day from the calendar: write a signed kcal spread across
  // future days as daily adjustments, each tagged with what it came from so
  // the source day can show itself as settled.
  const applyRollout = useCallback(
    (days: Array<{ date: string; kcal: number }>, sourceKey: string) => {
      const tag = compensationTag(sourceKey)
      const written: DailyAdjustment[] = []
      let acc = [...adjustments]
      days.forEach((d, i) => {
        const existing = acc.find((a) => a.date === d.date)
        const kcal = (existing?.kcal ?? 0) + d.kcal
        const note = existing?.note?.includes(tag)
          ? existing.note
          : [existing?.note, tag].filter(Boolean).join(' · ')
        const a: DailyAdjustment = existing
          ? { ...existing, kcal, note }
          : { id: Date.now() + i, date: d.date, kcal, note }
        acc = [...acc.filter((x) => x.date !== d.date), a]
        written.push(a)
      })
      setAdjustments(acc)
      if (user) written.forEach((a) => syncAdjustment(user.id, a))
    },
    [user, adjustments],
  )

  const handleSurplusSpread = useCallback(
    (days: number) => {
      if (!surplusOffer) return
      const perDay = Math.floor(surplusOffer.surplus / days)
      for (let i = 0; i < days; i++) {
        const target = addDays(todayISO, i)
        if (target > goalEndDate) break
        applySurplusToDate(target, perDay, surplusOffer.date)
      }
      acknowledgeSurplus(surplusOffer.date)
      setAckedSurpluses(getAcknowledgedSurpluses())
    },
    [surplusOffer, todayISO, goalEndDate, applySurplusToDate],
  )

  const handleSurplusSingle = useCallback(
    (date: string) => {
      if (!surplusOffer) return
      applySurplusToDate(date, surplusOffer.surplus, surplusOffer.date)
      acknowledgeSurplus(surplusOffer.date)
      setAckedSurpluses(getAcknowledgedSurpluses())
    },
    [surplusOffer, applySurplusToDate],
  )

  const handleSurplusDismiss = useCallback(() => {
    if (!surplusOffer) return
    acknowledgeSurplus(surplusOffer.date)
    setAckedSurpluses(getAcknowledgedSurpluses())
  }, [surplusOffer])

  // ── Loading screens ───────────────────────────────────────────
  if (authLoading || !loaded) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-bg">
        <div className="flex gap-[7px]">
          {[0, 1, 2].map((i) => (
            <div key={i} className="pulse-dot h-2 w-2 rounded-full bg-accent" />
          ))}
        </div>
        <div className="text-[12px]   text-fg-ghost">Ladataan</div>
      </div>
    )
  }

  // ── Shared grocery link (?g=…) → LOCKED grocery-only mode ──────────
  // Anyone opening a shared list sees ONLY that list: no top nav, no Koti, no
  // access to any other view or the owner's data. Runs before the login gate
  // and regardless of whether the opener is signed in — no account needed
  // (the Supabase anon role can read/write the shared list). GroceryView loads
  // the shared list (not the opener's own) because ?g= is present.
  if (sharedListIdFromUrl()) {
    return (
      <LazyMotion features={domMax}>
        <div className="mx-auto min-h-dvh w-full max-w-[480px] overflow-x-clip text-text pb-[calc(40px+env(safe-area-inset-bottom))]">
          <GroceryView />
        </div>
      </LazyMotion>
    )
  }

  // ── Password recovery link from an admin (?palauta=…) ─────────
  // Before the login gate: the link is how someone who can't log in gets back
  // in, and before the main UI so a signed-in admin testing the link sees it.
  if (recoveryToken) {
    return <ResetPasswordView token={recoveryToken} onDone={() => setRecoveryToken(null)} />
  }

  // ── Login screen (only when Supabase is configured and user is not signed in) ─
  if (authEnabled && !user) {
    return <LoginView />
  }

  // ── App lock (Face ID / fingerprint / PIN), device-local ─────
  if (user && appLock.locked && appLock.config) {
    return (
      <LockScreen
        config={appLock.config}
        onUnlocked={appLock.unlock}
        // Liian monta väärää PIN:iä: lukko on jo nollattu, ulos ja salasanalla sisään.
        onLockedOut={() => void signOut()}
      />
    )
  }

  // ── Main app ──────────────────────────────────────────────────
  return (
    <LazyMotion features={domMax}>
    <div className="mx-auto min-h-dvh w-full max-w-[480px] overflow-x-clip text-text pb-[calc(96px+env(safe-area-inset-bottom))]">
      {user && (
        <LockOfferSheet
          open={lockOffer}
          userId={user.id}
          label={user.email ?? 'Friday'}
          onClose={() => { setLockOffer(false); appLock.refresh() }}
        />
      )}
      {/* Storage error banner */}
      {saveError && (
        <div role="alert" className="banner-enter flex items-center justify-between gap-3 border-b border-danger/25 bg-danger/10 px-4 py-2.5 text-xs text-danger">
          <span>
            {saveError === 'quota'
              ? '⚠ Tallennustila täynnä – vie varmuuskopio Asetuksista.'
              : '⚠ Tallennus epäonnistui – tarkista selainasetusten tallennuslupa.'}
          </span>
          <button onClick={() => setSaveError(null)} className="flex min-h-0 min-w-0 items-center justify-center rounded-md p-1.5 text-base leading-none text-danger">×</button>
        </div>
      )}

      {/* Migration prompt */}
      {showMigration && (
        <MigrationPrompt
          onMigrate={handleMigrate}
          onSkip={() => setShowMigration(false)}
          migrating={migrating}
        />
      )}

      {/* Surplus prompt — fires when yesterday's deficit beat the plan */}
      {surplusOffer && !showMigration && (
        <SurplusPrompt
          surplusDate={surplusOffer.date}
          surplus={surplusOffer.surplus}
          cutEndDate={goalEndDate}
          onApplySpread={handleSurplusSpread}
          onApplySingle={handleSurplusSingle}
          onDismiss={handleSurplusDismiss}
        />
      )}

      {/* View-as-banneri. Kiinteä alareunaan, jotta paluureitti omaan
          näkymään on näkyvissä joka ruudulla ja joka rullausasennossa —
          yläreuna kuuluu sticky-navbarille. Työkalulinssi, ei datalinssi:
          kyselyt kulkevat yhä omalla sessiolla ja RLS näyttää vain omat rivit. */}
      {viewAs && (
        <div className="fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 flex items-center justify-between gap-3 border-t border-violet/40 bg-[rgba(20,14,40,0.96)] px-4 py-2.5 pb-[calc(env(safe-area-inset-bottom)+10px)]">
          <span className="min-w-0 truncate font-mono text-[12px]   text-violet">
            Katsot: {viewAs.name}
          </span>
          <button
            type="button"
            onClick={stopViewAs}
            className="shrink-0 cursor-pointer rounded-input border border-violet/50 bg-violet/[0.14] px-3 py-1.5 font-mono text-[12px]   text-violet"
          >
            Palaa omaan näkymään
          </button>
        </div>
      )}

      {/* App bar on top (launcher button + tool name + sync badge), navigation
          bar at the bottom under the thumb. Both are absent on the launcher.
          The app bar must be a direct child of this column: inside a wrapper
          of its own height, `sticky` would have nothing to stick within. */}
      {view !== 'home' && (
        <>
          <AppBar
            view={view}
            onHome={() => setView('home')}
            trailing={user && syncStatus !== 'idle' ? <SyncBadge status={syncStatus} /> : undefined}
          />
          <NavBar view={view} setView={setView} hidden={logOnly ? ['analysis'] : undefined} />
        </>
      )}

      <SnackbarHost aboveNav={view !== 'home'} />

      {view === 'home' && (
        <m.div key={view} {...viewMotion}>
          <HomeView setView={setView} lastView={lastToolView} fitnessRemaining={fitnessRemaining} />
        </m.div>
      )}

      {view === 'finance' && (
        <m.div key={view} {...viewMotion}>
          <FinanceMonthView />
        </m.div>
      )}

      {view === 'finance-funds' && (
        <m.div key={view} {...viewMotion}>
          <FinanceFundsView />
        </m.div>
      )}

      {view === 'finance-plan' && (
        <m.div key={view} {...viewMotion}>
          <FinancePlanView />
        </m.div>
      )}

      {view === 'wealth' && (
        <m.div key={view} {...viewMotion}>
          <WealthView onOpenSettings={() => setView('wealth-settings')} />
        </m.div>
      )}

      {view === 'wealth-settings' && (
        <m.div key={view} {...viewMotion}>
          <WealthSettingsView onBack={() => setView('wealth')} />
        </m.div>
      )}

      {view === 'workout' && (
        <m.div key={view} {...viewMotion}>
          <WorkoutView
            settings={settings}
            burns={burns}
            bodyWeightKg={computeWeightTrend(weights).currentTrend}
            onAddBurn={(burn, date) => {
              const b = { ...burn, id: Date.now(), date }
              setBurns((prev) => [...prev, b])
              if (user) syncBurn(user.id, b)
            }}
          />
        </m.div>
      )}

      {view === 'grocery' && (
        <m.div key={view} {...viewMotion}>
          <GroceryView />
        </m.div>
      )}

      {view === 'habits' && (
        <m.div key={view} {...viewMotion}>
          <HabitsView
            habits={habits}
            entries={habitEntries}
            onCreate={(input) => {
              if (!user) return
              const now = new Date().toISOString()
              const h: Habit = {
                id: Date.now(),
                name: input.name,
                description: input.description,
                color: input.color,
                habitType: 'build',
                goalPeriod: input.goalPeriod,
                goalValue: input.goalValue,
                goalUnit: input.goalUnit,
                taskDays: [0, 1, 2, 3, 4, 5, 6],
                isArchived: false,
                createdAt: now,
                updatedAt: now,
              }
              setHabits((prev) => [...prev, h])
              syncHabit(user.id, h)
            }}
            onUpdate={(id, patch) => {
              if (!user) return
              setHabits((prev) =>
                prev.map((h) => {
                  if (h.id !== id) return h
                  const updated = { ...h, ...patch, updatedAt: new Date().toISOString() }
                  syncHabit(user.id, updated)
                  return updated
                }),
              )
            }}
            onArchive={(id) => {
              if (!user) return
              setHabits((prev) => prev.filter((h) => h.id !== id))
              archiveHabitRemote(user.id, id)
            }}
            onReorder={(ordered) => {
              if (!user) return
              setHabits(ordered.map((h, i) => ({ ...h, position: i })))
              reorderHabits(user.id, ordered.map((h) => h.id))
            }}
            onIncrement={(habit, delta, date) => {
              if (!user) return
              const existing = habitEntries.find((e) => e.habitId === habit.id && e.date === date)
              const nextValue = Math.max(0, (existing?.value ?? 0) + delta)
              const entry: HabitEntry = existing
                ? { ...existing, value: nextValue }
                : { id: Date.now(), habitId: habit.id, date, value: nextValue }
              setHabitEntries((prev) => {
                const without = prev.filter((e) => !(e.habitId === habit.id && e.date === date))
                return [...without, entry]
              })
              syncHabitEntry(user.id, entry)
            }}
            onSetBinary={(habit, done, date) => {
              if (!user) return
              const existing = habitEntries.find((e) => e.habitId === habit.id && e.date === date)
              const value = done ? 1 : 0
              const entry: HabitEntry = existing
                ? { ...existing, value }
                : { id: Date.now(), habitId: habit.id, date, value }
              setHabitEntries((prev) => {
                const without = prev.filter((e) => !(e.habitId === habit.id && e.date === date))
                return [...without, entry]
              })
              syncHabitEntry(user.id, entry)
            }}
          />
        </m.div>
      )}

      {view === 'today' && (
        <m.div key={view} {...viewMotion}>
          <TodayView
            day={computed.days.find((d) => d.date === todayISO)}
            meals={meals.filter((m) => m.date === todayISO)}
            burns={burns.filter((b) => b.date === todayISO)}
            proteinTarget={settings.proteinTarget}
            computed={computed}
            onAddMeal={(meal) => {
              // meal voi kantaa description/items kun se tulee kuvauslisästä;
              // spread vie ne sellaisenaan sekä tilaan että synkkaan.
              const m = { ...meal, id: Date.now(), date: todayISO }
              setMeals((prev) => [...prev, m])
              if (user) syncMeal(user.id, m)
            }}
            onDeleteMeal={(id) => {
              setMeals((prev) => prev.filter((m) => m.id !== id))
              if (user) syncDeleteMeal(user.id, id)
            }}
            onAddBurn={(burn) => {
              const b = { ...burn, id: Date.now(), date: todayISO }
              setBurns((prev) => [...prev, b])
              if (user) syncBurn(user.id, b)
            }}
            onDeleteBurn={(id) => {
              setBurns((prev) => prev.filter((b) => b.id !== id))
              if (user) syncDeleteBurn(user.id, id)
            }}
            onSetAdjustment={(date, kcal, note) => {
              const existing = adjustments.find((a) => a.date === date)
              const a: DailyAdjustment = existing
                ? { ...existing, kcal, note }
                : { id: Date.now(), date, kcal, note }
              setAdjustments((prev) => {
                const without = prev.filter((p) => p.date !== date)
                return [...without, a]
              })
              if (user) syncAdjustment(user.id, a)
            }}
          />
        </m.div>
      )}

      {view === 'calendar' && logOnly && (
        <m.div key={view} {...viewMotion}>
          <LogCalendarView
            meals={meals}
            onDeleteMeal={(id) => {
              setMeals((prev) => prev.filter((m) => m.id !== id))
              if (user) syncDeleteMeal(user.id, id)
            }}
          />
        </m.div>
      )}

      {view === 'calendar' && !logOnly && (
        <m.div key={view} {...viewMotion}>
          <CalendarView
            computed={computed}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            selectedDay={computed.days.find((d) => d.date === selectedDate)}
            events={events}
            extras={extras}
            onAddEvent={(ev) => {
              const e = { ...ev, id: Date.now() }
              setEvents((prev) => [...prev, e])
              if (user) syncEvent(user.id, e)
            }}
            onDeleteEvent={(id) => {
              setEvents((prev) => prev.filter((e) => e.id !== id))
              if (user) syncDeleteEvent(user.id, id)
            }}
            onAddExtra={(ex) => {
              const x = { ...ex, id: Date.now() }
              setExtras((prev) => [...prev, x])
              if (user) syncExtra(user.id, x)
            }}
            onDeleteExtra={(id) => {
              setExtras((prev) => prev.filter((e) => e.id !== id))
              if (user) syncDeleteExtra(user.id, id)
            }}
            onSetAdjustment={(date, kcal, note) => {
              const existing = adjustments.find((a) => a.date === date)
              const a: DailyAdjustment = existing
                ? { ...existing, kcal, note }
                : { id: Date.now(), date, kcal, note }
              setAdjustments((prev) => {
                const without = prev.filter((p) => p.date !== date)
                return [...without, a]
              })
              if (user) syncAdjustment(user.id, a)
            }}
            onDeleteAdjustment={(id) => {
              setAdjustments((prev) => prev.filter((a) => a.id !== id))
              if (user) syncDeleteAdjustment(user.id, id)
            }}
            adjustments={adjustments}
            goalEndDate={goalEndDate}
            onApplyRollout={applyRollout}
            meals={meals}
            burns={burns}
            onAddMealOnDate={(meal, date) => {
              const m = { ...meal, id: Date.now(), date }
              setMeals((prev) => [...prev, m])
              if (user) syncMeal(user.id, m)
            }}
            onDeleteMeal={(id) => {
              setMeals((prev) => prev.filter((m) => m.id !== id))
              if (user) syncDeleteMeal(user.id, id)
            }}
            onAddBurnOnDate={(burn, date) => {
              const b = { ...burn, id: Date.now(), date }
              setBurns((prev) => [...prev, b])
              if (user) syncBurn(user.id, b)
            }}
            onDeleteBurn={(id) => {
              setBurns((prev) => prev.filter((b) => b.id !== id))
              if (user) syncDeleteBurn(user.id, id)
            }}
          />
        </m.div>
      )}

      {view === 'weight' && (
        <m.div key={view} {...viewMotion}>
          <WeightView
            weights={weights}
            onAddWeight={(w) => {
              const entry = { ...w, id: Date.now() }
              setWeights((prev) =>
                [...prev.filter((x) => x.date !== w.date), entry].sort((a, b) =>
                  a.date.localeCompare(b.date),
                ),
              )
              if (user) syncWeight(user.id, entry)
            }}
            onDeleteWeight={(id) => {
              setWeights((prev) => prev.filter((w) => w.id !== id))
              if (user) syncDeleteWeight(user.id, id)
            }}
            onToggleExclude={(id) => {
              setWeights((prev) =>
                prev.map((w) => {
                  if (w.id !== id) return w
                  const updated = { ...w, excludeFromTrend: !w.excludeFromTrend }
                  if (user) syncWeight(user.id, updated)
                  return updated
                }),
              )
            }}
          />
        </m.div>
      )}

      {view === 'planning' && (
        <m.div key={view} {...viewMotion}>
          <PlanningView settings={settings} setSettings={setSettings} weights={weights} />
        </m.div>
      )}

      {view === 'analysis' && (
        <m.div key={view} {...viewMotion}>
          <AnalysisView
            computed={computed}
            settings={settings}
            setSettings={setSettings}
            weights={weights}
            meals={meals}
            adjustments={adjustments}
            onApplyRollout={applyRollout}
            onDeleteAdjustment={(id) => {
              setAdjustments((prev) => prev.filter((a) => a.id !== id))
              if (user) syncDeleteAdjustment(user.id, id)
            }}
          />
        </m.div>
      )}

      {view === 'settings' && (
        <m.div key={view} {...viewMotion}>
          <SettingsView
            settings={settings}
            usedBytes={usedBytes}
            onExport={handleExport}
            onImport={handleImport}
            user={user}
          />
        </m.div>
      )}

      {view === 'tasks' && (
        <m.div key={view} {...viewMotion}>
          <TasksView />
        </m.div>
      )}

      {view === 'tasks-calendar' && (
        <m.div key={view} {...viewMotion}>
          <TasksCalendarView />
        </m.div>
      )}

      {view === 'mobility' && (
        <m.div key={view} {...viewMotion}>
          <MobilityView />
        </m.div>
      )}

      {view === 'testi' && (
        <m.div key={view} {...viewMotion}>
          <TestiView />
        </m.div>
      )}

      {view === 'admin' && (
        <m.div key={view} {...viewMotion}>
          <AdminView />
        </m.div>
      )}
    </div>
    </LazyMotion>
  )
}
