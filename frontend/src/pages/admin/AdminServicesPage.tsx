import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { adminService } from '../../services/adminService'
import type { AdminServiceItem } from '../../types/catalog'
import type { ApprovalStatus } from '../../types/partner'
import { SERVICE_STATUS_LABELS, deliveryErrorMessage, describePrice, formatDateTime } from '../../utils/deliveryPresentation'
import { APPROVAL_STATUS_LABELS } from '../../utils/partnerPresentation'

const PAGE = 20
const FILTERS = [
  { value: 'pending', label: 'Waiting for review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
  { value: '', label: 'All' },
]

function ServiceReview({ serviceId, onDone }: { serviceId: number; onDone: () => void }) {
  const { data, error, loading, reload } = usePolling(() => adminService.getService(serviceId), null, [serviceId])
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  if (loading && !data) return <p className="mt-3 text-sm text-slate-500">Loading details…</p>
  if (error && !data) return <p role="alert" className="mt-3 text-sm text-rose-700">{deliveryErrorMessage(error)}</p>
  if (!data) return null

  async function act(action: 'approve' | 'reject' | 'suspend') {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await adminService.reviewService(serviceId, action, reason.trim())
      setReason('')
      reload()
      onDone()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setBusy(false)
    }
  }

  const actions = data.allowed_actions ?? []
  const partnerKycLabel =
    APPROVAL_STATUS_LABELS[data.partner_approval_status as ApprovalStatus] ??
    data.partner_approval_status
  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm text-slate-700">
      <p className="whitespace-pre-wrap">{data.description}</p>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div><dt className="text-xs font-semibold uppercase text-slate-500">How</dt><dd>{data.service_mode_label}</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-slate-500">Price</dt><dd>{describePrice(data.price_amount, data.price_unit)}</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-slate-500">Experience</dt><dd>{data.experience_years ?? '—'} years (self-declared)</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-slate-500">Area</dt><dd>{data.base_address ?? 'Live location'} · {data.service_radius_km} km</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-slate-500">Partner</dt><dd>{data.partner_name} · {data.partner_email ?? data.partner_mobile}</dd></div>
        <div><dt className="text-xs font-semibold uppercase text-slate-500">Partner KYC</dt><dd>{partnerKycLabel}</dd></div>
      </dl>
      {data.approval_status === 'pending' && data.partner_approval_status !== 'approved' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-5 text-amber-900">
          Partner KYC is {partnerKycLabel.toLowerCase()}. A service can only be approved after the
          partner&apos;s KYC application is approved. Approving the application also approves this
          pending service together.{' '}
          <Link
            to={`/admin/applications/${data.partner_id}`}
            className="font-semibold underline underline-offset-2"
          >
            Open partner application
          </Link>
        </div>
      )}
      {data.history && data.history.length > 0 && (
        <ol className="space-y-1 text-xs text-slate-500">
          {data.history.map((entry, index) => (
            <li key={index}>
              {entry.from_status} → {entry.to_status} · {formatDateTime(entry.created_at)}
              {entry.reason && ` · ${entry.reason}`}
            </li>
          ))}
        </ol>
      )}
      {actions.length > 0 && (
        <div className="space-y-2">
          <label className="block text-sm font-medium text-slate-700">
            Reason (required to reject or suspend; shown to the partner)
            <textarea
              rows={2}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          {actionError && <p role="alert" className="text-sm text-rose-700">{actionError}</p>}
          <div className="flex flex-wrap gap-2">
            {actions.includes('approve') && (
              <button type="button" disabled={busy} onClick={() => void act('approve')} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                {data.approval_status === 'suspended' ? 'Reinstate' : 'Approve'}
              </button>
            )}
            {actions.includes('reject') && (
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void act('reject')} className="rounded-xl border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">
                Reject
              </button>
            )}
            {actions.includes('suspend') && (
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void act('suspend')} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                Suspend
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function AdminServicesPage() {
  const [status, setStatus] = useState('pending')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const { data, error, loading, reload } = usePolling(
    () => adminService.listServices(status, query.trim(), offset, PAGE),
    30000,
    [status, query, offset],
  )

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Partner services</h1>
        <p className="mt-1 text-sm text-slate-600">
          Services created by partners. Approving a partner application approves KYC and any
          pending service together; only approved services can be matched with customer requests.
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.value || 'all'}
            type="button"
            aria-pressed={status === filter.value}
            onClick={() => { setStatus(filter.value); setOffset(0) }}
            className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${status === filter.value ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {filter.label}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOffset(0) }}
          placeholder="Search service or partner"
          aria-label="Search services"
          className="ml-auto rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
        />
      </div>
      {loading && !data && <LoadingCard label="Loading services…" />}
      {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
      {data && data.items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">No services here.</p>
      )}
      <ul className="space-y-3">
        {data?.items.map((item: AdminServiceItem) => {
          const label = SERVICE_STATUS_LABELS[item.approval_status]
          return (
            <li key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{item.service_name}</p>
                  <p className="text-xs text-slate-500">
                    {item.partner_name} · {item.service_mode_label} · submitted {formatDateTime(item.submitted_at)}
                  </p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${label.className}`}>{label.label}</span>
              </div>
              <button type="button" onClick={() => setOpen(open === item.id ? null : item.id)} className="mt-3 text-sm font-semibold text-indigo-700 hover:underline">
                {open === item.id ? 'Hide details' : 'Review'}
              </button>
              {open === item.id && <ServiceReview serviceId={item.id} onDone={reload} />}
            </li>
          )
        })}
      </ul>
      {data && data.total > PAGE && (
        <div className="flex items-center gap-3 text-sm">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className="rounded-xl border border-slate-300 px-3 py-1.5 disabled:opacity-50">
            Previous
          </button>
          <span className="text-slate-600">
            {offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total}
          </span>
          <button type="button" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)} className="rounded-xl border border-slate-300 px-3 py-1.5 disabled:opacity-50">
            Next
          </button>
        </div>
      )}
    </div>
  )
}

export default AdminServicesPage
