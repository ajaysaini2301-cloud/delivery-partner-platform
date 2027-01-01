import { Link } from 'react-router-dom'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import type { KycStatus, PartnerKycResponse } from '../../types/partner'
import {
  APPROVAL_STATUS_LABELS,
  APPROVAL_STATUS_STYLES,
  DOCUMENT_TYPE_LABELS,
  PROFILE_FIELD_LABELS,
  formatDateTime,
} from '../../utils/partnerPresentation'

type StepState = 'complete' | 'current' | 'pending' | 'attention' | 'danger'

const STEP_MARKER_STYLES: Record<StepState, string> = {
  complete: 'bg-emerald-100 text-emerald-800',
  current: 'bg-[#FFF1E4] text-[#C2410C]',
  pending: 'bg-stone-100 text-stone-500',
  attention: 'bg-amber-100 text-amber-800',
  danger: 'bg-rose-100 text-rose-800',
}

function stepMarker(state: StepState): string {
  switch (state) {
    case 'complete':
      return '✓'
    case 'attention':
      return '!'
    case 'danger':
      return '×'
    default:
      return '•'
  }
}

function statusSummary(status: KycStatus): string {
  switch (status) {
    case 'not_submitted':
      return 'No KYC documents have been submitted yet.'
    case 'draft':
      return 'Your documents are saved as a draft. Upload everything required and submit when ready.'
    case 'submitted':
      return 'Your KYC application is submitted and waiting for an administrator to begin review.'
    case 'under_review':
      return 'An administrator is reviewing your KYC application.'
    case 'approved':
      return 'Your KYC is approved and your partner profile is verified.'
    case 'rejected':
      return 'Your KYC application was rejected. This decision is final and the profile is read-only.'
    case 'resubmission_required':
      return 'An administrator has requested changes. Replace the highlighted documents and resubmit for review.'
    default:
      return ''
  }
}

function nextStepText(data: PartnerKycResponse): string {
  if (data.status === 'approved') {
    return 'Your KYC is approved. Open the Profile tab to switch your active role to Delivery Partner and start accepting deliveries. You can review or update your service in My Service.'
  }
  if (data.status === 'rejected') {
    return 'This decision is final. Contact support if you believe it needs correction.'
  }
  if (data.status === 'resubmission_required') {
    return 'Open KYC documents, upload the requested replacement documents, then resubmit for review.'
  }
  if (data.status === 'submitted' || data.status === 'under_review') {
    return 'No action is needed on KYC right now. You can add or update your service in My Service — the admin reviews KYC and service together, and approving the application approves both. Updates appear here when the review status changes.'
  }
  if (!data.profile_complete) {
    return 'Complete your partner profile and upload a profile photo to prepare for KYC submission.'
  }
  if (data.outstanding_document_types.length > 0) {
    return 'Open KYC documents and upload or replace the outstanding documents.'
  }
  return 'Review your details and submit KYC for review from KYC documents.'
}

interface StepItemProps {
  title: string
  description: string
  state: StepState
}

