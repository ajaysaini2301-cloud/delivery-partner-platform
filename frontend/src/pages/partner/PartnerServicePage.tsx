import { Link, useLocation } from 'react-router-dom'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { partnerServiceApi } from '../../services/catalogService'
import {
  SERVICE_STATUS_LABELS,
  deliveryErrorMessage,
  describePrice,
  formatDateTime,
} from '../../utils/deliveryPresentation'

const card = 'rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]'
const primary =
  'inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60'
const secondary =
  'inline-flex items-center gap-1.5 rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60'

const VEHICLE_LABELS: Record<string, string> = {
  bicycle: 'Bicycle',
  two_wheeler: 'Two-wheeler',
  three_wheeler: 'Three-wheeler',
  car: 'Car',
  van: 'Van',
  truck: 'Truck',
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-slate-900">{value}</dd>
    </div>
  )
}

function PartnerServicePage() {
  const location = useLocation()
  const locationState = location.state as { notice?: unknown } | null
  const notice = typeof locationState?.notice === 'string' ? locationState.notice : ''
  const { data, error, loading, reload } = usePolling(() => partnerServiceApi.get(), null)

  if (loading && !data) return <LoadingCard label="Loading your service…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
  if (!data) return null

  const service = data.service
  const status = service ? SERVICE_STATUS_LABELS[service.approval_status] : null
  const kycStatus = data.kyc_status
  const kycApproved = kycStatus === 'approved'
  const needsKycFirst = kycStatus === null || kycStatus === 'not_submitted' || kycStatus === 'draft'
  const kycRejected = kycStatus === 'rejected'
  const canManageService = !needsKycFirst && !kycRejected
  const vehicleLabel = service?.capabilities.vehicle_type
    ? VEHICLE_LABELS[service.capabilities.vehicle_type] ?? service.capabilities.vehicle_type
    : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#F25C05]">Partner workspace</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">My service</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Each partner can offer one service type at a time. Edit this service to switch types; reviewed
            changes need approval. Add it after submitting KYC so the admin can review KYC and service together.
          </p>
        </div>
        {canManageService ? (
          <Link to={service ? '/partner/service/edit' : '/partner/service/new'} className={primary}>
            {service ? 'Edit service' : 'Add service'}
            <CustomerIcon name="chevron-right" className="h-4 w-4" />
          </Link>
        ) : (
          <Link
            to={kycRejected ? '/partner/profile?tab=status' : '/partner/profile?tab=kyc'}
            className={primary}
          >
            {kycRejected ? 'View KYC status' : 'Complete KYC first'}
            <CustomerIcon name="chevron-right" className="h-4 w-4" />
          </Link>
        )}
      </div>

      {kycRejected ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-900">
          Your KYC application was rejected, so service changes are locked. Contact support if you
          believe this needs correction.{' '}
          <Link to="/partner/profile?tab=status" className="font-semibold underline underline-offset-2">
            Check KYC status
          </Link>
        </p>
      ) : needsKycFirst ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          Submit your KYC application first. Once KYC is submitted, you can add your service details
          here and the admin will review KYC and service together.{' '}
          <Link to="/partner/profile?tab=kyc" className="font-semibold underline underline-offset-2">
            Complete KYC
          </Link>
        </p>
      ) : !kycApproved ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          Your KYC and service are reviewed together.{' '}
          {service?.approval_status === 'pending'
            ? 'Your service is waiting for approval together with your KYC.'
            : service
              ? 'You can update your service while KYC is being reviewed.'
              : 'Add your service now so the admin can review both together.'}{' '}
          <Link to="/partner/profile?tab=status" className="font-semibold underline underline-offset-2">
            Check KYC status
          </Link>
        </p>
      ) : null}

      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">
          {notice}
        </p>
      )}

      {!service && (
        <section className={`${card} flex flex-col items-center justify-center gap-3 border-dashed bg-[#FFF9F4] px-4 py-12 text-center`}>
          <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm">
            <CustomerIcon name="wrench" className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {needsKycFirst
                ? 'Submit KYC to add your service'
                : kycRejected
                  ? 'Service changes are locked'
                  : 'No service added yet'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">
              {needsKycFirst
                ? 'Complete and submit your KYC application first. After submission, add your service here so admin can review KYC and service together.'
                : kycRejected
                  ? 'Your KYC application was rejected. Service details cannot be changed right now.'
                  : 'Add your service name, description, pricing and working area so customers can find and match with you.'}
            </p>
          </div>
          {canManageService ? (
            <Link to="/partner/service/new" className={`${primary} mt-1`}>
              Add your service
            </Link>
          ) : (
            <Link
              to={kycRejected ? '/partner/profile?tab=status' : '/partner/profile?tab=kyc'}
              className={`${primary} mt-1`}
            >
              {kycRejected ? 'View KYC status' : 'Complete KYC'}
            </Link>
          )}
        </section>
      )}

      {service && status && (
        <>
          <section aria-labelledby="service-details-title" className={card}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">Service details</p>
                <h2 id="service-details-title" className="mt-1 text-xl font-semibold text-slate-900">
                  {service.service_name}
                </h2>
                <p className="mt-1 text-sm text-slate-500">{service.service_mode_label}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>
                {status.label}
              </span>
            </div>

            {service.review_reason && (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                <span className="font-semibold">Admin note: </span>
                {service.review_reason}
              </p>
            )}

            <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{service.description}</p>

            <dl className="mt-5 grid gap-4 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] p-4 sm:grid-cols-2 lg:grid-cols-3">
              <DetailItem
                label="Experience"
                value={
                  service.experience_years !== null
                    ? `${service.experience_years} years (self-declared)`
                    : 'Not stated'
                }
              />
              <DetailItem label="Starting price" value={describePrice(service.price_amount, service.price_unit)} />
              <DetailItem label="Service area" value={`${service.service_radius_km} km`} />
              <DetailItem label="Working hours" value={service.working_hours || 'Not set'} />
              {service.service_mode === 'pickup_drop' ? (
                <>
                  <DetailItem label="Vehicle" value={vehicleLabel ?? 'Not specified'} />
                  <DetailItem
                    label="Maximum load"
                    value={
                      service.capabilities.max_load_kg
                        ? `${service.capabilities.max_load_kg} kg`
                        : 'Not specified'
                    }
                  />
                </>
              ) : (
                <DetailItem
                  label="Jobs at the same time"
                  value={String(service.max_concurrent_jobs)}
                />
              )}
              <DetailItem label="Accepting new work" value={service.accepting_work ? 'Yes' : 'Paused'} />
              <DetailItem label="Base location" value={service.base_address || 'Not set'} />
            </dl>

            <p className="mt-4 text-xs leading-5 text-slate-500">
              Submitted {formatDateTime(service.submitted_at)}
              {service.reviewed_at && ` · last reviewed ${formatDateTime(service.reviewed_at)}`} ·{' '}
              {data.completed_jobs} completed jobs
            </p>
          </section>

          {data.history.length > 0 && (
            <section className={card}>
              <details>
                <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30">
                  Review history ({data.history.length})
                </summary>
                <ol className="mt-3 space-y-2 text-sm text-slate-600">
                  {data.history.map((entry, index) => (
                    <li key={index} className="rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-3.5 py-2.5">
                      <span className="font-semibold text-slate-800">
                        {SERVICE_STATUS_LABELS[entry.to_status]?.label ?? entry.to_status}
                      </span>{' '}
                      · {formatDateTime(entry.created_at)}
                      {entry.reason && <span className="mt-0.5 block text-xs leading-5 text-slate-500">{entry.reason}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          )}
        </>
      )}

      <section aria-labelledby="service-reviews-title" className={card}>
        <h2 id="service-reviews-title" className="font-semibold text-slate-900">
          Customer reviews
        </h2>
        {data.reviews.rating_count === 0 ? (
          <p className="mt-2 text-sm leading-6 text-slate-500">
            No reviews yet. Reviews appear after customers confirm completed work.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-700">
              <span className="text-lg font-semibold text-[#C2410C]">{data.reviews.rating_avg} ★</span> from{' '}
              {data.reviews.rating_count} review
              {data.reviews.rating_count > 1 ? 's' : ''}
            </p>
            <ul className="mt-3 space-y-2">
              {data.reviews.recent.map((review, index) => (
                <li key={index} className="rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-3.5 py-2.5 text-sm text-slate-700">
                  <span className="text-amber-500">{'★'.repeat(review.rating)}</span>{' '}
                  {review.comment ?? <span className="text-slate-400">No comment</span>}
                  <span className="mt-0.5 block text-xs text-slate-500">{formatDateTime(review.created_at)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {service && canManageService && (
        <div className="flex flex-wrap gap-3">
          <Link to="/partner/service/edit" className={secondary}>
            Edit service details
          </Link>
        </div>
      )}
    </div>
  )
}

export default PartnerServicePage
