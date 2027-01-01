import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import { adminService } from '../../services/adminService'
import type {
  AdminPartnerApplication,
  AdminReviewPayload,
  ReviewTargetStatus,
} from '../../types/admin'
import type { DocumentType } from '../../types/partner'
import { adminErrorMessage } from '../../utils/adminPresentation'
import { DOCUMENT_TYPE_LABELS, KYC_STATUS_LABELS } from '../../utils/partnerPresentation'

type DecisionAction = Exclude<ReviewTargetStatus, 'under_review'>

interface DecisionOption {
  value: DecisionAction
  title: string
  description: string
}

const DECISION_OPTIONS: DecisionOption[] = [
  {
    value: 'approved',
    title: 'Approve application',
    description:
      'Approves KYC and unlocks partner role activation. The partner can then switch to the partner role manually. Final decision.',
  },
  {
    value: 'rejected',
    title: 'Reject application',
    description:
      'Rejects the application. The partner cannot activate the partner role. Final decision.',
  },
  {
    value: 'resubmission_required',
    title: 'Request resubmission',
    description:
      'Asks the partner to replace selected documents and resubmit the application for review.',
  },
]

const ReviewStepStyles = {
  done: {
    box: 'border-emerald-200 bg-emerald-50',
    badge: 'bg-emerald-700 text-white',
    title: 'text-emerald-950',
    description: 'text-emerald-800',
  },
  current: {
    box: 'border-indigo-300 bg-indigo-50',
    badge: 'bg-indigo-700 text-white',
    title: 'text-indigo-950',
    description: 'text-indigo-800',
  },
  upcoming: {
    box: 'border-slate-200 bg-white',
    badge: 'bg-slate-100 text-slate-500',
    title: 'text-slate-700',
    description: 'text-slate-500',
  },
} as const

type ReviewStepState = keyof typeof ReviewStepStyles

interface AdminReviewPanelProps {
  application: AdminPartnerApplication
  onUpdated: (application: AdminPartnerApplication) => void
  onSessionExpired: () => void
}

