import { useEffect, useId, useRef } from 'react'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  busy?: boolean
  error?: string
  confirmClassName?: string
  reason?: {
    label: string
    value: string
    onChange: (value: string) => void
    placeholder?: string
    maxLength?: number
  }
  onConfirm: () => void
  onClose: () => void
}

function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Keep it',
  busy = false,
  error = '',
  confirmClassName,
  reason,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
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
        aria-label="Close confirmation dialog"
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
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="relative w-full max-w-md rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_24px_70px_rgba(120,72,30,0.18)] outline-none sm:p-6"
      >
        <h2 id={titleId} className="text-lg font-extrabold tracking-tight text-slate-900">
          {title}
        </h2>
        <p id={descriptionId} className="mt-2 text-sm leading-6 text-slate-600">
          {description}
        </p>

        {reason && (
          <label className="mt-4 block text-xs font-semibold text-slate-600">
            {reason.label}
            <textarea
              value={reason.value}
              onChange={(event) => reason.onChange(event.target.value)}
              maxLength={reason.maxLength ?? 500}
              rows={2}
              placeholder={reason.placeholder}
              disabled={busy}
              className="mt-1 block w-full rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm font-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15 disabled:bg-[#FAF7F3]"
            />
          </label>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${
              confirmClassName ?? 'bg-[#F25C05] hover:bg-[#DC5200] focus:ring-[#F25C05]/20'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmDialog
