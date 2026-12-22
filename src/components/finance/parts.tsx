import type { InputHTMLAttributes, ReactNode } from 'react'
import { Check, ChevronRight, CloudOff } from 'lucide-react'
import { Button, Card, Chip } from '../ui'
import { planDo, useFinance } from '../../lib/finance/store'
import type { FinanceState } from '../../lib/finance/store'
import { parseEur } from '../../lib/finance/format'
import { useState } from 'react'

export const OK = 'text-[#6ee7b7]'
export const WARN = 'text-[#fbbf6b]'
const HERO_STYLE = {
  borderRadius: '36px 36px 36px 12px',
  background: 'linear-gradient(135deg, rgba(52,211,153,0.28), rgba(34,211,238,0.22))',
}

export function Hero({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col border border-[rgba(52,211,153,0.35)] p-[22px]" style={HERO_STYLE}>
      {children}
    </section>
  )
}

export function Section({ title, right, sub, children }: {
  title: ReactNode; right?: ReactNode; sub?: ReactNode; children?: ReactNode
}) {
  return (
    <Card className="!p-4">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="text-[16px] font-medium leading-6 text-text">{title}</h2>
        {right != null && <span className="whitespace-nowrap text-[16px] tabular-nums">{right}</span>}
      </div>
      {sub}
      {children}
    </Card>
  )
}

interface RowProps {
  title: ReactNode
  sub?: ReactNode
  right?: ReactNode
  /** undefined = ei kuitattava rivi. */
  checked?: boolean
  onClick?: () => void
  dim?: boolean
}

/** Yksi rivi: kuitattava, avattava tai pelkkä tieto. */
export function Row({ title, sub, right, checked, onClick, dim }: RowProps) {
  const body = (
    <>
      {checked !== undefined && (
        <span
          aria-hidden
          className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-2 ${
            checked ? 'border-[#34d399] bg-[#34d399] text-bg' : 'border-[#899294] text-transparent'
          }`}
        >
          <Check size={15} strokeWidth={3.4} />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`text-[16px] leading-[22px] ${checked || dim ? 'text-fg-muted' : 'text-text'}`}>{title}</span>
        {sub && <span className="text-[14px] leading-[19px] text-fg-muted">{sub}</span>}
      </span>
      {right != null && <span className="whitespace-nowrap text-[16px] tabular-nums">{right}</span>}
      {onClick && checked === undefined && <ChevronRight size={20} className="shrink-0 text-fg-muted" aria-hidden />}
    </>
  )
  const cls = 'flex min-h-[52px] w-full items-center gap-3 border-t border-white/[0.08] py-1.5 text-left first:border-t-0'
  return onClick
    ? <button type="button" aria-pressed={checked} onClick={onClick} className={`${cls} cursor-pointer`}>{body}</button>
    : <div className={cls}>{body}</div>
}

const inputCls =
  'w-full rounded-xl border border-white/[0.18] bg-[var(--surface-2)] px-4 text-text placeholder:text-[#899294] [color-scheme:dark]'

export function Input({ label, big, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; big?: boolean }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[14px] text-fg-muted">{label}</span>
      <input
        autoComplete="off"
        className={`${inputCls} ${big ? '!h-[76px] text-center !text-[40px] font-light' : 'h-12 text-base'} ${className}`}
        {...props}
      />
    </label>
  )
}

export function MoneyInput(props: Omit<Parameters<typeof Input>[0], 'inputMode'>) {
  return <Input inputMode="decimal" placeholder="0" {...props} />
}

export function Choices<T extends string>({ label, options, value, onPick }: {
  label: string; options: { id: T; name: string }[]; value?: T | null; onPick: (id: T) => void
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1.5 block text-[14px] text-fg-muted">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Chip key={o.id} type="button" active={value === o.id} aria-pressed={value === o.id} onClick={() => onPick(o.id)} className="!min-h-10">
            {o.name}
          </Chip>
        ))}
      </div>
    </div>
  )
}

/** Tallennusnappi pysyy näkyvissä pitkässäkin paneelissa. */
export function Save({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <div className="sticky bottom-0 flex bg-modal pt-2">
      <Button type="button" disabled={disabled} onClick={onClick}>{children}</Button>
    </div>
  )
}

export function Danger({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-h-11 self-center rounded-full px-4 text-[14px] font-semibold text-danger">
      {children}
    </button>
  )
}

/** Näkymän kehys: lataus, offline-tieto ja tyhjä suunnitelma samassa paikassa,
 *  jotta kolme välilehteä eivät selitä samaa asiaa kolmella tavalla. */
export function FinanceFrame({ children }: { children: (s: FinanceState & { plan: NonNullable<FinanceState['plan']> }) => ReactNode }) {
  const s = useFinance()
  const [income, setIncome] = useState('')
  const n = parseEur(income)
  return (
    <main className="flex flex-col gap-3 px-4 pb-44 pt-2">
      {s.status === 'offline' && (
        <p role="status" className={`flex items-center gap-2 px-1 text-[14px] ${WARN}`}>
          <CloudOff size={16} aria-hidden />
          {s.pending ? 'Ei yhteyttä. Kirjaukset odottavat tällä laitteella.' : 'Ei yhteyttä. Näytetään viimeksi haettu tilanne.'}
        </p>
      )}
      {s.plan
        ? children({ ...s, plan: s.plan })
        : s.status === 'loading'
          ? <p className="py-16 text-center text-[14px] text-fg-muted">Haetaan taloutta…</p>
          : s.status === 'offline'
            ? null
            : (
              <Section title="Tee suunnitelma" sub={<p className="mb-3 text-[14px] text-fg-muted">Aloita nettopalkasta. Jaat sen seuraavaksi Suunnitelma-välilehdellä.</p>}>
                <div className="flex flex-col gap-3">
                  <MoneyInput label="Nettopalkka kuukaudessa, €" value={income} onChange={(e) => setIncome(e.target.value)} />
                  <Button type="button" disabled={!n} onClick={() => n && planDo({ type: 'init', income: n })}>Aloita</Button>
                </div>
              </Section>
            )}
    </main>
  )
}
