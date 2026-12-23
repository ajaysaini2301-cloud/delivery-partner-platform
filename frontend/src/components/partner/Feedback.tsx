interface LoadingCardProps {
  label: string
}

export function LoadingCard({ label }: LoadingCardProps) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500 shadow-sm"
    >
      <span
        aria-hidden="true"
        className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-indigo-100 border-t-indigo-700"
      />
      {label}
    </div>
  )
}

interface ErrorCardProps {
  message: string
  onRetry: () => void
}

export function ErrorCard({ message, onRetry }: ErrorCardProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
    >
      <p className="leading-6">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus:outline-none focus:ring-2 focus:ring-rose-400"
      >
        Try again
      </button>
    </div>
  )
}
