import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { T_BASE } from '../../lib/motion'

/** Sisältö joka avautuu paikallaan: korkeus 0 → auto ja häivytys.
 *
 *  Ennen paneeli ilmestyi yhdessä framessa ja työnsi kaiken sen alla olevan
 *  alas hypyllä. Nyt alla oleva sisältö liukuu, joten silmä pysyy mukana
 *  siinä mistä paneeli tuli.
 *
 *  `overflow: hidden` vain animaation ajaksi: auki jäävä paneeli leikkaisi
 *  kenttien fokusrenkaat ja varjot. Liikkeen vähennys: pelkkä häivytys, ei
 *  korkeuden liukumaa (korkeus ei ole transform, joten MotionConfig ei sitä
 *  pysäytä — se tehdään tässä).
 *
 *  Marginaali kuuluu lapselle, ei tälle kääreelle: animoimaton marginaali
 *  nytkähtäisi paikalleen animaation lopussa. */
export function Expand({ open, children }: { open: boolean; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div
          key="expand"
          initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0, overflow: 'hidden' }}
          animate={
            reduce
              ? { opacity: 1 }
              : { height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }
          }
          exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0, overflow: 'hidden' }}
          transition={T_BASE}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  )
}

/** `<details>`in korvaaja joka animoi avautumisen.
 *
 *  Natiivi `<details>` piilottaa sisältönsä heti sulkiessa, joten sulkeutumista
 *  ei voi animoida. Tämä on saman näköinen nappi + `aria-expanded`, ja
 *  sisältö avautuu `Expand`illa. `summaryClassName` on sama luokkalista joka
 *  ennen oli `<summary>`ssa. */
export function Disclosure({
  summary,
  summaryClassName = '',
  className,
  children,
}: {
  summary: ReactNode
  summaryClassName?: string
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={`w-full bg-transparent p-0 text-left ${summaryClassName}`}
      >
        {summary}
      </button>
      <div id={id}>
        <Expand open={open}>{children}</Expand>
      </div>
    </div>
  )
}
