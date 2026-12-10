import { useState } from 'react'
import { Flame, X } from 'lucide-react'
import type { ComputedDay, ComputedResult, Meal, TrainingBurn } from '../types'
import { formatDayOfWeek, toISO } from '../lib/dates'
import { parsePositiveInt } from '../lib/format'
import { MealRow } from '../components/MealRow'
import { MealSheet, MealFab } from '../components/MealSheet'
import { useTools } from '../contexts/ToolsContext'
import { ProgressBar } from '../components/ProgressBar'
import { Card, Button, Field, RingGauge, snack } from '../components/ui'
import { useCountUp } from '../lib/useCountUp'
import { haptic } from '../lib/haptics'
import { AnimatePresence, m as M } from 'motion/react'
import { SPRING, T_FAST } from '../lib/motion'

const DAY_TYPE_LABEL: Record<string, string> = {
  rest:       'Lepopäivä',
  single:     '1 treeni',
  double:     '2 treeniä',
  volleyball: 'Volleyball',
}

const cardLabel = 'mb-2.5 text-[14px] font-medium leading-5 text-fg-muted'
const sectionLabel = 'mb-2 px-1 text-[16px] font-medium leading-6 text-text'

interface Props {
  day: ComputedDay | undefined
  meals: Meal[]
  burns: TrainingBurn[]
  proteinTarget: number
  computed: ComputedResult
  onAddMeal: (meal: { kcal: number; protein: number; description?: string; items?: string[] }) => void
  onDeleteMeal: (id: number) => void
  onAddBurn: (burn: { kcal: number; note: string }) => void
  onDeleteBurn: (id: number) => void
  onSetAdjustment: (date: string, kcal: number, note: string) => void
}


/** Delete at once, offer undo. Undo re-adds the meal with its own fields; it
 *  gets a fresh id, which is how any re-added meal is stored. */
function deleteWithUndo(
  meals: Meal[],
  onDeleteMeal: (id: number) => void,
  onAddMeal: Props['onAddMeal'],
) {
  return (id: number) => {
    const m = meals.find((x) => x.id === id)
    onDeleteMeal(id)
    haptic()
    if (!m) return
    snack({
      text: `Ateria poistettu (${m.kcal.toLocaleString('fi-FI')} kcal)`,
      onAction: () => onAddMeal({ kcal: m.kcal, protein: m.protein, description: m.description, items: m.items }),
    })
  }
}

/** Aterialista jossa poisto ja Kumoa näkyvät liikkeenä: poistettu rivi
 *  häipyy ja alla olevat liukuvat ylös (popLayout + layout="position"),
 *  palautettu rivi häivytetään takaisin ja muut väistävät. Ilman tätä
 *  Kumoa-napin jälkeen rivi vain ilmestyi, eikä ollut selvää mikä palasi. */
function MealRows({ meals, onDelete }: { meals: Meal[]; onDelete: (id: number) => void }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {meals.map((meal) => (
        <M.div
          key={meal.id}
          layout="position"
          transition={SPRING}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: T_FAST }}
        >
          <MealRow meal={meal} onDelete={onDelete} />
        </M.div>
      ))}
    </AnimatePresence>
  )
}

