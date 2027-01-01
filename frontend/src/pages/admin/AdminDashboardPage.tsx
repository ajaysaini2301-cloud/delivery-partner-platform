import type { ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { adminService } from '../../services/adminService'
import type { AdminOutletContext } from '../../types/admin'
import { adminErrorMessage } from '../../utils/adminPresentation'
import { formatDateTime } from '../../utils/deliveryPresentation'

const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  reserved: 'Reserved',
  confirmed: 'Confirmed',
  picked_up: 'Picked up',
  in_progress: 'In progress',
  completion_submitted: 'Awaiting confirmation',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Failed',
}

const STATUS_BAR: Record<string, string> = {
  completed: 'bg-emerald-500',
  open: 'bg-indigo-500',
  reserved: 'bg-sky-500',
  confirmed: 'bg-sky-500',
  picked_up: 'bg-sky-500',
  in_progress: 'bg-sky-500',
  completion_submitted: 'bg-amber-500',
  cancelled: 'bg-slate-400',
  expired: 'bg-slate-400',
  failed: 'bg-rose-500',
}

interface QueueCardProps {
  to: string
  label: string
  value: number
  hint: string
}

function QueueCard({ to, label, value, hint }: QueueCardProps) {
  const urgent = value > 0
  return (
    <Link
      to={to}
      className={`group rounded-2xl border p-5 shadow-sm transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
        urgent
          ? 'border-amber-200 bg-amber-50 hover:border-amber-300'
          : 'border-slate-200 bg-white hover:border-slate-300'
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-semibold ${urgent ? 'text-amber-900' : 'text-slate-900'}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-600">
        {urgent ? hint : 'Nothing waiting'}
        <span aria-hidden="true" className="ml-1 text-indigo-700 group-hover:underline">
          Open →
        </span>
      </p>
    </Link>
  )
}

function StatCard({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  )
}

function shortDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(undefined, { weekday: 'short' })
}

function AdminDashboardPage() {
  const { admin } = useOutletContext<AdminOutletContext>()
  const { data, error, loading, refreshing, lastUpdated, reload } = usePolling(
    () => adminService.getDashboard(),
    30000,
  )

  const days = data?.requests.last_7_days ?? []
  const maxDay = Math.max(1, ...days.map((day) => day.count))
  const statusRows = Object.entries(data?.requests.by_status ?? {}).sort((a, b) => b[1] - a[1])
  const totalRequests = data?.requests.total ?? 0

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Overview</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Welcome, {admin.full_name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-600">What needs attention across the platform right now.</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          {lastUpdated && <span>Updated {new Date(lastUpdated).toLocaleTimeString()}</span>}
          <button
            type="button"
            onClick={reload}
            disabled={refreshing}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {loading && !data && <LoadingCard label="Loading dashboard…" />}
      {error && !data && <ErrorCard message={adminErrorMessage(error)} onRetry={reload} />}

      {data && (
        <>
          {error && (
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Could not refresh just now. Showing the last loaded numbers.
            </p>
          )}

          <section aria-labelledby="queues-title">
            <h2 id="queues-title" className="sr-only">
              Work waiting for review
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <QueueCard
                to="/admin/applications"
                label="Partner KYC to review"
                value={data.queues.kyc_waiting}
                hint="Applications submitted or under review."
              />
              <QueueCard
                to="/admin/services"
                label="Services to approve"
                value={data.queues.services_pending}
                hint="Partner services pending approval."
              />
              <QueueCard
                to="/admin/reports"
                label="Open problem reports"
                value={data.queues.reports_open}
                hint="Reports from customers or partners."
              />
            </div>
          </section>

          <section aria-label="Platform totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Customers" value={data.users.customers} />
            <StatCard
              label="Partners"
              value={data.users.partners}
              note={`${data.users.approved_partners} approved`}
            />
            <StatCard label="Partners online" value={data.users.online_partners} note="Approved and available now" />
            <StatCard
              label="Live services"
              value={data.queues.services_approved}
              note="Approved and searchable"
            />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold text-slate-900">Requests, last 7 days</h2>
                <span className="text-xs text-slate-500">{totalRequests} in total</span>
              </div>
              <ul className="mt-5 flex h-40 items-end gap-2" aria-label="Requests created per day">
                {days.map((day) => (
                  <li key={day.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-xs font-semibold text-slate-700">{day.count}</span>
                    <div
                      className="w-full rounded-t-lg bg-indigo-500"
                      style={{ height: `${Math.max(4, (day.count / maxDay) * 100)}%`, opacity: day.count ? 1 : 0.25 }}
                      title={`${day.date}: ${day.count}`}
                    />
                    <span className="text-xs text-slate-500">{shortDay(day.date)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Requests by status</h2>
              {statusRows.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No requests yet.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {statusRows.map(([status, count]) => (
                    <li key={status}>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-700">{STATUS_LABEL[status] ?? status}</span>
                        <span className="font-semibold text-slate-900">{count}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${STATUS_BAR[status] ?? 'bg-slate-400'}`}
                          style={{ width: `${totalRequests ? (count / totalRequests) * 100 : 0}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold text-slate-900">Oldest KYC waiting</h2>
                <Link to="/admin/applications" className="text-sm font-semibold text-indigo-700 hover:underline">
                  View all
                </Link>
              </div>
              {data.recent_applications.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No applications waiting.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {data.recent_applications.map((item) => (
                    <li key={item.user_id}>
                      <Link
                        to={`/admin/applications/${item.user_id}`}
                        className="flex items-center justify-between gap-3 rounded-lg py-3 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <span>
                          <span className="block text-sm font-semibold text-slate-900">{item.full_name}</span>
                          <span className="block text-xs text-slate-500">
                            Submitted {formatDateTime(item.submitted_at)}
                          </span>
                        </span>
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                          {item.kyc_status === 'under_review' ? 'Under review' : 'Submitted'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold text-slate-900">Services pending approval</h2>
                <Link to="/admin/services" className="text-sm font-semibold text-indigo-700 hover:underline">
                  View all
                </Link>
              </div>
              {data.recent_services.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No services waiting.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {data.recent_services.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{item.service_name}</span>
                        <span className="block text-xs text-slate-500">
                          {item.partner_name} · {formatDateTime(item.submitted_at)}
                        </span>
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        {item.service_mode === 'on_site' ? 'On-site' : 'Pickup-drop'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

export default AdminDashboardPage
