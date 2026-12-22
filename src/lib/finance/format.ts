import { fromISO } from '../dates'

/** Eurot niin kuin ne muistiinpanossa kirjoitetaan: sentit vain kun niitä on. */
export function eur(n: number): string {
  const whole = Math.abs(n % 1) < 0.005
  return `${new Intl.NumberFormat('fi-FI', {
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  }).format(n)} €`
}

/** Syöte → eurot. Pilkku ja piste kelpaavat, tyhjä ja negatiivinen ei. */
export function parseEur(s: string): number | null {
  const t = s.replace(/[\s\u00a0€]/g, '').replace(',', '.')
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null
  return Math.round(Number(t) * 100) / 100
}

export const editEur = (n: number): string => String(n).replace('.', ',')

export const dm = (iso: string): string => {
  const d = fromISO(iso)
  return `${d.getDate()}.${d.getMonth() + 1}.`
}

export const span = (a: string, b: string): string =>
  a.slice(0, 7) === b.slice(0, 7) ? `${fromISO(a).getDate()}.–${dm(b)}` : `${dm(a)}–${dm(b)}`

const MONTHS = ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu']
export const monthShort = (ym: string): string => {
  const s = MONTHS[Number(ym.slice(5, 7)) - 1]
  return s[0].toUpperCase() + s.slice(1, 3)
}
export const monthLong = (ym: string, thisYear: string): string => {
  const s = `${MONTHS[Number(ym.slice(5, 7)) - 1]}kuu`
  return ym.slice(0, 4) === thisYear.slice(0, 4) ? s : `${s} ${ym.slice(0, 4)}`
}
export const monthIn = (ym: string, thisYear: string): string => {
  const s = `${MONTHS[Number(ym.slice(5, 7)) - 1]}kuussa`
  return ym.slice(0, 4) === thisYear.slice(0, 4) ? s : `${s} ${ym.slice(0, 4)}`
}
