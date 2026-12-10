import type { ReactNode } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { T_FAST } from '../../lib/motion'

/** Kahden ikonin vaihto joka näyttää muodonmuutokselta eikä vaihdolta.
 *
 *  Vanha ikoni kutistuu ja kiertyy pois samalla kun uusi kasvaa tilalle —
 *  ristiinhäivytys samassa paikassa (`popLayout`), joten napin leveys ei
 *  hetkeksikään tuplaannu. `swapKey` kertoo milloin ikoni on "eri". Ensimmäinen
 *  piirto ei animoidu.
 *
 *  Keskeytettävä: nopea tuplapainallus kääntää animaation suunnan kesken.
 *  Liikkeen vähennys: pelkkä häivytys. */
export function IconSwap({ swapKey, children }: { swapKey: string; children: ReactNode }) {
  // MotionConfig hyppäisi poistuvan ikonin heti pieneksi; pelkkä häivytys on
  // siistimpi, joten muunnokset jätetään tässä kokonaan pois.
  const reduce = useReducedMotion()
  return (
    <span className="relative inline-flex items-center justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={swapKey}
          className="inline-flex"
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5, rotate: -90 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5, rotate: 90 }}
          transition={T_FAST}
        >
          {children}
        </m.span>
      </AnimatePresence>
    </span>
  )
}
