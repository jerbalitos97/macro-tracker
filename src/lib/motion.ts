// Mikroanimaatioiden yhteiset arvot — yksi paikka, ettei jokainen komponentti
// keksi omaa kestoaan ja käyräänsä.
//
// Kestot 150–300 ms: lyhyempi ei ehdi näkyä liikkeenä, pidempi alkaa tuntua
// odottamiselta. Käyrä on ease-out (nopea alku, pitkä laskeutuminen) tai
// kriittisesti vaimennettu jousi, joka ei keinahda yli — ylilyönti on varattu
// kuittauksille (`--spring` global.css:ssä), ei navigoinnille.
//
// Keskeytettävyys tulee Motionista ilmaiseksi: uusi tavoite lähtee siitä
// mihin edellinen animaatio ehti, eikä mikään näistä lukitse syötettä.
// Liikkeen vähennys hoidetaan juuressa (`MotionConfig reducedMotion="user"`
// App.tsx:ssä): transform- ja layout-animaatiot katkeavat silloin heti, ja
// opacity jää ainoaksi liikkeeksi.

import type { Transition } from 'motion/react'

export const DUR = {
  fast: 0.16,
  base: 0.22,
  slow: 0.3,
} as const

/** Sama käyrä kuin `--ease-out` global.css:ssä. */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const

export const T_FAST: Transition = { duration: DUR.fast, ease: EASE_OUT }
export const T_BASE: Transition = { duration: DUR.base, ease: EASE_OUT }

/** Asettuu ~250 ms:ssa ilman näkyvää ylilyöntiä. Paikkaa vaihtaville
 *  elementeille (välilehden korostus, väistävät rivit). */
export const SPRING: Transition = { type: 'spring', stiffness: 520, damping: 42, mass: 1 }
