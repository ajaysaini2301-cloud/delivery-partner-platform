import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import { partnerService } from '../../services/partnerService'
import type { KycStatus, PartnerKycResponse, PartnerOutletContext } from '../../types/partner'
import {
  APPROVAL_STATUS_LABELS,
  APPROVAL_STATUS_STYLES,
  DOCUMENT_TYPE_LABELS,
  PROFILE_FIELD_LABELS,
  formatDateTime,
  partnerErrorMessage,
} from '../../utils/partnerPresentation'

type StepState = 'complete' | 'current' | 'pending' | 'attention' | 'danger'

const STEP_MARKER_STYLES: Record<StepState, string> = {
  complete: 'bg-emerald-100 text-emerald-800',
  current: 'bg-indigo-100 text-indigo-800',
  pending: 'bg-slate-100 text-slate-500',
  attention: 'bg-orange-100 text-orange-800',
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
    return 'Your KYC is approved. Return to your account if you need to switch your active role to Delivery Partner.'
  }
  if (data.status === 'rejected') {
    return 'This decision is final. Contact support if you believe it needs correction.'
  }
  if (data.status === 'resubmission_required') {
    return 'Upload the requested replacement documents in KYC documents, then resubmit for review.'
  }
  if (data.status === 'submitted' || data.status === 'under_review') {
    return 'No action is needed right now. Refresh this page later to see review updates.'
  }
  if (!data.profile_complete) {
    return 'Complete your partner profile and upload a profile photo to prepare for KYC submission.'
  }
  if (data.outstanding_document_types.length > 0) {
    return 'Upload or replace the outstanding documents in KYC documents.'
  }
  return 'Review your details and submit KYC for review from the KYC documents page.'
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

function KycStatusPage() {
  const { onLoggedOut } = useOutletContext<PartnerOutletContext>()
  const [data, setData] = useState<PartnerKycResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    partnerService
      .getKyc()
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onLoggedOut('Your session has expired. Please log in again.', true)
          return
        }
        setError(partnerErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Partner onboarding</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">KYC status</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Track your verification progress, reviewer updates and next steps.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => setReloadKey((current) => current + 1)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? 'Refreshing…' : 'Refresh status'}
          </button>
          <Link
            to="/partner/kyc"
            className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            KYC documents
          </Link>
        </div>
      </div>

      {loading && !data && <LoadingCard label="Loading your KYC status…" />}

      {!loading && error && !data && (
        <ErrorCard message={error} onRetry={() => setReloadKey((current) => current + 1)} />
      )}

      {data && (
        <>
          {error && <ErrorCard message={error} onRetry={() => setReloadKey((current) => current + 1)} />}

          <section
            aria-labelledby="current-kyc-status-title"
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2
                  id="current-kyc-status-title"
                  className="text-xs font-semibold uppercase tracking-wide text-slate-500"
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
              {data.submitted_at && (
                <div className="text-right text-sm">
                  <p className="text-xs text-slate-500">Last submitted</p>
                  <p className="mt-0.5 font-medium text-slate-800">{formatDateTime(data.submitted_at)}</p>
                </div>
              )}
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-6">
              {data.latest_review && (
                <section
                  aria-labelledby="latest-review-title"
                  className={`rounded-2xl border p-5 ${
                    data.latest_review.to_status === 'resubmission_required'
                      ? 'border-orange-300 bg-orange-50'
                      : 'border-slate-200 bg-white shadow-sm'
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
                      <Link
                        to="/partner/kyc"
                        className="mt-4 inline-flex rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
                      >
                        Replace requested documents
                      </Link>
                    )}
                </section>
              )}

              <section
                aria-labelledby="kyc-progress-title"
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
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
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="kyc-documents-summary-title" className="font-semibold text-slate-900">
                    Required documents
                  </h2>
                  <Link
                    to="/partner/kyc"
                    className="text-sm font-semibold text-indigo-700 hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    Manage documents
                  </Link>
                </div>
                <ul className="mt-4 divide-y divide-slate-100">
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
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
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
                className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5"
              >
                <h2 id="next-steps-title" className="font-semibold text-slate-900">
                  Next steps
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">{nextStepText(data)}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {!data.profile_complete && (
                    <Link
                      to="/partner/profile"
                      className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
                    >
                      Open profile
                    </Link>
                  )}
                  <Link
                    to="/partner/kyc"
                    className={`rounded-xl px-4 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      !data.profile_complete
                        ? 'border border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50'
                        : 'bg-indigo-700 text-white hover:bg-indigo-800 focus:ring-4 focus:ring-indigo-200'
                    }`}
                  >
                    {data.can_submit ? 'Submit KYC' : 'Open KYC documents'}
                  </Link>
                  {data.status === 'approved' && (
                    <Link
                      to="/"
                      className="rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      Account & role
                    </Link>
                  )}
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default KycStatusPage
