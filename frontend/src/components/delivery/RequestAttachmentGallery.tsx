import { useEffect, useState } from 'react'
import { deliveryService } from '../../services/deliveryService'
import type { RequestAttachment } from '../../types/delivery'

interface RequestAttachmentGalleryProps {
  requestId: number
  attachments: RequestAttachment[]
  className?: string
}

interface Preview {
  kind: 'image' | 'pdf'
  url: string
  name: string
}

interface TileProps {
  requestId: number
  attachment: RequestAttachment
  onOpen: (preview: Preview) => void
}

function isImageAttachment(attachment: RequestAttachment): boolean {
  return attachment.mime_type.startsWith('image/')
}

function ImageAttachmentTile({ requestId, attachment, onOpen }: TileProps) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    setUrl(null)
    setFailed(false)
    deliveryService
      .requestAttachmentBlob(requestId, attachment.id)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [requestId, attachment.id])

  const base = 'h-24 w-24 overflow-hidden rounded-xl border border-[#EFE5DA] bg-[#FAF7F3] sm:h-28 sm:w-28'

  if (failed) {
    return (
      <div className={`${base} grid place-items-center px-2 text-center text-[11px] text-slate-500`}>
        Image unavailable
      </div>
    )
  }
  if (!url) {
    return <div className={`${base} animate-pulse`} aria-label={`Loading ${attachment.file_name}`} />
  }
  return (
    <button
      type="button"
      onClick={() => onOpen({ kind: 'image', url, name: attachment.file_name })}
      className={`${base} cursor-zoom-in transition hover:border-[#F25C05] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/15`}
      aria-label={`Open image ${attachment.file_name}`}
    >
      <img src={url} alt={attachment.file_name} className="h-full w-full object-cover" />
    </button>
  )
}

function PdfAttachmentTile({ requestId, attachment, onOpen }: TileProps) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function openPdf() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await deliveryService.requestAttachmentBlob(requestId, attachment.id)
      onOpen({ kind: 'pdf', url: URL.createObjectURL(blob), name: attachment.file_name })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void openPdf()}
      disabled={busy}
      className={`flex h-24 w-24 flex-col justify-between rounded-xl border border-[#EFE5DA] bg-[#FAF7F3] p-2.5 text-left transition hover:border-[#F25C05] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/15 disabled:cursor-wait disabled:opacity-70 sm:h-28 sm:w-28 ${
        failed ? 'border-rose-300' : ''
      }`}
      aria-label={`Open PDF ${attachment.file_name}`}
      title={attachment.file_name}
    >
      <span className="inline-flex w-fit rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-rose-700">
        PDF
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-slate-800">{attachment.file_name}</span>
        <span className={`mt-0.5 block text-[10px] ${failed ? 'text-rose-700' : 'text-slate-500'}`}>
          {busy ? 'Loading…' : failed ? 'Could not load' : 'Tap to view'}
        </span>
      </span>
    </button>
  )
}

/** Customer-supplied request attachments; bytes load through the authenticated API. */
function RequestAttachmentGallery({ requestId, attachments, className = '' }: RequestAttachmentGalleryProps) {
  const [preview, setPreview] = useState<Preview | null>(null)

  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  useEffect(() => {
    return () => {
      if (preview?.kind === 'pdf') URL.revokeObjectURL(preview.url)
    }
  }, [preview])

  if (!attachments.length) return null

  return (
    <>
      <div className={`mt-4 ${className}`}>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Attachments <span className="font-normal normal-case text-slate-400">({attachments.length})</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {attachments.map((attachment) =>
            isImageAttachment(attachment) ? (
              <ImageAttachmentTile
                key={attachment.id}
                requestId={requestId}
                attachment={attachment}
                onOpen={setPreview}
              />
            ) : (
              <PdfAttachmentTile
                key={attachment.id}
                requestId={requestId}
                attachment={attachment}
                onOpen={setPreview}
              />
            ),
          )}
        </div>
      </div>

      {preview && preview.kind === 'image' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${preview.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
          onClick={() => setPreview(null)}
        >
          <button
            type="button"
            autoFocus
            onClick={() => setPreview(null)}
            className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-sm font-bold text-slate-900 hover:bg-white focus:outline-none focus:ring-4 focus:ring-white/40"
            aria-label="Close attachment preview"
          >
            Close
          </button>
          <img
            src={preview.url}
            alt={preview.name}
            className="max-h-[85vh] max-w-full rounded-xl object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

      {preview && preview.kind === 'pdf' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${preview.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <p className="min-w-0 truncate text-sm font-bold text-slate-900">{preview.name}</p>
              <div className="flex items-center gap-2">
                <a
                  href={preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl border border-[#EFE5DA] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                >
                  Open in new tab
                </a>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setPreview(null)}
                  className="rounded-xl bg-[#F25C05] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                >
                  Close
                </button>
              </div>
            </div>
            <iframe
              src={preview.url}
              title={preview.name}
              className="min-h-0 flex-1 rounded-xl border border-[#EFE5DA] bg-[#FAF7F3]"
            />
          </div>
        </div>
      )}
    </>
  )
}

export default RequestAttachmentGallery