function AdminReviewPanel({
  application,
  onUpdated,
  onSessionExpired,
}: AdminReviewPanelProps) {
  const currentStatus = application.kyc.status
  const allowed = application.allowed_review_targets
  const canStartReview = allowed.includes('under_review')
  const decisionTargets = allowed.filter(
    (target): target is DecisionAction => target !== 'under_review',
  )
  const pendingService =
    application.service?.approval_status === 'pending' ? application.service : null
  const visibleOptions: DecisionOption[] = DECISION_OPTIONS.filter((option) =>
    decisionTargets.includes(option.value),
  ).map((option) => {
    if (option.value !== 'approved') return option
    return {
      ...option,
      description: pendingService
        ? `Approves KYC and the partner's pending service "${pendingService.service_name}" together. Unlocks partner role activation and customer matching. Final decision.`
        : application.service
          ? 'Approves KYC and unlocks partner role activation. The existing service keeps its current status. Final decision.'
          : 'Approves KYC and unlocks partner role activation. No service is attached yet; any service added later is reviewed separately. Final decision.',
    }
  })
  const reviewStarted = ['under_review', 'approved', 'rejected', 'resubmission_required'].includes(
    currentStatus,
  )
  const decisionRecorded = ['approved', 'rejected', 'resubmission_required'].includes(currentStatus)
  const steps: { number: number; title: string; description: string; state: ReviewStepState }[] = [
    {
      number: 1,
      title: 'Start review',
      description: 'Move the submitted application to Under review.',
      state: reviewStarted ? 'done' : currentStatus === 'submitted' ? 'current' : 'upcoming',
    },
    {
      number: 2,
      title: 'Record decision',
      description: 'Approve, reject, or request a resubmission.',
      state: decisionRecorded ? 'done' : currentStatus === 'under_review' ? 'current' : 'upcoming',
    },
  ]

  const [action, setAction] = useState<DecisionAction | ''>('')
  const [reason, setReason] = useState('')
  const [requiredDocs, setRequiredDocs] = useState<DocumentType[]>([])
  const [confirmFinal, setConfirmFinal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setAction('')
    setReason('')
    setRequiredDocs([])
    setConfirmFinal(false)
    setActionError('')
  }, [application.user_id, currentStatus])

  useEffect(() => {
    setNotice('')
  }, [application.user_id])

  async function runReview(payload: AdminReviewPayload, successMessage: string) {
    if (submitting) return
    setSubmitting(true)
    setActionError('')
    setNotice('')
    try {
      const result = await adminService.reviewApplication(application.user_id, payload)
      onUpdated(result.application)
      setNotice(successMessage)
      setAction('')
      setReason('')
      setRequiredDocs([])
      setConfirmFinal(false)
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onSessionExpired()
        return
      }
      setActionError(adminErrorMessage(apiError.message))
    } finally {
      setSubmitting(false)
    }
  }

  function handleStartReview() {
    void runReview({ target_status: 'under_review' }, 'Application moved to Under review.')
  }

  function toggleRequiredDoc(doc: DocumentType) {
    setRequiredDocs((current) =>
      current.includes(doc) ? current.filter((item) => item !== doc) : [...current, doc],
    )
    setActionError('')
  }

  function handleDecisionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action) {
      setActionError('Choose a review decision.')
      return
    }
    const trimmedReason = reason.trim()
    if (trimmedReason.length > 1000) {
      setActionError('Reason must be 1000 characters or fewer.')
      return
    }
    if ((action === 'rejected' || action === 'resubmission_required') && !trimmedReason) {
      setActionError(
        action === 'rejected'
          ? 'Enter a reason for rejecting this application.'
          : 'Enter a reason for requesting a resubmission.',
      )
      return
    }
    if (action === 'resubmission_required' && requiredDocs.length === 0) {
      setActionError('Select at least one document type for resubmission.')
      return
    }
    if ((action === 'approved' || action === 'rejected') && !confirmFinal) {
      setActionError('Confirm that you understand this decision is final.')
      return
    }
    const payload: AdminReviewPayload = { target_status: action }
    if (trimmedReason) payload.reason = trimmedReason
    if (action === 'resubmission_required') {
      payload.required_document_types = requiredDocs
    }
    const successMessage =
      action === 'approved'
        ? pendingService
          ? `Application approved. KYC and "${pendingService.service_name}" are approved together; partner role activation is now unlocked.`
          : 'Application approved. Partner role activation is now unlocked.'
        : action === 'rejected'
          ? 'Application rejected. This decision is final.'
          : 'Resubmission requested. The partner can replace the selected documents.'
    void runReview(payload, successMessage)
  }

  const submitLabel =
    action === 'approved'
      ? pendingService
        ? 'Approve KYC & service'
        : 'Approve application'
      : action === 'rejected'
        ? 'Reject application'
        : action === 'resubmission_required'
          ? 'Request resubmission'
          : 'Submit decision'

  const submitClass =
    action === 'approved'
      ? 'bg-emerald-700 hover:bg-emerald-800 focus:ring-emerald-200'
      : action === 'rejected'
        ? 'bg-rose-700 hover:bg-rose-800 focus:ring-rose-200'
        : 'bg-indigo-700 hover:bg-indigo-800 focus:ring-indigo-200'

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Review actions</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Status changes are recorded against your Admin account in the append-only review
            history.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {KYC_STATUS_LABELS[currentStatus]}
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"
        >
          {notice}
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
        >
          {actionError}
        </div>
      )}

      <ol aria-label="Review steps" className="mt-4 grid gap-2 sm:grid-cols-2">
        {steps.map((step) => {
          const style = ReviewStepStyles[step.state]
          return (
            <li
              key={step.number}
              aria-current={step.state === 'current' ? 'step' : undefined}
              className={`flex gap-3 rounded-2xl border p-3 ${style.box}`}
            >
              <span
                aria-hidden="true"
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${style.badge}`}
              >
                {step.state === 'done' ? '✓' : step.number}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={`text-sm font-semibold ${style.title}`}>{step.title}</p>
                  <span className={`text-[10px] font-bold uppercase tracking-wide ${style.description}`}>
                    {step.state === 'done' ? 'Done' : step.state === 'current' ? 'Current' : 'Upcoming'}
                  </span>
                </div>
                <p className={`mt-0.5 text-xs leading-5 ${style.description}`}>{step.description}</p>
              </div>
            </li>
          )
        })}
      </ol>

      {pendingService && currentStatus !== 'approved' && currentStatus !== 'rejected' && (
        <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            Combined approval
          </p>
          <p className="mt-1 text-sm leading-6 text-indigo-950">
            Pending service: <span className="font-semibold">{pendingService.service_name}</span>.{' '}
            {decisionTargets.includes('approved')
              ? "Approving this application approves the partner's KYC and this service together."
              : 'This service will be approved together with KYC when the application is approved.'}
          </p>
        </div>
      )}

      {canStartReview && (
        <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">Step 1 of 2</p>
          <p className="mt-1 text-sm font-semibold text-sky-950">Start review</p>
          <p className="mt-1 text-sm leading-6 text-sky-900">
            This application is submitted and waiting for review. Start the review before recording
            a decision; decision options unlock at step 2.
          </p>
          <button
            type="button"
            disabled={submitting}
            onClick={handleStartReview}
            className="mt-3 inline-flex items-center rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Starting review…
              </>
            ) : (
              'Start review'
            )}
          </button>
        </div>
      )}

      {decisionTargets.length > 0 && (
        <form onSubmit={handleDecisionSubmit} noValidate className="mt-5 space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
              Step 2 of 2
            </p>
            <h3 className="mt-0.5 text-sm font-semibold text-slate-900">Record decision</h3>
          </div>
          <fieldset disabled={submitting}>
            <legend className="text-sm font-semibold text-slate-800">Decision</legend>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Approved and rejected decisions are final and cannot be reversed from this console.
            </p>
            <div className="mt-3 space-y-2.5">
              {visibleOptions.map((option) => {
                const selected = action === option.value
                return (
                  <label
                    key={option.value}
                    className={`flex cursor-pointer gap-3 rounded-2xl border p-3.5 transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="review_decision"
                      value={option.value}
                      checked={selected}
                      onChange={() => {
                        setAction(option.value)
                        setConfirmFinal(false)
                        setActionError('')
                        if (option.value !== 'resubmission_required') setRequiredDocs([])
                      }}
                      className="mt-1 accent-indigo-600"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-slate-900">
                        {option.title}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                        {option.description}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="review_reason" className="text-sm font-medium text-slate-700">
              {action === 'approved' ? 'Note (optional)' : 'Reason'}
            </label>
            <textarea
              id="review_reason"
              name="reason"
              rows={4}
              maxLength={1000}
              disabled={!action || submitting}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value)
                setActionError('')
              }}
              placeholder={
                !action
                  ? 'Choose a decision first.'
                  : action === 'approved'
                    ? 'Optional approval note for the audit record.'
                    : action === 'rejected'
                      ? 'Explain why this application is rejected.'
                      : 'Explain what the partner needs to replace before resubmitting.'
              }
              className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {action === 'rejected' || action === 'resubmission_required'
                  ? 'A reason is required for this decision.'
                  : action === 'approved'
                    ? 'Optional note for the audit record.'
                    : 'Choose a decision to add a note or reason.'}
              </span>
              <span aria-hidden="true">{reason.length}/1000</span>
            </div>
          </div>

          {action === 'resubmission_required' && (
            <fieldset disabled={submitting}>
              <legend className="text-sm font-medium text-slate-700">
                Documents to replace (at least one)
              </legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {application.kyc.supported_document_types.map((docType) => (
                  <label
                    key={docType}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 hover:border-slate-300"
                  >
                    <input
                      type="checkbox"
                      checked={requiredDocs.includes(docType)}
                      onChange={() => toggleRequiredDoc(docType)}
                      className="accent-indigo-600"
                    />
                    {DOCUMENT_TYPE_LABELS[docType]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {(action === 'approved' || action === 'rejected') && (
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
              <input
                type="checkbox"
                checked={confirmFinal}
                disabled={submitting}
                onChange={(event) => {
                  setConfirmFinal(event.target.checked)
                  setActionError('')
                }}
                className="mt-0.5 accent-amber-700"
              />
              <span>
                <span className="block font-semibold">This decision is final.</span>
                <span className="mt-0.5 block text-xs leading-5 text-amber-900/80">
                  Approved and rejected applications cannot currently be changed or revoked.
                </span>
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting || !action}
            className={`inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-sm transition focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto ${submitClass}`}
          >
            {submitting ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Saving review…
              </>
            ) : (
              submitLabel
            )}
          </button>
        </form>
      )}

      {allowed.length === 0 && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">
          {currentStatus === 'approved' || currentStatus === 'rejected'
            ? 'This application has a final decision. Approved and rejected applications cannot be changed or revoked yet.'
            : `No review action is available while the application is in ${KYC_STATUS_LABELS[currentStatus]} status. Actions become available after the partner submits KYC.`}
        </div>
      )}
    </section>
  )
}

export default AdminReviewPanel
