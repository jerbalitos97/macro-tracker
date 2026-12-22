import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { m, useDragControls } from 'motion/react'
import { haptic } from '../../lib/haptics'
import { SPRING } from '../../lib/motion'

// Shared long-press-to-drag reordering, extracted from the workout logger so
// the template grid, the warm-up editor and the template editor all behave the
// same way. Two entry points into a drag:
//
//   • longPress — hold anywhere on the item (iOS home-screen feel). Right for
//     tiles whose whole surface is a single tap target.
//   • a grip handle — press and go, no wait. Right for rows containing text
//     inputs, where a hold on the row itself must still put the caret in a
//     field.
//
// Both always ship with keyboard move (WCAG 2.5.7 wants a non-dragging path):
// focus the item and press Alt+Arrow.

/** Hold this long anywhere on an item to pick it up. */
export const LONG_PRESS_MS = 350
/** Move further than this before the hold completes and it's a scroll, not a lift. */
const MOVE_TOLERANCE_PX = 10
/** Clicks arriving this soon after a drag are the drag's own click — ignore them. */
const CLICK_SUPPRESS_MS = 300

export interface DragReorder {
  /** Put this on the element wrapping the draggable items. */
  containerRef: React.RefObject<HTMLDivElement>
  measure: () => void
  /** Called on every drag move: updates the live preview order. */
  hover: (fromId: string, point: { x: number; y: number }) => void
  drop: (fromId: string, point: { x: number; y: number }) => void
  /** Render the list through this. While a drag is in progress it returns the
   *  order the list *would* have if dropped now, so the other items make way
   *  (they are `layout` elements and slide to their new slots); otherwise it
   *  returns `items` untouched. */
  arrange: <T extends { id: Id }>(items: T[]) => T[]
}

interface Preview {
  from: string
  to: string
  /** Ids in DOM order when the drag began. The preview only applies while the
   *  list still has this order — once the parent commits the move (or the list
   *  changes for any other reason) its own order wins. */
  base: string
}

/** How long a dropped preview may stand in for a parent that has not yet
 *  committed the move (async persist). After this the real order shows. */
const PREVIEW_GRACE_MS = 800

/** Wires up hit-testing for a list or grid. `onReorder` receives the dragged
 *  item's id and the id of whichever item it was dropped on top of.
 *
 *  Muut itemit väistävät jo vedon aikana: `hover` laskee mihin kohtaan
 *  sormi osuu ja `arrange` piirtää listan siinä järjestyksessä. Osumat
 *  lasketaan vedon alussa mitatuista paikoista (slotit), ei elävistä: muuten
 *  väistävä itemi siirtyisi sormen alta ja järjestys alkaisi heilua. Motion
 *  pitää raahattavan sormen alla vaikka sen paikka listassa vaihtuu (drag +
 *  layout kompensoi), ja pudotuksessa se liukuu uuteen slottiinsa. Tila
 *  päivittyy vain kun kohde vaihtuu, ei joka liikkeellä. */
