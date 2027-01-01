import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiError } from '../../api'
import DocumentUploadCard from '../../components/partner/DocumentUploadCard'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import { partnerService } from '../../services/partnerService'
import type { KycDocumentUploadInput } from '../../services/partnerService'
import type {
  KycDocument,
  PartnerKycResponse,
  PartnerOutletContext,
  UploadProgress,
} from '../../types/partner'
import {
  DOCUMENT_TYPE_LABELS,
  KYC_STATUS_LABELS,
  PROFILE_FIELD_LABELS,
  fileExtensionForMime,
  partnerErrorMessage,
} from '../../utils/partnerPresentation'

interface PartnerKycSectionProps {
  data: PartnerKycResponse
  onDataChange: (data: PartnerKycResponse) => void
  onOpenStatus: () => void
  onOpenProfile: (edit: boolean) => void
  onLoggedOut: PartnerOutletContext['onLoggedOut']
}

export function PartnerKycSection({
  data,
  onDataChange,
  onOpenStatus,
  onOpenProfile,
  onLoggedOut,
}: PartnerKycSectionProps) {
  const [submitBusy, setSubmitBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')
  const [confirmingSubmit, setConfirmingSubmit] = useState(false)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [downloadError, setDownloadError] = useState('')

  async function handleUpload(
    input: KycDocumentUploadInput,
    onProgress: (progress: UploadProgress) => void,
  ) {
    const updated = await partnerService.uploadKycDocument(input, onProgress)
    onDataChange(updated)
    setSubmitError('')
    setSubmitSuccess('')
    setDownloadError('')
    setConfirmingSubmit(false)
  }

  async function handleDownload(selected: KycDocument) {
    if (downloadingId !== null) return
    setDownloadingId(selected.id)
    setDownloadError('')
    try {
      const blob = await partnerService.getKycDocumentBlob(selected.id)
      const url = URL.createObjectURL(blob)
      const link = window.document.createElement('a')
      link.href = url
      link.download = `${selected.document_type}-${selected.id}-v${selected.version}${fileExtensionForMime(selected.mime_type)}`
      window.document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setDownloadError(partnerErrorMessage(apiError.message))
    } finally {
      setDownloadingId(null)
    }
  }

  async function handleSubmit() {
    if (!data.can_submit || submitBusy) return
    setSubmitBusy(true)
    setSubmitError('')
    setSubmitSuccess('')
    try {
      const updated = await partnerService.submitKyc()
      onDataChange(updated)
      setSubmitSuccess(
        'KYC submitted for review. Your profile and documents are now locked while the application is reviewed. You can add or update your service in My Service; the admin reviews KYC and service together.',
      )
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setSubmitError(partnerErrorMessage(apiError.message))
    } finally {
      setSubmitBusy(false)
      setConfirmingSubmit(false)
    }
  }

  const lockedMessage = data.profile_required
    ? 'Save your partner profile details before uploading documents.'
    : data.status === 'rejected'
      ? 'This KYC decision is final. Documents can no longer be changed.'
      : `Uploads are locked while KYC status is ${KYC_STATUS_LABELS[data.status]}.`

  const locked =
    !data.can_upload &&
    !data.profile_required &&
    ['submitted', 'under_review', 'approved', 'rejected'].includes(data.status)

  return (
    <div className="space-y-6">
      {submitSuccess && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"
        >
          {submitSuccess}{' '}
          <button
            type="button"
            onClick={onOpenStatus}
            className="font-semibold underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            View KYC status
          </button>{' '}
          <Link
            to="/partner/service"
            className="font-semibold underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            Open My Service
          </Link>
        </div>
      )}
      {downloadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
        >
          {downloadError}
        </div>
      )}

      {!data.profile_complete && (
        <section
          aria-labelledby="profile-requirement-title"
          className={`rounded-2xl border p-5 ${
            data.profile_required ? 'border-amber-200 bg-amber-50' : 'border-orange-200 bg-orange-50'
          }`}
        >
          <h2 id="profile-requirement-title" className="font-semibold text-slate-900">
            {data.profile_required
              ? 'Complete your partner profile first'
              : 'Profile needs attention before submission'}
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-700">
            {data.profile_required
              ? 'Save your partner details before uploading KYC documents.'
              : 'You can upload documents now, but KYC submission requires a complete profile and profile photo.'}
          </p>
          {data.profile_missing_fields.length > 0 && (
            <p className="mt-2 text-sm leading-6 text-slate-700">
              <span className="font-semibold">Missing: </span>
              {data.profile_missing_fields
                .map((field) => PROFILE_FIELD_LABELS[field] ?? field)
                .join(', ')}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenProfile(data.profile_required)}
              className="rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              {data.profile_required ? 'Add profile details' : 'Open profile'}
            </button>
          </div>
        </section>
      )}

      {data.status === 'resubmission_required' && data.latest_review && (
        <section
          aria-labelledby="resubmission-title"
          className="rounded-2xl border border-orange-300 bg-orange-50 p-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="resubmission-title" className="font-semibold text-orange-950">
              Changes requested by the reviewer
            </h2>
            {data.replacement_required_document_types.length > 0 && (
              <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-800">
                Replace:{' '}
                {data.replacement_required_document_types
                  .map((type) => DOCUMENT_TYPE_LABELS[type])
                  .join(', ')}
              </span>
            )}
          </div>
          {data.latest_review.reason && (
            <p className="mt-2 text-sm leading-6 text-orange-950">
              <span className="font-semibold">Reviewer note: </span>
              {data.latest_review.reason}
            </p>
          )}
          <p className="mt-2 text-sm leading-6 text-orange-900">
            Upload replacements for the highlighted document types, then resubmit for review. Other
            current documents remain valid.
          </p>
        </section>
      )}

      {locked && (
        <section
          role="status"
          aria-labelledby="kyc-locked-title"
          className="rounded-2xl border border-[#F1E8DF] bg-white p-5 text-sm leading-6 text-slate-700 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <KycStatusBadge status={data.status} />
            <h2 id="kyc-locked-title" className="font-semibold text-slate-900">
              Profile and document changes are locked.
            </h2>
          </div>
          <p className="mt-2">
            {data.status === 'submitted'
              ? 'Your KYC application is waiting for an administrator to start the review.'
              : data.status === 'under_review'
                ? 'An administrator is reviewing your application. Check KYC status for updates.'
                : data.status === 'approved'
                  ? 'Your KYC is approved and your partner profile is verified. Switch your active role to Delivery Partner from the Profile tab to use partner operations.'
                  : 'This KYC decision is final and the application cannot be edited.'}
          </p>
          {['submitted', 'under_review'].includes(data.status) && (
            <p className="mt-2">
              You can add or update your service in My Service while KYC is under review. The admin
              reviews your KYC and service together, and approving the application approves both.{' '}
              <Link
                to="/partner/service"
                className="font-semibold text-[#C2410C] underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                Open My Service
              </Link>
            </p>
          )}
          {data.status === 'approved' && (
            <p className="mt-2">
              Manage your service details in My Service.{' '}
              <Link
                to="/partner/service"
                className="font-semibold text-[#C2410C] underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                Open My Service
              </Link>
            </p>
          )}
        </section>
      )}

      <section aria-label="KYC documents" className="space-y-5">
        {data.supported_document_types.map((documentType) => {
          const existing = data.documents.find((item) => item.document_type === documentType)
          return (
            <DocumentUploadCard
              key={documentType}
              documentType={documentType}
              required={data.required_document_types.includes(documentType)}
              document={existing}
              canUpload={data.can_upload}
              lockedMessage={lockedMessage}
              downloading={Boolean(existing && downloadingId === existing.id)}
              onUpload={handleUpload}
              onDownload={handleDownload}
              onSessionExpired={() =>
                onLoggedOut('Your session has expired. Please log in again.', true)
              }
            />
          )
        })}
      </section>

      <section
        aria-labelledby="submit-kyc-title"
        className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
      >
        <h2 id="submit-kyc-title" className="text-lg font-semibold text-slate-900">
          Submit KYC for review
        </h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          Submission locks profile and document edits until the review is completed. Make sure everything
          is correct before submitting.
        </p>

        <ul className="mt-4 space-y-2 text-sm">
          <li className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
                data.profile_complete
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {data.profile_complete ? '✓' : '!'}
            </span>
            <span className={data.profile_complete ? 'text-slate-700' : 'text-amber-900'}>
              {data.profile_complete
                ? 'Profile details and profile photo are complete.'
                : `Profile incomplete: ${
                    data.profile_missing_fields
                      .map((field) => PROFILE_FIELD_LABELS[field] ?? field)
                      .join(', ') || 'required fields missing'
                  }.`}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
                data.outstanding_document_types.length === 0
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {data.outstanding_document_types.length === 0 ? '✓' : '!'}
            </span>
            <span
              className={
                data.outstanding_document_types.length === 0 ? 'text-slate-700' : 'text-amber-900'
              }
            >
              {data.outstanding_document_types.length === 0
                ? 'All required documents are uploaded and current.'
                : `Outstanding documents: ${data.outstanding_document_types
                    .map((type) => DOCUMENT_TYPE_LABELS[type])
                    .join(', ')}.`}
            </span>
          </li>
        </ul>

        {submitError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
          >
            {submitError}
          </div>
        )}

        {data.can_submit ? (
          confirmingSubmit ? (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm leading-6 text-amber-950">
                Submit your KYC application now? You will not be able to edit your profile or documents
                while the application is reviewed.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitBusy}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitBusy && (
                    <span
                      aria-hidden="true"
                      className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                    />
                  )}
                  {submitBusy ? 'Submitting…' : 'Confirm and submit'}
                </button>
                <button
                  type="button"
                  disabled={submitBusy}
                  onClick={() => setConfirmingSubmit(false)}
                  className="rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmingSubmit(true)
                setSubmitError('')
              }}
              className="mt-5 inline-flex items-center rounded-xl bg-[#F25C05] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              Submit KYC for review
            </button>
          )
        ) : (
          !locked && (
            <p className="mt-4 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-4 py-3 text-sm leading-6 text-slate-600">
              {data.profile_required
                ? 'Complete your partner profile to enable document uploads and submission.'
                : 'Complete the checklist above to enable submission.'}
            </p>
          )
        )}
      </section>
    </div>
  )
}
