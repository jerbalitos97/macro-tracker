/**
 * Generates the Friday app icons from one SVG using sharp.
 *
 * Usage: npm run gen-icons
 * Output (the names index.html, manifest.webmanifest and AppMark point at):
 *   public/icons/friday-icon-1024.png
 *   public/icons/friday-icon-512.png
 *   public/icons/friday-icon-192.png
 *   public/icons/friday-icon-maskable-512.png
 *   public/icons/friday-mark.svg          (the source, for reference)
 *
 * The mark is a HUD ring: a tick scale on the rim, a thick cyan arc with a
 * short blue arc closing part of its gap, a violet inner arc and a bright
 * core. Same cyan / blue / violet as the app (--color-cyan, --color-blue,
 * --color-violet in src/styles/global.css).
 *
 * Icons are full-bleed squares with no rounded corners: iOS and Android round
 * them themselves, and AppMark rounds with CSS. A pre-rounded PNG would show
 * dark corners inside the platform's own mask.
 */

import sharp from 'sharp'
import { writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

const BG = '#06070f'
const CYAN = '#22d3ee'
const BLUE = '#3b82f6'
const VIOLET = '#a78bfa'
const RIM = '#2f3452'
const CORE = '#e6fbff'

/**
 * @param scale  Size of the mark relative to the canvas. The mark is drawn in
 *   a 220-unit box (rim radius 88). 1 fills a 512 canvas edge to edge; the
 *   maskable icon uses a smaller value so the rim stays inside the 80 % safe
 *   zone that Android may crop to.
 */
function svg(scale) {
  const k = (512 / 220) * scale
  const off = 256 - 110 * k
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="glowC" cx="0.72" cy="0.2" r="0.75">
      <stop offset="0" stop-color="${CYAN}" stop-opacity="0.20"/>
      <stop offset="1" stop-color="${CYAN}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowV" cx="0.2" cy="0.85" r="0.75">
      <stop offset="0" stop-color="${VIOLET}" stop-opacity="0.20"/>
      <stop offset="1" stop-color="${VIOLET}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${CYAN}" stop-opacity="0.35"/>
      <stop offset="1" stop-color="${CYAN}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="${BG}"/>
  <rect width="512" height="512" fill="url(#glowC)"/>
  <rect width="512" height="512" fill="url(#glowV)"/>
  <g transform="translate(${off} ${off}) scale(${k})">
    <circle cx="110" cy="110" r="88" fill="none" stroke="${RIM}" stroke-width="6" stroke-dasharray="2 9.52"/>
    <circle cx="110" cy="110" r="68" fill="none" stroke="${CYAN}" stroke-width="12" stroke-linecap="round" stroke-dasharray="285 142.3" transform="rotate(-205 110 110)"/>
    <circle cx="110" cy="110" r="68" fill="none" stroke="${BLUE}" stroke-width="12" stroke-linecap="round" stroke-dasharray="42 385.3" transform="rotate(62 110 110)"/>
    <circle cx="110" cy="110" r="46" fill="none" stroke="${VIOLET}" stroke-width="8" stroke-linecap="round" stroke-dasharray="118 171" transform="rotate(25 110 110)"/>
    <circle cx="110" cy="110" r="29" fill="none" stroke="${RIM}" stroke-width="2"/>
    <circle cx="110" cy="110" r="26" fill="url(#halo)"/>
    <circle cx="110" cy="110" r="12" fill="${CORE}"/>
  </g>
</svg>`
}

// Full-bleed: the rim sits at ~72 % of the canvas, about where iOS icons keep
// their artwork. Maskable: rim at ~58 %, inside Android's safe zone.
const FULL = svg(0.9)
const MASKABLE = svg(0.72)

mkdirSync(join(ROOT, 'public/icons'), { recursive: true })
writeFileSync(join(ROOT, 'public/icons/friday-mark.svg'), FULL)

const outputs = [
  { src: FULL, size: 1024, name: 'friday-icon-1024.png' },
  { src: FULL, size: 512, name: 'friday-icon-512.png' },
  { src: FULL, size: 192, name: 'friday-icon-192.png' },
  { src: MASKABLE, size: 512, name: 'friday-icon-maskable-512.png' },
]

for (const { src, size, name } of outputs) {
  const outPath = join(ROOT, `public/icons/${name}`)
  const png = await sharp(Buffer.from(src), { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()
  writeFileSync(outPath, png)
  console.log(`✓ ${name}  (${(png.length / 1024).toFixed(1)} KB)`)
}
