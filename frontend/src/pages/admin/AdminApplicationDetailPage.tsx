import { useEffect, useState } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import { getApiError } from '../../api'
import AdminDocumentList from '../../components/admin/AdminDocumentList'
import AdminPhotoPanel from '../../components/admin/AdminPhotoPanel'
import AdminReviewPanel from '../../components/admin/AdminReviewPanel'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import KycStatusBadge from '../../components/partner/KycStatusBadge'
import { adminService } from '../../services/adminService'
import type {
  AdminOutletContext,
  AdminPartnerApplication,
} from '../../types/admin'
import { adminErrorMessage } from '../../utils/adminPresentation'
import {
  APPROVAL_STATUS_LABELS,
  APPROVAL_STATUS_STYLES,
  DOCUMENT_TYPE_LABELS,
  GENDER_LABELS,
  KYC_STATUS_LABELS,
  formatDateOnly,
  formatDateTime,
} from '../../utils/partnerPresentation'

function parsePartnerId(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null
  return parsed
}

function isValidBackPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === '/admin/applications' || value.startsWith('/admin/applications?'))
  )
}

function AdminApplicationDetailPage() {
  const { partnerId } = useParams<{ partnerId: string }>()
  const location = useLocation()
  const { onSessionExpired } = useOutletContext<AdminOutletContext>()
  const validId = parsePartnerId(partnerId)

  const state = location.state as { from?: unknown } | null
  const backTo = isValidBackPath(state?.from) ? state.from : '/admin/applications'

  const [application, setApplication] = useState<AdminPartnerApplication | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (validId === null) {
      setApplication(null)
      setLoading(false)
      setNotFound(true)
      setLoadError('')
      return
    }
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    setLoadError('')
    adminService
      .getApplication(validId)
      .then(({ application: loaded }) => {
        if (!cancelled) setApplication(loaded)
      })
      .catch((failure) => {
        if (cancelled) return
        const apiError = getApiError(failure)
        if (apiError.status === 401) {
          onSessionExpired()
          return
        }
        if (apiError.status === 404) {
          setApplication(null)
          setNotFound(true)
          return
        }
        setApplication(null)
        setLoadError(adminErrorMessage(apiError.message))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [validId, reloadKey, onSessionExpired])

  function handleUpdated(updated: AdminPartnerApplication) {
    setApplication(updated)
  }

  const backLink = (
    <Link
      to={backTo}
      className="inline-flex rounded-lg text-sm font-semibold text-indigo-700 hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-500"
    >
      ← Back to applications
    </Link>
  )

  if (loading) {
    return (
      <div className="space-y-5">
        {backLink}
        <LoadingCard label="Loading partner application…" />
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="space-y-5">
        {backLink}
        <section className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Partner application not found
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
            This partner application does not exist or is no longer available.
          </p>
          <Link
            to={backTo}
            className="mt-5 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            Back to applications
          </Link>
        </section>
      </div>
    )
  }

  if (loadError || !application) {
    return (
      <div className="space-y-5">
        {backLink}
        <ErrorCard
          message={loadError || 'The application could not be loaded.'}
          onRetry={() => setReloadKey((current) => current + 1)}
        />
      </div>
    )
  }

  const { account, profile, kyc, reviews } = application
  const contactLine = [account.email, account.mobile].filter(Boolean).join(' · ')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {backLink}
        <button
          type="button"
          onClick={() => setReloadKey((current) => current + 1)}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          Refresh application
        </button>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              Partner application #{application.user_id}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              {account.full_name}
            </h1>
            {contactLine && (
              <p className="mt-1 break-all text-sm text-slate-500">{contactLine}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <KycStatusBadge status={kyc.status} />
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${APPROVAL_STATUS_STYLES[kyc.approval_status]}`}
            >
              {APPROVAL_STATUS_LABELS[kyc.approval_status]}
            </span>
          </div>
        </div>
        <dl className="mt-5 grid gap-3 border-t border-slate-100 pt-5 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Submitted
            </dt>
            <dd className="mt-1 text-slate-800">{formatDateTime(kyc.submitted_at)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Profile updated
            </dt>
            <dd className="mt-1 text-slate-800">{formatDateTime(application.updated_at)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Application created
            </dt>
            <dd className="mt-1 text-slate-800">{formatDateTime(application.created_at)}</dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="space-y-6">
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">Partner profile</h2>
            <div className="mt-5 grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto]">
              <dl className="grid content-start gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Full name
                  </dt>
                  <dd className="mt-1 text-slate-900">{account.full_name}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Date of birth
                  </dt>
                  <dd className="mt-1 text-slate-900">{formatDateOnly(profile.date_of_birth)}</dd>
                </div>
                {account.email && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Email
                    </dt>
                    <dd className="mt-1 break-all text-slate-900">{account.email}</dd>
                  </div>
                )}
                {account.mobile && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Mobile
                    </dt>
                    <dd className="mt-1 text-slate-900">{account.mobile}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Gender
                  </dt>
                  <dd className="mt-1 text-slate-900">{GENDER_LABELS[profile.gender]}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Pincode
                  </dt>
                  <dd className="mt-1 text-slate-900">{profile.pincode}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Address
                  </dt>
                  <dd className="mt-1 text-slate-900">{profile.address_line}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    City
                  </dt>
                  <dd className="mt-1 text-slate-900">{profile.city}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    State
                  </dt>
                  <dd className="mt-1 text-slate-900">{profile.state}</dd>
                </div>
              </dl>
              <AdminPhotoPanel
                userId={application.user_id}
                fullName={account.full_name}
                hasPhoto={profile.has_profile_photo}
                photoUpdatedAt={profile.profile_photo_updated_at}
                onSessionExpired={onSessionExpired}
              />
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <AdminDocumentList
              userId={application.user_id}
              documents={kyc.documents}
              onSessionExpired={onSessionExpired}
            />
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">Review history</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Append-only record of every status transition on this application.
            </p>
            {reviews.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
                No review actions have been recorded yet.
              </p>
            ) : (
              <ol className="mt-4 space-y-3">
                {reviews.map((review) => (
                  <li key={review.id} className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
                        <span>{KYC_STATUS_LABELS[review.from_status]}</span>
                        <span aria-hidden="true" className="text-slate-400">
                          →
                        </span>
                        <KycStatusBadge status={review.to_status} />
                      </div>
                      <span className="text-xs text-slate-500">
                        {formatDateTime(review.created_at)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-medium text-slate-500">
                      Recorded by {review.reviewer_full_name}
                    </p>
                    {review.required_document_types.length > 0 && (
                      <p className="mt-2 text-sm leading-6 text-slate-700">
                        <span className="font-medium">Documents requested:</span>{' '}
                        {review.required_document_types
                          .map((docType) => DOCUMENT_TYPE_LABELS[docType])
                          .join(', ')}
                      </p>
                    )}
                    {review.reason && (
                      <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700">
                        {review.reason}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <div>
          <AdminReviewPanel
            application={application}
            onUpdated={handleUpdated}
            onSessionExpired={onSessionExpired}
          />
        </div>
      </div>
    </div>
  )
}

export default AdminApplicationDetailPage