export function TodayView({
  day,
  meals,
  burns,
  proteinTarget,
  computed,
  onAddMeal,
  onDeleteMeal,
  onAddBurn,
  onDeleteBurn,
  onSetAdjustment,
}: Props) {
  const { can } = useTools()
  const [mealOpen, setMealOpen] = useState(false)
  const [showBurnForm, setShowBurnForm] = useState(false)
  const [burnForm, setBurnForm] = useState({ kcal: '', note: '' })
  const [savedFlash, setSavedFlash] = useState(false)

  // Ei tavoitejaksoa tälle päivälle → pelkkä kirjaus ilman budjettia ja vajetta.
  // Käyttäjä joka vain seuraa syömistään (eikä laihduta jaksoon) ei saa jäädä
  // ruutuun jossa mitään ei voi tehdä.
  if (!day) {
    return <LogOnlyToday meals={meals} onAddMeal={onAddMeal} onDeleteMeal={onDeleteMeal} />
  }

  const totalBurnKcal = burns.reduce((s, b) => s + b.kcal, 0)
  // Burns add to the day's budget (more food earned by training) instead of
  // subtracting from food eaten — same math, more intuitive presentation.
  const effectiveBudget = day.budget + totalBurnKcal
  const remaining = effectiveBudget - day.consumed
  const shownRemaining = useCountUp(remaining)
  const shownProtein = useCountUp(day.protein)
  const proteinRemaining = Math.max(0, proteinTarget - day.protein)
  const pctConsumed = effectiveBudget > 0 ? day.consumed / effectiveBudget : 0

  const deleteMeal = deleteWithUndo(meals, onDeleteMeal, onAddMeal)
  const flashSaved = () => {
    setSavedFlash(true)
    // Kirjaus on se hetki jonka takia koko ruutu on olemassa, joten se
    // kuitataan myös sormille eikä vain silmille.
    haptic('success')
    setTimeout(() => setSavedFlash(false), 1000)
  }

  const handleAddBurn = () => {
    const kcal = parsePositiveInt(burnForm.kcal)
    if (!kcal || kcal <= 0) return
    onAddBurn({ kcal, note: burnForm.note })
    setBurnForm({ kcal: '', note: '' })
    setShowBurnForm(false)
    flashSaved()
  }

  const dayName = formatDayOfWeek(day.date)
  const dayNameCap = dayName.charAt(0).toUpperCase() + dayName.slice(1)

  const isOver = remaining < 0

  // The pace marker: where a straight line to the goal puts you today, and how
  // far the actual deficit is from it. Positive means ahead.
  const expectedPct = computed.totalDeficitTarget > 0
    ? computed.expectedDeficit / computed.totalDeficitTarget
    : 0
  const paceDelta = computed.cumulativeDeficit - computed.expectedDeficit

  const deficitPct = computed.totalDeficitTarget > 0
    ? computed.cumulativeDeficit / computed.totalDeficitTarget
    : 0

  return (
    <div className="px-4 pb-2 pt-4">

      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="mb-4 flex items-start justify-between">
        <div>
          <div className="text-[28px] font-medium leading-9 text-text">{dayNameCap}</div>
          <div className="mt-0.5 text-[14px] leading-5 text-fg-muted">{DAY_TYPE_LABEL[day.dayType]}</div>
        </div>
        {savedFlash && (
          <div className="save-flash mt-0.5 text-[20px] leading-none text-accent">✓</div>
        )}
      </div>

      {/* ── Budget card ─────────────────────────────────────────────── */}
      {/* The screen's one expressive moment (design phase 5): the budget sits
          in a gradient container with the M3 asymmetric corner, everything
          below it stays on calm surfaces. */}
      <section
        aria-label="Budjetti tänään"
        className="flex flex-col items-center rounded-[40px_40px_40px_12px] border border-cyan/35 p-6 text-white"
        style={{ background: 'linear-gradient(135deg, rgba(34,211,238,0.30), rgba(167,139,250,0.26))' }}
      >

        {/* Rengas näyttää jäljellä olevan budjetin: täynnä aamulla, tyhjenee
            syödessä. Ylitys täyttää sen punaisena, jotta tila erottuu myös
            vilkaisulla eikä vain luvusta. */}
        <RingGauge
          fraction={isOver ? 1 : 1 - pctConsumed}
          gradientId="budgetRing"
          from={isOver ? '#f87171' : '#22d3ee'}
          to={isOver ? '#fb923c' : '#a78bfa'}
          glow={isOver ? 'rgba(248,113,113,0.5)' : 'rgba(34,211,238,0.45)'}
          track="rgba(255,255,255,0.12)"
          size={248}
        >
          {/* Juokseva luku. `tabular-nums` on tässä ehto eikä tyyli: ilman sitä
              numeroiden leveys vaihtelisi joka framella ja koko luku tärisisi
              renkaan sisällä. */}
          <span
            className={`text-[56px] leading-none ${isOver ? 'font-light text-danger' : 'num-display'}`}
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {isOver ? '−' : ''}{Math.abs(Math.round(shownRemaining)).toLocaleString('fi-FI').replace(/\s/g, ' ')}
          </span>
          <span className="mt-2 text-[16px] leading-6 text-[#CDE7EC]">{isOver ? 'kcal yli' : 'kcal jäljellä'}</span>
        </RingGauge>

        {/* Side stats */}
        <div className="mt-5 flex w-full items-start justify-around gap-2">
          <div className="min-w-0 text-center">
            <div className="text-[19px] font-bold tabular-nums tracking-[-0.02em] text-text">{day.consumed.toLocaleString('fi-FI')}</div>
            <div className="mt-0.5 text-[12px] text-[#CDE7EC]">syöty</div>
          </div>
          <div className="min-w-0 text-center">
            <div className="text-[19px] font-bold tabular-nums tracking-[-0.02em] text-text">{effectiveBudget.toLocaleString('fi-FI')}</div>
            <div className="mt-0.5 text-[12px] text-[#CDE7EC]">budjetti</div>
          </div>
          <div className="min-w-0 text-center">
            <div className="text-[19px] font-bold tabular-nums tracking-[-0.02em] text-text">{day.baseTdee.toLocaleString('fi-FI')}</div>
            <div className="mt-0.5 text-[12px] text-[#CDE7EC]">TDEE</div>
          </div>
        </div>

        {/* Protein: the design keeps it inside the hero as one gradient bar, so
            the screen's two daily targets read as one glance. */}
        <div className="mt-5 flex w-full flex-col gap-2">
          <div className="flex justify-between text-[14px] leading-5 text-[#CDE7EC]">
            <span>Proteiini</span>
            <span className="tabular-nums">
              {Math.round(shownProtein)} / {proteinTarget} g
              {proteinRemaining <= 0 && ' · täynnä'}
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-md bg-white/[0.14]">
            <div
              className="h-3 rounded-md"
              style={{
                width: `${Math.min(100, proteinTarget > 0 ? (day.protein / proteinTarget) * 100 : 0)}%`,
                background: 'linear-gradient(90deg, #22d3ee, #a78bfa)',
                boxShadow: '0 0 12px rgba(34,211,238,0.5)',
                transition: 'width 600ms cubic-bezier(.34,1.3,.64,1)',
              }}
            />
          </div>
        </div>

        {/* Training burn breakdown */}
        {totalBurnKcal > 0 && (
          <div className="mt-4 w-full border-t border-white/[0.1] pt-3">
            {[
              { label: 'Perusbudjetti', val: `${day.budget.toLocaleString('fi-FI')} kcal`,      cls: 'text-fg-faint' },
              { label: 'Treenikulutus', val: `+${totalBurnKcal.toLocaleString('fi-FI')} kcal`,   cls: 'text-protein' },
              { label: 'Budjetti',      val: `${effectiveBudget.toLocaleString('fi-FI')} kcal`,  cls: 'text-text' },
            ].map(({ label, val, cls }) => (
              <div
                key={label}
                className={`mt-1 flex justify-between text-[12px] tabular-nums ${cls} ${label === 'Budjetti' ? 'font-semibold' : 'font-normal'}`}
              >
                <span>{label}</span>
                <span>{val}</span>
              </div>
            ))}
          </div>
        )}

        {day.note && (
          <div className="mt-3 inline-flex items-center gap-1.5 self-start rounded-lg border border-accent/15 bg-accent/[0.08] px-2.5 py-[5px] text-[12px] text-accent">
            {day.note}
          </div>
        )}
      </section>

      {/* ── Spread-the-excess suggestion ────────────────────────────── */}
      {isOver && Math.abs(remaining) >= 50 && (() => {
        const excess = Math.abs(remaining)
        const todayIdx = computed.days.findIndex((d) => d.date === day.date)
        // Only count future days within the cut window
        const futureDays = todayIdx >= 0 ? computed.days.slice(todayIdx + 1) : []
        if (futureDays.length === 0) return null
        // 1 = put the whole excess on tomorrow and be done with it.
        const options = [1, 3, 5, 7].filter((n) => n <= futureDays.length)
        // Fewer future days left than any preset: offer the days that remain.
        if (!options.includes(futureDays.length) && futureDays.length < 3) options.push(futureDays.length)

        const dayPhrase = (n: number) =>
          n === 1 ? 'seuraavalle päivälle' : `seuraaville ${n} päivälle`

        const apply = (n: number) => {
          const perDay = Math.ceil(excess / n)
          const before = futureDays.slice(0, n).map((t) => ({
            date: t.date, kcal: t.adjustment?.kcal ?? 0, note: t.adjustment?.note ?? '',
          }))
          const noteTag = `tasoitus ${day.date.slice(5)}`
          for (let i = 0; i < n; i++) {
            const target = futureDays[i]
            const existingKcal = target.adjustment?.kcal ?? 0
            const newKcal = existingKcal - perDay
            const noteParts = [target.adjustment?.note, noteTag].filter(Boolean)
            onSetAdjustment(target.date, newKcal, noteParts.join(' · '))
          }
          flashSaved()
          snack({
            text: `${perDay} kcal lisävajetta ${dayPhrase(n)}`,
            onAction: () => before.forEach((b) => onSetAdjustment(b.date, b.kcal, b.note)),
          })
        }

        return (
          <div className="mt-2.5 rounded-card border border-danger/[0.22] bg-danger/[0.05] p-4">
            <div className={`${cardLabel} text-danger`}>Tasoitus</div>
            <p className="m-0 mb-3 text-[14px] leading-normal text-fg-dim">
              Ylitit budjetin <strong className="text-white">{excess.toLocaleString('fi-FI')} kcal</strong>.
              Jaa se tulevien päivien lisävajeeksi pysyäksesi linjalla.
            </p>
            {/* Four options in one row leaves ~76px a cell at 390pt, which is
                narrower than "−31 kcal/pv" renders — so past three, wrap to a
                2×2 grid instead of squeezing. */}
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${options.length === 4 ? 2 : options.length}, minmax(0, 1fr))` }}
            >
              {options.map((n) => {
                const perDay = Math.ceil(excess / n)
                return (
                  <button
                    key={n}
                    onClick={() => apply(n)}
                    aria-label={`Lisää ${perDay} kcal vajetta ${dayPhrase(n)}`}
                    className="min-w-0 rounded-lg border border-white/[0.08] bg-black/30 px-1.5 py-2.5 text-center"
                  >
                    <div className="text-[14px] font-bold tabular-nums text-white">
                      −{perDay}
                      <span className="font-normal text-fg-faint"> kcal/pv</span>
                    </div>
                    <div className="mt-0.5 text-[12px] text-fg-faint">
                      {n === 1 ? 'huomenna' : `${n} päivälle`}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── Meals list ──────────────────────────────────────────────── */}
      <div className="mt-[18px]">
        <div className={sectionLabel}>Ateriat ({meals.length})</div>
        {meals.length === 0 ? (
          <div className="py-2.5 text-[14px] text-fg-muted">
            Ei vielä aterioita.
          </div>
        ) : (
          <div className="list-stagger relative flex flex-col gap-0.5 overflow-hidden rounded-[20px]">
            <MealRows meals={meals} onDelete={deleteMeal} />
          </div>
        )}
      </div>

      {/* ── Training burns list ──────────────────────────────────────── */}
      {burns.length > 0 && (
        <div className="mt-3.5">
          <div className={sectionLabel}>Treenikulutus ({burns.length})</div>
          <div className="list-stagger">
            {burns.map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-2 border-b border-white/[0.05] py-[11px]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="h-7 w-[3px] flex-shrink-0 rounded-sm bg-protein/40" />
                  <div className="min-w-0">
                    <div className="text-[15px] font-[650] tabular-nums tracking-[-0.01em] text-protein">
                      −{b.kcal.toLocaleString('fi-FI')}
                      <span className="ml-1 text-[12px] font-normal text-[#4a6a94]">kcal</span>
                    </div>
                    {b.note && (
                      <div className="mt-px truncate text-[12px] text-fg-ghost">{b.note}</div>
                    )}
                  </div>
                </div>
                <button
                  className="icon-btn flex min-h-0 min-w-0 items-center justify-center rounded-md p-1.5 text-fg-ghost"
                  onClick={() => onDeleteBurn(b.id)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Meal entry: FAB → sheet ──────────────────────────────────
          Kuva-arvio näkyy vain kun oikeus on myönnetty. Palvelinfunktio
          tarkistaa saman oikeuden uudelleen, joten tämä on käytettävyyttä
          eikä pääsynhallintaa. */}
      <MealFab onClick={() => { setShowBurnForm(false); setMealOpen(true) }} />
      <MealSheet
        open={mealOpen}
        onClose={() => setMealOpen(false)}
        onAdd={(m) => { onAddMeal(m); flashSaved() }}
        remaining={remaining}
        canPhoto={can('fitness:photo')}
      />

      {/* ── Add training burn form ───────────────────────────────────── */}
      {showBurnForm ? (
        <Card className="card-enter mt-2 border-protein/15">
          <div className="grid grid-cols-2 gap-2.5">
            <Field
              label="Kulutettu (kcal)"
              type="text"
              inputMode="numeric"
              value={burnForm.kcal}
              onChange={(e) => {
                const v = e.target.value
                if (/^\d*$/.test(v)) setBurnForm({ ...burnForm, kcal: v })
              }}
              autoFocus
              placeholder="350"
            />
            <Field
              label="Huomio (vapaaehtoinen)"
              type="text"
              value={burnForm.note}
              onChange={(e) => setBurnForm({ ...burnForm, note: e.target.value })}
              placeholder="juoksu, sali…"
            />
          </div>
          <div className="mt-2 flex gap-2">
            <button
              onClick={handleAddBurn}
              className="inline-flex flex-1 cursor-pointer items-center justify-center rounded-[10px] border border-protein/30 bg-protein/15 px-4 py-3 text-[14px] font-bold text-protein"
            >
              Lisää
            </button>
            <Button variant="ghost" onClick={() => setShowBurnForm(false)}>Peru</Button>
          </div>
        </Card>
      ) : (
        <button
          onClick={() => { setShowBurnForm(true); setMealOpen(false) }}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-protein/20 bg-transparent px-4 py-[13px] text-[14px] text-[#5a8ac4]"
        >
          <Flame size={13} />Lisää treenikulutus
        </button>
      )}

      {/* ── Cumulative deficit ───────────────────────────────────────── */}
      <Card variant="glass" className="mt-[22px]">
        <div className={cardLabel}>Kumulatiivinen vaje</div>
        <div className="flex items-end justify-between">
          <div>
            <div className="font-display text-[26px] font-semibold tabular-nums tracking-[-0.025em] text-text">
              <span className="text-aurora">{Math.round(computed.cumulativeDeficit).toLocaleString('fi-FI')}</span>
              <span className="ml-1 text-[14px] font-normal text-muted">kcal</span>
            </div>
            <div className="mt-0.5 text-[12px] text-fg-ghost">
              / {Math.round(computed.totalDeficitTarget).toLocaleString('fi-FI')} kcal tavoite
            </div>
          </div>
          <div className="text-right">
            <div className="text-[22px] font-semibold tabular-nums tracking-[-0.025em] text-accent">
              {(deficitPct * 100).toFixed(1)}
              <span className="text-xs font-normal text-fg-faint">%</span>
            </div>
            {/* Where the straight line to the goal says you should be by now.
                A percentage on its own answers "how far in", not "am I on
                track" — those only differ once you know the pace. */}
            <div className="mt-0.5 text-[12px] tabular-nums text-fg-ghost">
              tahti {(expectedPct * 100).toFixed(1)} %
            </div>
          </div>
        </div>
        <ProgressBar
          value={deficitPct}
          ghost={expectedPct}
          ghostLabel={`Lineaarinen tahti: ${Math.round(computed.expectedDeficit).toLocaleString('fi-FI')} kcal`}
          color="#22d3ee"
          height={4}
        />
        {computed.elapsedDays > 0 && (
          <div className="mt-2 flex items-baseline justify-between gap-2 text-[12px]">
            <span className="text-fg-ghost">
              Tasaisella vajeella nyt {Math.round(computed.expectedDeficit).toLocaleString('fi-FI')} kcal
              <span className="text-fg-faint"> · {computed.elapsedDays}/{computed.totalDays} pv</span>
            </span>
            <span className={paceDelta >= 0 ? 'font-semibold text-[#7fd694]' : 'font-semibold text-accent'}>
              {paceDelta >= 0 ? '+' : '−'}{Math.abs(Math.round(paceDelta)).toLocaleString('fi-FI')} kcal
            </span>
          </div>
        )}
      </Card>
    </div>
  )
}

// Kirjaustila: päivä ilman tavoitejaksoa. Kuva tai käsin, päivän summa ja
// ateriat — ei budjettia, vajetta eikä tahtia, koska niitä ei ole olemassa.
function LogOnlyToday({
  meals, onAddMeal, onDeleteMeal,
}: Pick<Props, 'meals' | 'onAddMeal' | 'onDeleteMeal'>) {
  const deleteMeal = deleteWithUndo(meals, onDeleteMeal, onAddMeal)
  const { can } = useTools()
  const [savedFlash, setSavedFlash] = useState(false)
  const [mealOpen, setMealOpen] = useState(false)
  const kcal = meals.reduce((s, m) => s + Number(m.kcal), 0)
  const protein = meals.reduce((s, m) => s + Number(m.protein), 0)
  const shownKcal = useCountUp(kcal)
  const shownProtein = useCountUp(protein)
  const dayName = formatDayOfWeek(toISO(new Date()))

  const add: Props['onAddMeal'] = (m) => {
    onAddMeal(m)
    setSavedFlash(true)
    haptic('success')
    setTimeout(() => setSavedFlash(false), 1000)
  }

  return (
    <div className="px-4 pb-2 pt-4">
      <div className="mb-4 flex items-start justify-between">
        <div className="font-display text-[24px] font-bold tracking-[-0.03em] text-text">
          {dayName.charAt(0).toUpperCase() + dayName.slice(1)}
        </div>
        {savedFlash && <div className="save-flash mt-0.5 text-[20px] leading-none text-accent">✓</div>}
      </div>

      <Card variant="glass">
        <div className={cardLabel}>Syöty tänään</div>
        <div className="flex items-baseline gap-4">
          <div className="font-display text-[34px] font-semibold tabular-nums tracking-[-0.025em] text-text">
            {Math.round(shownKcal).toLocaleString('fi-FI')}
            <span className="ml-1 text-[14px] font-normal text-muted">kcal</span>
          </div>
          <div className="text-[14px] tabular-nums text-muted">
            {Math.round(shownProtein)} g proteiinia
          </div>
        </div>
      </Card>

      <div className="mt-[18px]">
        <div className={sectionLabel}>Ateriat ({meals.length})</div>
        {meals.length === 0 ? (
          <div className="py-2.5 text-[14px] text-fg-muted">Ei vielä aterioita.</div>
        ) : (
          <div className="list-stagger relative flex flex-col gap-0.5 overflow-hidden rounded-[20px]">
            <MealRows meals={meals} onDelete={deleteMeal} />
          </div>
        )}
      </div>

      <MealFab onClick={() => setMealOpen(true)} />
      <MealSheet
        open={mealOpen}
        onClose={() => setMealOpen(false)}
        onAdd={add}
        remaining={null}
        canPhoto={can('fitness:photo')}
      />
    </div>
  )
}
