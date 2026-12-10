import { useRef } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { T_BASE } from '../../lib/motion'

/** Sisältö joka vaihtuu navigoinnin suuntaan liukuen (esim. kuukausi).
 *
 *  Suunta päätellään avaimesta: suurempi avain on "eteenpäin" (uusi tulee
 *  oikealta, vanha poistuu vasemmalle), pienempi "taaksepäin". Avaimen pitää
 *  siis lajittua merkkijonona oikein — `YYYY-MM` lajittuu.
 *
 *  Matka on lyhyt (24 px) ja mukana on häivytys: tarkoitus on kertoa suunta,
 *  ei esittää karusellia. `popLayout` irrottaa poistuvan ruudukon virrasta,
 *  joten uusi ei odota vanhan lähtöä eikä korkeus tuplaannu hetkeksi.
 *  Nopeat peräkkäiset painallukset keskeyttävät edellisen liukuman.
 *
 *  Vain näkymän sisäiseen navigointiin. Päätason näkymänvaihto on leikkaus
 *  tarkoituksella (App.tsx, VIEW_MOTION): transform kääreessä rikkoo
 *  position:fixed-lapset. Tänne ei siksi saa laittaa kiinteitä elementtejä.
 *  Liikkeen vähennys: MotionConfig poistaa liu'un, häivytys jää. */
export function SlideSwap({ swapKey, children }: { swapKey: string; children: ReactNode }) {
  const prev = useRef(swapKey)
  const dir = useRef(1)
  if (prev.current !== swapKey) {
    dir.current = swapKey > prev.current ? 1 : -1
    prev.current = swapKey
  }
  // Liikkeen vähennys: matka nollaan, ei vain animaation kestoa. MotionConfig
  // hyppäisi poistuvan ruudukon heti 24 px sivuun ja häivyttäisi sen siellä.
  const reduce = useReducedMotion()
  const d = reduce ? 0 : dir.current
  return (
    <div className="relative">
      <AnimatePresence mode="popLayout" initial={false} custom={d}>
        <m.div
          key={swapKey}
          custom={d}
          variants={{
            enter: (k: number) => ({ x: k * 24, opacity: 0 }),
            center: { x: 0, opacity: 1 },
            exit: (k: number) => ({ x: k * -24, opacity: 0 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={T_BASE}
        >
          {children}
        </m.div>
      </AnimatePresence>
    </div>
  )
}