function StepItem({ title, description, state }: StepItemProps) {
  const active = state === 'current' || state === 'attention' || state === 'danger'
  return (
    <li className="flex gap-3" aria-current={active ? 'step' : undefined}>
      <span
        aria-hidden="true"
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${STEP_MARKER_STYLES[state]}`}
      >
        {stepMarker(state)}
      </span>
      <div>
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
      </div>
    </li>
  )
}

interface PartnerKycStatusSectionProps {
  data: PartnerKycResponse
  refreshing: boolean
  onRefresh: () => void
  onOpenDocuments: () => void
  onOpenProfile: () => void
}

export function PartnerKycStatusSection({
  data,
  refreshing,
  onRefresh,
  onOpenDocuments,
  onOpenProfile,
}: PartnerKycStatusSectionProps) {
  return (
    <div className="space-y-6">
      <section
        aria-labelledby="current-kyc-status-title"
        className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              id="current-kyc-status-title"
              className="text-xs font-semibold uppercase tracking-wide text-[#C2410C]"
            >
              Current KYC status
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <KycStatusBadge status={data.status} />
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${APPROVAL_STATUS_STYLES[data.approval_status]}`}
              >
                {APPROVAL_STATUS_LABELS[data.approval_status]}
              </span>
            </div>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              {statusSummary(data.status)}
            </p>
          </div>
          <div className="text-right text-sm">
            {data.submitted_at && (
              <>
                <p className="text-xs text-slate-500">Last submitted</p>
                <p className="mt-0.5 font-medium text-slate-800">
                  {formatDateTime(data.submitted_at)}
                </p>
              </>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={onRefresh}
              className="mt-3 rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {refreshing ? 'Refreshing…' : 'Refresh status'}
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-6">
          {data.latest_review && (
            <section
              aria-labelledby="latest-review-title"
              className={`rounded-2xl border p-5 ${
                data.latest_review.to_status === 'resubmission_required'
                  ? 'border-orange-300 bg-[#FFF8F1]'
                  : 'border-[#F1E8DF] bg-white shadow-[0_4px_20px_rgba(120,72,30,0.05)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="latest-review-title" className="font-semibold text-slate-900">
                  Latest review update
                </h2>
                <span className="text-xs text-slate-500">
                  {formatDateTime(data.latest_review.created_at)}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <KycStatusBadge status={data.latest_review.from_status} />
                <span aria-hidden="true">→</span>
                <KycStatusBadge status={data.latest_review.to_status} />
              </div>
              {data.latest_review.reason && (
                <p className="mt-3 rounded-xl bg-white/70 px-4 py-3 text-sm leading-6 text-slate-800">
                  <span className="font-semibold">Reviewer note: </span>
                  {data.latest_review.reason}
                </p>
              )}
              {data.latest_review.required_document_types.length > 0 && (
                <p className="mt-3 text-sm leading-6 text-slate-800">
                  <span className="font-semibold">Documents to replace: </span>
                  {data.latest_review.required_document_types
                    .map((type) => DOCUMENT_TYPE_LABELS[type])
                    .join(', ')}
                </p>
              )}
              {data.latest_review.to_status === 'resubmission_required' &&
                data.status === 'resubmission_required' && (
                  <button
                    type="button"
                    onClick={onOpenDocuments}
                    className="mt-4 inline-flex rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                  >
                    Replace requested documents
                  </button>
                )}
            </section>
          )}

          <section
            aria-labelledby="kyc-progress-title"
            className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
          >
            <h2 id="kyc-progress-title" className="font-semibold text-slate-900">
              Verification progress
            </h2>
            <ol className="mt-4 space-y-4">
              <StepItem
                title="Profile and profile photo"
                description={
                  data.profile_complete
                    ? 'Profile details and profile photo are complete.'
                    : `Missing: ${
                        data.profile_missing_fields
                          .map((field) => PROFILE_FIELD_LABELS[field] ?? field)
                          .join(', ') || 'profile details'
                      }.`
                }
                state={data.profile_complete ? 'complete' : 'attention'}
              />
              <StepItem
                title="Required documents"
                description={
                  data.outstanding_document_types.length === 0
                    ? 'All required documents are uploaded and current.'
                    : `Waiting for: ${data.outstanding_document_types
                        .map((type) => DOCUMENT_TYPE_LABELS[type])
                        .join(', ')}.`
                }
                state={
                  data.outstanding_document_types.length === 0
                    ? 'complete'
                    : data.replacement_required_document_types.length > 0
                      ? 'attention'
                      : 'pending'
                }
              />
              <StepItem
                title="Submitted for review"
                description={
                  data.submitted_at
                    ? `Submitted on ${formatDateTime(data.submitted_at)}.`
                    : 'Not submitted yet.'
                }
                state={
                  data.submitted_at !== null ||
                  ['submitted', 'under_review', 'approved', 'rejected'].includes(data.status)
                    ? 'complete'
                    : 'pending'
                }
              />
              {data.status === 'approved' ? (
                <StepItem
                  title="KYC approved"
                  description="Your KYC is approved and your partner profile is verified."
                  state="complete"
                />
              ) : data.status === 'rejected' ? (
                <StepItem
                  title="KYC rejected"
                  description="This decision is final and the application is read-only."
                  state="danger"
                />
              ) : data.status === 'resubmission_required' ? (
                <StepItem
                  title="Changes requested"
                  description="Replace the requested documents and resubmit for review."
                  state="attention"
                />
              ) : data.status === 'under_review' ? (
                <StepItem
                  title="Under review"
                  description="An administrator is reviewing your KYC application."
                  state="current"
                />
              ) : data.status === 'submitted' ? (
                <StepItem
                  title="Waiting for review"
                  description="Your application is submitted and waiting for an administrator to begin review."
                  state="current"
                />
              ) : (
                <StepItem
                  title="Review decision"
                  description="Submit your KYC to start the review."
                  state="pending"
                />
              )}
            </ol>
          </section>
        </div>

        <div className="space-y-6">
          <section
            aria-labelledby="kyc-documents-summary-title"
            className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="kyc-documents-summary-title" className="font-semibold text-slate-900">
                Required documents
              </h2>
              <button
                type="button"
                onClick={onOpenDocuments}
                className="rounded-md text-sm font-semibold text-[#F25C05] hover:text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                Manage documents
              </button>
            </div>
            <ul className="mt-4 divide-y divide-[#F3ECE5]">
              {data.supported_document_types.map((documentType) => {
                const required = data.required_document_types.includes(documentType)
                const document = data.documents.find((item) => item.document_type === documentType)
                const outstanding = data.outstanding_document_types.includes(documentType)
                return (
                  <li
                    key={documentType}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        {DOCUMENT_TYPE_LABELS[documentType]}{' '}
                        <span className="ml-1 text-xs font-normal text-slate-500">
                          {required ? 'Required' : 'Optional'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-slate-500">
                        {document
                          ? `Version ${document.version} uploaded ${formatDateTime(document.uploaded_at)}`
                          : 'Not uploaded'}
                      </p>
                    </div>
                    {outstanding ? (
                      <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-800">
                        {document ? 'Replacement needed' : required ? 'Missing' : 'Needed'}
                      </span>
                    ) : document ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        Received
                      </span>
                    ) : (
                      <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-600">
                        Not provided
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          <section
            aria-labelledby="next-steps-title"
            className="rounded-2xl border border-orange-200 bg-[#FFF8F1] p-5"
          >
            <h2 id="next-steps-title" className="font-semibold text-slate-900">
              Next steps
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">{nextStepText(data)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {!data.profile_complete && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                >
                  Open profile
                </button>
              )}
              <button
                type="button"
                onClick={onOpenDocuments}
                className={`rounded-xl px-4 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
                  !data.profile_complete
                    ? 'border border-orange-200 bg-white text-[#C2410C] hover:bg-[#FFF1E4]'
                    : 'bg-[#F25C05] text-white hover:bg-[#DC5200] focus:ring-4 focus:ring-[#F25C05]/20'
                }`}
              >
                {data.can_submit ? 'Submit KYC' : 'Open KYC documents'}
              </button>
              {data.status === 'approved' && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                >
                  Profile & role activation
                </button>
              )}
              {['submitted', 'under_review', 'resubmission_required', 'approved'].includes(
                data.status,
              ) && (
                <Link
                  to="/partner/service"
                  className="rounded-xl border border-orange-200 bg-white px-4 py-2 text-sm font-semibold text-[#C2410C] hover:bg-[#FFF1E4] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
                >
                  Open My Service
                </Link>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
