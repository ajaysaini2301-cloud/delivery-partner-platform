import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import {
  normalizeDocumentNumber,
  validateDocumentNumber,
  validateKycFile,
} from '../../schemas/partnerValidation'
import type { KycDocumentUploadInput } from '../../services/partnerService'
import type { DocumentType, KycDocument, UploadProgress } from '../../types/partner'
import {
  DOCUMENT_TYPE_DESCRIPTIONS,
  DOCUMENT_TYPE_LABELS,
  fileTypeLabel,
  formatBytes,
  formatDateTime,
  partnerErrorMessage,
} from '../../utils/partnerPresentation'
import UploadProgressBar from './UploadProgressBar'

interface DocumentUploadCardProps {
  documentType: DocumentType
  required: boolean
  document?: KycDocument
  canUpload: boolean
  lockedMessage: string
  downloading: boolean
  onUpload: (
    input: KycDocumentUploadInput,
    onProgress: (progress: UploadProgress) => void,
  ) => Promise<void>
  onDownload: (document: KycDocument) => Promise<void>
  onSessionExpired: () => void
}

function DocumentUploadCard({
  documentType,
  required,
  document,
  canUpload,
  lockedMessage,
  downloading,
  onUpload,
  onDownload,
  onSessionExpired,
}: DocumentUploadCardProps) {
  const needsNumber = documentType !== 'address_proof'
  const needsReplacement = document?.needs_replacement ?? false
  const [number, setNumber] = useState('')
  const [numberError, setNumberError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [success, setSuccess] = useState('')
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [fileInputKey, setFileInputKey] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleNumberChange(value: string) {
    if (documentType === 'aadhaar') {
      setNumber(value.replace(/[^0-9\s-]/g, '').slice(0, 14))
    } else {
      setNumber(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))
    }
    setNumberError('')
    setUploadError('')
    setSuccess('')
  }

  function handleFileChange(selected: File | null) {
    setFile(selected)
    setUploadError('')
    setSuccess('')
    if (!selected) {
      setFileError('Choose a file to upload.')
      return
    }
    setFileError(validateKycFile(selected) ?? '')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploading) return
    setUploadError('')
    setSuccess('')

    let invalid = false
    if (needsNumber) {
      const numberValidation = validateDocumentNumber(documentType, number)
      setNumberError(numberValidation ?? '')
      if (numberValidation) invalid = true
    } else {
      setNumberError('')
    }

    let fileValidation: string | undefined
    if (!file) fileValidation = 'Choose a file to upload.'
    else fileValidation = validateKycFile(file)
    setFileError(fileValidation ?? '')
    if (fileValidation) invalid = true
    if (invalid || !file) return

    setUploading(true)
    setProgress({ loaded: 0, total: null, percent: null })
    try {
      await onUpload(
        {
          documentType,
          documentNumber: needsNumber ? normalizeDocumentNumber(documentType, number) : '',
          file,
        },
        setProgress,
      )
      setSuccess(needsReplacement ? 'Replacement uploaded successfully.' : 'Document uploaded successfully.')
      setNumber('')
      setNumberError('')
      setFile(null)
      setFileError('')
      setFileInputKey((current) => current + 1)
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onSessionExpired()
        return
      }
      const message = partnerErrorMessage(apiError.message)
      if (apiError.message === 'invalid_document_number' || apiError.message === 'document_number_not_supported') {
        setNumberError(message)
      } else if (
        apiError.message === 'unsupported_file_type' ||
        apiError.message === 'invalid_file_content' ||
        apiError.message === 'file_too_large'
      ) {
        setFileError(message)
      } else {
        setUploadError(message)
      }
    } finally {
      setUploading(false)
      setProgress(null)
    }
  }

  return (
    <section
      aria-labelledby={`document-title-${documentType}`}
      className={`rounded-2xl border p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] ${
        needsReplacement ? 'border-orange-300 bg-[#FFF8F1]' : 'border-[#F1E8DF] bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`document-title-${documentType}`} className="text-lg font-semibold text-slate-900">
              {DOCUMENT_TYPE_LABELS[documentType]}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                required ? 'bg-[#FFF1E4] text-[#C2410C]' : 'bg-stone-100 text-stone-600'
              }`}
            >
              {required ? 'Required' : 'Optional'}
            </span>
          </div>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            {DOCUMENT_TYPE_DESCRIPTIONS[documentType]}
          </p>
        </div>
        {needsReplacement && (
          <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
            Replacement requested
          </span>
        )}
      </div>

      {document ? (
        <div className="mt-4 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">
                Current upload · version {document.version}
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {fileTypeLabel(document.mime_type)} · {formatBytes(document.file_size_bytes)} · Uploaded{' '}
                {formatDateTime(document.uploaded_at)}
              </p>
              {document.has_document_number && (
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Document number stored as a one-way hash only.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void onDownload(document)}
              disabled={downloading}
              className="rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {downloading ? 'Preparing…' : 'Download file'}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-[#EFE5DA] bg-[#FAF7F3] px-4 py-3 text-sm text-slate-500">
          {required ? 'No document uploaded yet.' : 'No optional document uploaded.'}
        </p>
      )}

      {canUpload ? (
        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4 border-t border-[#F3ECE5] pt-4">
          {needsNumber && (
            <div>
              <label
                htmlFor={`document-number-${documentType}`}
                className="text-sm font-medium text-slate-700"
              >
                {documentType === 'aadhaar' ? 'Aadhaar number' : 'PAN number'}
              </label>
              <input
                id={`document-number-${documentType}`}
                name={`document_number_${documentType}`}
                type="text"
                value={number}
                onChange={(event) => handleNumberChange(event.target.value)}
                disabled={uploading}
                autoComplete="off"
                spellCheck={false}
                inputMode={documentType === 'aadhaar' ? 'numeric' : 'text'}
                placeholder={documentType === 'aadhaar' ? '12-digit Aadhaar number' : 'ABCDE1234F'}
                aria-invalid={Boolean(numberError)}
                aria-describedby={
                  numberError
                    ? `document-number-error-${documentType}`
                    : `document-number-hint-${documentType}`
                }
                className={`mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15 disabled:bg-[#FAF7F3] ${
                  numberError ? 'border-rose-400' : 'border-[#EFE5DA]'
                }`}
              />
              {numberError ? (
                <p
                  id={`document-number-error-${documentType}`}
                  role="alert"
                  className="mt-1 text-xs text-rose-700"
                >
                  {numberError}
                </p>
              ) : (
                <p id={`document-number-hint-${documentType}`} className="mt-1 text-xs leading-5 text-slate-500">
                  {documentType === 'aadhaar'
                    ? 'Spaces and hyphens are ignored. Only a keyed hash is stored; the number is never returned.'
                    : 'Format ABCDE1234F. Only a keyed hash is stored; the number is never returned.'}
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor={`document-file-${documentType}`} className="text-sm font-medium text-slate-700">
              {document ? 'Upload a new file' : 'Choose document file'}
            </label>
            <input
              key={fileInputKey}
              ref={fileInputRef}
              id={`document-file-${documentType}`}
              name={`document_${documentType}`}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              disabled={uploading}
              onChange={(event) => handleFileChange(event.target.files?.[0] ?? null)}
              aria-invalid={Boolean(fileError)}
              aria-describedby={fileError ? `document-file-error-${documentType}` : `document-file-hint-${documentType}`}
              className={`mt-1.5 block w-full cursor-pointer rounded-xl border bg-white text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-l-xl file:border-0 file:border-r file:border-solid file:border-[#F1E8DF] file:bg-[#FFF8F1] file:px-3.5 file:py-2.5 file:text-sm file:font-semibold file:text-[#9A3412] hover:file:bg-[#FFF1E4] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                fileError ? 'border-rose-400' : 'border-[#EFE5DA]'
              }`}
            />
            <p id={`document-file-hint-${documentType}`} className="mt-1 text-xs text-slate-500">
              PDF, JPEG or PNG · maximum 5 MB. File content is verified by the server.
            </p>
            {file && (
              <p className="mt-1 text-xs text-slate-600">
                Selected: <span className="font-medium">{file.name}</span> ({formatBytes(file.size)})
              </p>
            )}
            {fileError && (
              <p id={`document-file-error-${documentType}`} role="alert" className="mt-1 text-xs text-rose-700">
                {fileError}
              </p>
            )}
          </div>

          {uploadError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800">
              {uploadError}
            </div>
          )}
          {success && (
            <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">
              {success}
            </div>
          )}
          {uploading && <UploadProgressBar progress={progress} label="Uploading document…" />}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={uploading}
              className="inline-flex items-center rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading
                ? 'Uploading…'
                : document
                  ? needsReplacement
                    ? 'Upload replacement'
                    : 'Replace document'
                  : 'Upload document'}
            </button>
            {document && (
              <p className="max-w-md text-xs leading-5 text-slate-500">
                Replacing keeps the previous version in your private history; the newest upload becomes current.
              </p>
            )}
          </div>
        </form>
      ) : (
        <div className="mt-4 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-4 py-3 text-sm leading-6 text-slate-600">
          {lockedMessage}
        </div>
      )}
    </section>
  )
}

export default DocumentUploadCard
