import type { UploadProgress } from '../../types/partner'
import { formatBytes } from '../../utils/partnerPresentation'

interface UploadProgressBarProps {
  progress: UploadProgress | null
  label?: string
}

export default function UploadProgressBar({ progress, label = 'Uploading…' }: UploadProgressBarProps) {
  const percent = progress?.percent ?? null
  return (
    <div role="status" aria-live="polite" className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-600">
        <span>{label}</span>
        <span>{percent !== null ? `${percent}%` : formatBytes(progress?.loaded ?? 0)}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
      >
        <div
          className={`h-full rounded-full bg-indigo-600 transition-[width] duration-200 ${percent === null ? 'w-1/3 animate-pulse' : ''}`}
          style={percent !== null ? { width: `${percent}%` } : undefined}
        />
      </div>
    </div>
  )
}
