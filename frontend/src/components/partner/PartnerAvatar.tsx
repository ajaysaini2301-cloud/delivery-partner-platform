import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { partnerService } from '../../services/partnerService'

// The profile photo is private and only served through the authenticated endpoint, so it is fetched as a blob.
// It is kept as a data URL (no object URL to revoke) and cached briefly so the header and the dashboard
// do not each download it again on every navigation.
const CACHE_MS = 30_000
let cached: { url: string | null; at: number } | null = null
let inflight: Promise<string | null> | null = null

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function loadPhoto(): Promise<string | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.url)
  if (inflight) return inflight
  inflight = partnerService
    .getProfilePhotoBlob()
    .then(blobToDataUrl)
    .catch(() => null)
    .then((url) => {
      cached = { url, at: Date.now() }
      return url
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

interface PartnerAvatarProps {
  /** Pass false when the profile is known to have no photo, to skip the request. */
  hasPhoto?: boolean
  name: string
  className?: string
  /** Shown when there is no photo (or it cannot be loaded). */
  children: ReactNode
}

/** Round avatar showing the partner's profile photo, falling back to `children` (e.g. initials). */
function PartnerAvatar({ hasPhoto, name, className = '', children }: PartnerAvatarProps) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (hasPhoto === false) {
      setUrl(null)
      return undefined
    }
    let cancelled = false
    void loadPhoto().then((next) => {
      if (!cancelled) setUrl(next)
    })
    return () => {
      cancelled = true
    }
  }, [hasPhoto])

  return (
    <span className={`relative grid place-items-center overflow-hidden rounded-full ${className}`}>
      {url ? <img src={url} alt={`${name} profile photo`} className="h-full w-full object-cover" /> : children}
    </span>
  )
}

export default PartnerAvatar
