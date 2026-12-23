import { useEffect, useState } from 'react'
import { getApiError } from '../../api'
import { adminService } from '../../services/adminService'
import type { AdminKycDocument } from '../../types/admin'
import { adminErrorMessage } from '../../utils/adminPresentation'
import {
  DOCUMENT_TYPE_LABELS,
  fileExtensionForMime,
  fileTypeLabel,
  formatBytes,
  formatDateTime,
} from '../../utils/partnerPresentation'

interface AdminDocumentListProps {
  userId: number
  documents: AdminKycDocument[]
  onSessionExpired: () => void
}

type DocumentAction = 'preview' | 'download'

interface PreviewState {
  url: string
  mimeType: string
  title: string
  filename: string
}

function documentFilename(doc: AdminKycDocument): string {
  return `${doc.document_type}-${doc.id}-v${doc.version}${fileExtensionForMime(doc.mime_type)}`
}

function AdminDocumentList({ userId, documents, onSessionExpired }: AdminDocumentListProps) {
  const [busy, setBusy] = useState<{ id: number; action: DocumentAction } | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<PreviewState | null>(null)

  useEffect(() => {
    if (!preview) return
    const url = preview.url
    return () => URL.revokeObjectURL(url)
  }, [preview])

  useEffect(() => {
    if (!preview) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [preview])

  async function handleDownload(doc: AdminKycDocument) {
    if (busy) return
    setBusy({ id: doc.id, action: 'download' })
    setError('')
    let url: string | null = null
    try {
      const blob = await adminService.getDocumentBlob(userId, doc.id)
      url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = documentFilename(doc)
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onSessionExpired()
        return
      }
      setError(adminErrorMessage(apiError.message))
    } finally {
      if (url) {
        const urlToRevoke = url
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000)
      }
      setBusy(null)
    }
  }

  async function handlePreview(doc: AdminKycDocument) {
    if (busy) return
    setBusy({ id: doc.id, action: 'preview' })
    setError('')
    try {
      const blob = await adminService.getDocumentBlob(userId, doc.id)
      setPreview({
        url: URL.createObjectURL(blob),
        mimeType: doc.mime_type,
        title: `${DOCUMENT_TYPE_LABELS[doc.document_type]} · version ${doc.version}`,
        filename: documentFilename(doc),
      })
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onSessionExpired()
        return
      }
      setError(adminErrorMessage(apiError.message))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900">KYC documents</h2>
      <p className="mt-1 text-sm leading-6 text-slate-500">
        Current documents only. Files are private and loaded through authenticated Admin requests.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {documents.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
          No KYC documents have been uploaded yet.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {documents.map((doc) => {
            const isPreviewing = busy?.id === doc.id && busy.action === 'preview'
            const isDownloading = busy?.id === doc.id && busy.action === 'download'
            return (
              <li key={doc.id} className="rounded-2xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {DOCUMENT_TYPE_LABELS[doc.document_type]}
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                        v{doc.version}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                        {fileTypeLabel(doc.mime_type)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-500">
                      {formatBytes(doc.file_size_bytes)} · Uploaded {formatDateTime(doc.uploaded_at)} ·{' '}
                      {doc.has_document_number
                        ? 'Document number stored as a secure hash'
                        : 'No document number required'}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handlePreview(doc)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isPreviewing ? 'Opening…' : 'Preview'}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleDownload(doc)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isDownloading ? 'Downloading…' : 'Download'}
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${preview.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null)
          }}
        >
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">{preview.title}</h3>
              <div className="flex items-center gap-2">
                <a
                  href={preview.url}
                  download={preview.filename}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100">
              {preview.mimeType === 'application/pdf' ? (
                <iframe title={preview.title} src={preview.url} className="h-full w-full" />
              ) : (
                <div className="flex h-full items-center justify-center p-4">
                  <img
                    src={preview.url}
                    alt={preview.title}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default AdminDocumentList
