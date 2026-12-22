import type { FundPoint } from '../../lib/finance/model'
import { eur, monthShort } from '../../lib/finance/format'

/** Kassan saldo kuukausittain. Luvut ovat pylväissä, koska tätä katsotaan
 *  puhelimella eikä hiirellä: vihjelaatikko jäisi sormen alle. Pitkä ennuste
 *  rullaa sivusuunnassa eikä kutistu lukukelvottomaksi. */
export function FundChart({ points }: { points: FundPoint[] }) {
  const COL = 40
  const TOP = 20
  const PLOT = 116
  const vals = points.map((p) => p.balance)
  const max = Math.max(0, ...vals)
  const min = Math.min(0, ...vals)
  const y = (v: number) => TOP + ((max - v) / (max - min || 1)) * PLOT
  const w = points.length * COL
  const num = new Intl.NumberFormat('fi-FI', { useGrouping: false, maximumFractionDigits: 0 })
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <svg
        viewBox={`0 0 ${w} 176`} role="img" className="block h-auto w-full" style={{ minWidth: Math.min(w, w * 0.9) }}
        aria-label={points.map((p, i) => `${i ? monthShort(p.month) : 'Nyt'} ${eur(p.balance)}`).join(', ')}
      >
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.3)" />
        {points.map((p, i) => {
          const a = y(Math.max(p.balance, 0))
          const b = y(Math.min(p.balance, 0))
          const x = i * COL
          return (
            <g key={p.month}>
              <rect x={x + 4} y={a} width={COL - 8} height={Math.max(2, b - a)} rx="4" fill={p.balance < 0 ? '#f87171' : '#34d399'} />
              <text x={x + COL / 2} y={p.balance < 0 ? b + 13 : a - 5} textAnchor="middle" fontSize="12" fill="#DEE3E5">{num.format(p.balance)}</text>
              <text x={x + COL / 2} y="172" textAnchor="middle" fontSize="12" fill="#BFC8CA">{i ? monthShort(p.month) : 'Nyt'}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