export function useDragReorder(onReorder: (fromId: string, toId: string) => void): DragReorder {
  const containerRef = useRef<HTMLDivElement>(null)
  const rects = useRef<Array<{ id: string; rect: DOMRect }>>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const previewRef = useRef<Preview | null>(null)
  const graceTimer = useRef<number | null>(null)

  const setP = useCallback((p: Preview | null) => {
    previewRef.current = p
    setPreview(p)
  }, [])

  useEffect(() => () => { if (graceTimer.current !== null) window.clearTimeout(graceTimer.current) }, [])

  const measure = useCallback(() => {
    const root = containerRef.current
    if (!root) return
    if (graceTimer.current !== null) { window.clearTimeout(graceTimer.current); graceTimer.current = null }
    rects.current = Array.from(root.querySelectorAll<HTMLElement>('[data-dragid]')).map((el) => ({
      id: el.dataset.dragid as string,
      rect: el.getBoundingClientRect(),
    }))
    setP(null)
  }, [setP])

  const hitAt = useCallback((fromId: string, point: { x: number; y: number }) => {
    // info.point is page-space; the rects were captured in viewport-space.
    const x = point.x - window.scrollX
    const y = point.y - window.scrollY
    return rects.current.find(
      ({ rect }) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
    )?.id ?? (rects.current.length ? undefined : fromId)
  }, [])

  const hover = useCallback(
    (fromId: string, point: { x: number; y: number }) => {
      const to = hitAt(fromId, point)
      // Rakoon osuva sormi pitää edellisen kohteen — muuten järjestys
      // välkkyisi joka kerta kun sormi ylittää välin.
      if (to === undefined) return
      const cur = previewRef.current
      if (cur && cur.from === fromId && cur.to === to) return
      setP({ from: fromId, to, base: rects.current.map((r) => r.id).join('\u0000') })
    },
    [hitAt, setP],
  )

  const drop = useCallback(
    (fromId: string, point: { x: number; y: number }) => {
      // Pudotetaan sinne minne esikatselu näyttää, myös jos sormi on raossa.
      const to = hitAt(fromId, point) ?? previewRef.current?.to
      if (to && to !== fromId) {
        onReorder(fromId, to)
        // Esikatselu jää voimaan kunnes vanhempi on vienyt muutoksen omaan
        // tilaansa (arrange huomaa sen järjestyksestä). Jos se ei koskaan tule,
        // oikea järjestys palaa hetken päästä.
        graceTimer.current = window.setTimeout(() => { graceTimer.current = null; setP(null) }, PREVIEW_GRACE_MS)
      } else {
        setP(null)
      }
    },
    [hitAt, onReorder, setP],
  )

  const arrange = useCallback(
    <T extends { id: Id }>(items: T[]): T[] => {
      if (!preview || preview.from === preview.to) return items
      if (items.map((x) => String(x.id)).join('\u0000') !== preview.base) return items
      return moveById(items, preview.from, preview.to)
    },
    [preview],
  )

  return { containerRef, measure, hover, drop, arrange }
}

/** Props to spread onto a grip element so pressing it starts a drag at once. */
export interface HandleProps {
  onPointerDown: (e: React.PointerEvent) => void
  'aria-hidden': true
}

export interface DragItemApi {
  lifted: boolean
  handleProps: HandleProps
}

interface Props {
  id: string
  reorder: DragReorder
  /** Hold anywhere on the item to lift it. Leave off for rows with inputs. */
  longPress?: boolean
  /** Tap / Enter / Space. Omit for items that aren't themselves buttons. */
  onActivate?: () => void
  /** Keyboard reorder (Alt+Arrow). Null ends of the list are handled upstream. */
  onMove?: (delta: -1 | 1) => void
  role?: string
  tabIndex?: number
  ariaLabel?: string
  /** For items that reorder but can't be activated (a "coming soon" tile). */
  ariaDisabled?: boolean
  /** Marks the item as the target of a success flash and names its colour, so a
   *  button *inside* the item can light the whole row up (`lib/flash.ts`)
   *  without a ref being threaded through this component. */
  flashTint?: string
  className?: string
  style?: CSSProperties
  children: ReactNode | ((api: DragItemApi) => ReactNode)
}

