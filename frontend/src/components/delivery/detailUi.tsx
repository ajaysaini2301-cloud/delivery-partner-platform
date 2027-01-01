import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { formatDateTime } from '../../utils/deliveryPresentation'

export type DetailTone = 'customer' | 'partner'

export const TONES: Record<
  DetailTone,
  {
    primary: string
    secondary: string
    danger: string
    input: string
    card: string
    link: string
    eyebrow: string
    iconChip: string
    softPanel: string
    notice: string
    checkbox: string
    heading: string
  }
> = {
  customer: {
    primary:
      'rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60',
    secondary:
      'rounded-xl border border-orange-200 bg-white px-4 py-2.5 text-sm font-bold text-[#9A3412] transition hover:bg-[#FFF7ED] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60',
    danger:
      'rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-60',
    input:
      'rounded-xl border border-orange-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15',
    card: 'rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]',
    link: 'text-sm font-bold text-[#C2410C] hover:underline',
    eyebrow: 'text-xs font-bold uppercase tracking-[0.12em] text-[#C2410C]',
    iconChip: 'bg-[#FFF1E4] text-[#C2410C]',
    softPanel: 'border-orange-100 bg-[#FFF9F4]',
    notice: 'rounded-xl border border-orange-100 bg-[#FFF8F1] px-4 py-3 text-sm text-[#9A3412]',
    checkbox: 'accent-[#F25C05]',
    heading: 'text-base font-extrabold text-slate-900',
  },
  partner: {
    primary:
      'rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60',
    secondary:
      'rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60',
    danger:
      'rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-60',
    input:
      'rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15',
    card: 'rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]',
    link: 'text-sm font-semibold text-[#C2410C] hover:underline',
    eyebrow: 'text-xs font-semibold uppercase tracking-wide text-[#C2410C]',
    iconChip: 'bg-[#FFF1E4] text-[#C2410C]',
    softPanel: 'border-[#F1E8DF] bg-[#FAF7F3]',
    notice: 'rounded-xl border border-orange-200 bg-[#FFF8F1] px-4 py-3 text-sm text-[#9A3412]',
    checkbox: 'accent-[#F25C05]',
    heading: 'font-semibold text-slate-900',
  },
}

export function Card({
  title,
  children,
  tone = 'partner',
}: {
  title: string
  children: ReactNode
  tone?: DetailTone
}) {
  const ui = TONES[tone]
  return (
    <section className={ui.card}>
      <h2 className={ui.heading}>{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{value}</dd>
    </div>
  )
}

function countdownLabel(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

export function Countdown({
  expiresAt,
  prefix,
  expiredLabel,
}: {
  expiresAt: string
  prefix: string
  expiredLabel: string
}) {
  const [now, setNow] = useState(() => Date.now())
  const target = new Date(expiresAt).getTime()

  useEffect(() => {
    if (Number.isNaN(target) || target <= Date.now()) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [target])

  if (Number.isNaN(target)) return <>{formatDateTime(expiresAt)}</>
  const diff = target - now
  if (diff <= 0) {
    return (
      <>
        {expiredLabel} · {formatDateTime(expiresAt)}
      </>
    )
  }
  return (
    <>
      {prefix}
      <span className="font-semibold tabular-nums">{countdownLabel(diff)}</span> ·{' '}
      {formatDateTime(expiresAt)}
    </>
  )
}

export function UpdatedIndicator({
  lastUpdated,
  refreshing,
  onRefresh,
}: {
  lastUpdated: number | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [])

  let label = 'Loading…'
  if (refreshing) {
    label = 'Refreshing…'
  } else if (lastUpdated !== null) {
    const seconds = Math.max(0, Math.round((now - lastUpdated) / 1000))
    if (seconds < 10) label = 'Updated just now'
    else if (seconds < 60) label = `Updated ${seconds}s ago`
    else label = `Updated ${Math.floor(seconds / 60)}m ago`
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <span role="status" className="tabular-nums">
        {label}
      </span>
      <span aria-hidden="true">·</span>
      <span>Auto-refreshes every few seconds</span>
      <button
        type="button"
        disabled={refreshing}
        onClick={onRefresh}
        className="rounded-lg border border-[#EFE5DA] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  )
}
