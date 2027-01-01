import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { CustomerIcon } from './CustomerIcons'
import type { CustomerIconName } from './CustomerIcons'

export interface ReviewRow {
  label: string
  value: string
}

export function StepCard({
  step,
  icon,
  title,
  subtitle,
  id,
  children,
}: {
  step: number
  icon: CustomerIconName
  title: string
  subtitle: string
  id: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF1E4] text-[#F25C05]">
          <CustomerIcon name={icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#F25C05]">Step {step}</p>
          <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{subtitle}</p>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function SummaryRow({
  label,
  value,
  muted = false,
}: {
  label: string
  value: string
  muted?: boolean
}) {
  return (
    <div>
      <dt className="text-[10.5px] font-bold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd
        className={`mt-0.5 whitespace-pre-line break-words text-sm font-semibold leading-5 ${
          muted ? 'text-slate-400' : 'text-slate-800'
        }`}
      >
        {value}
      </dd>
    </div>
  )
}

interface ReviewModalProps {
  open: boolean
  busy: boolean
  progress: string
  error: string
  rows: ReviewRow[]
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}

export function ReviewModal({
  open,
  busy,
  progress,
  error,
  rows,
  confirmLabel,
  onConfirm,
  onClose,
}: ReviewModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  onCloseRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    if (!open) return undefined
    dialogRef.current?.focus()
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busyRef.current) onCloseRef.current()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close review dialog"
        tabIndex={-1}
        onClick={() => {
          if (!busy) onClose()
        }}
        className="absolute inset-0 cursor-default bg-slate-900/45 backdrop-blur-[2px]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-request-title"
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_24px_70px_rgba(120,72,30,0.18)] outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#F25C05]">Almost there</p>
            <h2 id="review-request-title" className="mt-1 text-lg font-extrabold tracking-tight text-slate-900">
              Review your request
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Check the details below before we create it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close review dialog"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-[#FFF8F1] hover:text-slate-800 focus:outline-none focus:ring-4 focus:ring-[#F25C05]/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CustomerIcon name="close" className="h-4 w-4" />
          </button>
        </div>

        <dl className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl border border-[#F1E8DF] bg-[#FFFBF7] p-4 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="grid gap-0.5 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-3">
              <dt className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 sm:pt-0.5">
                {row.label}
              </dt>
              <dd className="whitespace-pre-line break-words font-medium leading-5 text-slate-800">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </p>
        )}
        {busy && progress && (
          <p role="status" className="mt-3 text-xs font-medium text-slate-600">
            {progress}
          </p>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-[#FFF8F1] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.24)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? (progress ? 'Uploading…' : 'Creating…') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