export function DragItem({
  id, reorder, longPress = false, onActivate, onMove,
  role, tabIndex, ariaLabel, ariaDisabled, flashTint, className, style, children,
}: Props) {
  const controls = useDragControls()
  const [lifted, setLifted] = useState(false)
  const pressTimer = useRef<number | null>(null)
  const pressOrigin = useRef<{ x: number; y: number } | null>(null)
  const dragEndedAt = useRef(0)

  const cancelPress = useCallback(() => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
    pressOrigin.current = null
  }, [])

  const beginDrag = useCallback((e: React.PointerEvent) => {
    cancelPress()
    setLifted(true)
    reorder.measure()
    controls.start(e)
    // Nosto on oma tuntemuksensa, painallusta painavampi. lib/haptics hoitaa
    // sekä Androidin värähdyksen että iOS:n naksautuksen.
    haptic('lift')
  }, [cancelPress, controls, reorder])

  // The item keeps `touch-action: auto` so the page still scrolls under a
  // swipe. Once it is lifted, block scrolling for the rest of the gesture —
  // changing touch-action mid-touch is not honoured on iOS, but a non-passive
  // preventDefault is.
  useEffect(() => {
    if (!lifted) return
    const block = (e: TouchEvent) => e.preventDefault()
    window.addEventListener('touchmove', block, { passive: false })
    return () => window.removeEventListener('touchmove', block)
  }, [lifted])

  useEffect(() => cancelPress, [cancelPress])

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!longPress || !e.isPrimary) return
    // A hold on a form control belongs to the control — text selection, the
    // caret, a native picker — never to the drag.
    const t = e.target as HTMLElement
    if (t.closest('input, textarea, select, [contenteditable="true"]')) return
    pressOrigin.current = { x: e.clientX, y: e.clientY }
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      beginDrag(e)
    }, LONG_PRESS_MS)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const origin = pressOrigin.current
    if (!origin || pressTimer.current === null) return
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > MOVE_TOLERANCE_PX) cancelPress()
  }

  const handleProps: HandleProps = {
    onPointerDown: (e) => { e.preventDefault(); e.stopPropagation(); beginDrag(e) },
    'aria-hidden': true,
  }

  return (
    <m.div
      layout
      data-dragid={id}
      data-flash={flashTint ? '' : undefined}
      role={role}
      tabIndex={tabIndex}
      aria-label={ariaLabel}
      aria-disabled={ariaDisabled || undefined}
      aria-keyshortcuts={onMove ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      onKeyDown={(e) => {
        // Rows can contain text fields; leave their own key handling alone
        // (Alt+Arrow is word navigation inside an input on macOS).
        const t = e.target as HTMLElement
        if (t !== e.currentTarget && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
        if (onMove && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) {
          e.preventDefault(); onMove(-1); return
        }
        if (onMove && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) {
          e.preventDefault(); onMove(1); return
        }
        if (onActivate && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onActivate() }
      }}
      drag
      dragListener={false}
      dragControls={controls}
      dragSnapToOrigin
      dragMomentum={false}
      // Pudotetun paluu slottiinsa: oletusjousi asettui ~700 ms:ssa, tämä
      // ~300 ms:ssa ilman ylilyöntiä.
      dragTransition={{ bounceStiffness: 700, bounceDamping: 50 }}
      whileDrag={{ scale: 1.06, zIndex: 40, boxShadow: '0 14px 36px rgba(0,0,0,0.55)' }}
      // Väistävien itemien liuku (layout) ja pudotetun asettuminen. Jousi
      // ilman ylilyöntiä, ~250 ms.
      transition={{ layout: SPRING }}
      whileTap={lifted || !onActivate ? undefined : { scale: 0.97 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={cancelPress}
      onPointerCancel={() => { cancelPress(); setLifted(false) }}
      onDrag={(_, info) => reorder.hover(id, info.point)}
      onDragEnd={(_, info) => {
        dragEndedAt.current = Date.now()
        setLifted(false)
        reorder.drop(id, info.point)
      }}
      // The click that ends a drag arrives right after it. Swallow that one in
      // the capture phase so it reaches neither onActivate nor any button
      // inside the item. A timestamp self-heals if a drag ends without a click.
      onClickCapture={(e) => {
        if (lifted || Date.now() - dragEndedAt.current < CLICK_SUPPRESS_MS) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onClick={onActivate ? () => {
        if (lifted || Date.now() - dragEndedAt.current < CLICK_SUPPRESS_MS) return
        onActivate()
      } : undefined}
      className={className}
      style={flashTint ? ({ ...style, '--flash': flashTint } as CSSProperties) : style}
    >
      {typeof children === 'function' ? children({ lifted, handleProps }) : children}
    </m.div>
  )
}

// data-dragid is a DOM attribute, so ids arrive back from a drop as strings.
// Both helpers compare loosely so lists keyed by number (habits) work unchanged.
type Id = string | number
const sameId = (a: Id, b: Id) => String(a) === String(b)

function move<T>(arr: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || to >= arr.length || from === to) return arr
  const next = [...arr]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/** Moves `fromId` to `toId`'s slot, returning a new array. */
export function moveById<T extends { id: Id }>(arr: T[], fromId: Id, toId: Id): T[] {
  return move(arr, arr.findIndex((x) => sameId(x.id, fromId)), arr.findIndex((x) => sameId(x.id, toId)))
}

/** Moves the item one slot up (-1) or down (1). Returns the same array at the ends. */
export function moveByDelta<T extends { id: Id }>(arr: T[], id: Id, delta: -1 | 1): T[] {
  const from = arr.findIndex((x) => sameId(x.id, id))
  return from < 0 ? arr : move(arr, from, from + delta)
}
