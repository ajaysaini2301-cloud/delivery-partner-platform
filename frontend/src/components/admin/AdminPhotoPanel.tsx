import { useEffect, useState } from 'react'
import { getApiError } from '../../api'
import { adminService } from '../../services/adminService'
import { adminErrorMessage } from '../../utils/adminPresentation'

interface AdminPhotoPanelProps {
  userId: number
  fullName: string
  hasPhoto: boolean
  photoUpdatedAt: string | null
  onSessionExpired: () => void
}

function AdminPhotoPanel({
  userId,
  fullName,
  hasPhoto,
  photoUpdatedAt,
  onSessionExpired,
}: AdminPhotoPanelProps) {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!hasPhoto) {
      setUrl(null)
      setLoading(false)
      setError('')
      return
    }
    let cancelled = false
    let createdUrl: string | null = null
    setLoading(true)
    setError('')
    setUrl(null)
    adminService
      .getApplicationPhotoBlob(userId)
      .then((blob) => {
        createdUrl = URL.createObjectURL(blob)
        if (cancelled) {
          URL.revokeObjectURL(createdUrl)
          return
        }
        setUrl(createdUrl)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onSessionExpired()
          return
        }
        setError(adminErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [userId, hasPhoto, photoUpdatedAt, reloadKey, onSessionExpired])

  return (
    <div className="flex flex-col items-start gap-3">
      <h3 className="text-sm font-semibold text-slate-800">Profile photo</h3>
      {!hasPhoto ? (
        <div className="grid h-40 w-40 place-items-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs leading-5 text-slate-500">
          No profile photo uploaded
        </div>
      ) : loading ? (
        <div
          role="status"
          className="grid h-40 w-40 place-items-center rounded-2xl border border-slate-200 bg-slate-50"
        >
          <span
            aria-hidden="true"
            className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-slate-700"
          />
          <span className="sr-only">Loading profile photo…</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="w-48 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="mt-2 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            Retry
          </button>
        </div>
      ) : url ? (
        <div className="space-y-2">
          <img
            src={url}
            alt={`Profile photo of ${fullName}`}
            className="h-40 w-40 rounded-2xl border border-slate-200 object-cover shadow-sm"
          />
          <a
            href={url}
            download={`partner-${userId}-profile-photo`}
            className="inline-flex rounded-lg text-xs font-semibold text-indigo-700 hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            Download photo
          </a>
        </div>
      ) : null}
    </div>
  )
}

export default AdminPhotoPanel
