import { useState } from 'react'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { adminService } from '../../services/adminService'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

const PAGE = 20

function AdminReportsPage() {
  const [status, setStatus] = useState<'open' | 'reviewed' | ''>('open')
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = usePolling(() => adminService.listReports(status, offset, PAGE), 30000, [status, offset])
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')

  async function markReviewed(id: number) {
    if (busyId !== null) return
    setBusyId(id)
    setActionError('')
    try {
      await adminService.reviewReport(id, (notes[id] ?? '').trim())
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Problem reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Reports submitted by customers and partners about a request. Marking a report reviewed records your note; it does not change the request.
        </p>
      </header>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report status">
        {(['open', 'reviewed', ''] as const).map((value) => (
          <button
            key={value || 'all'}
            type="button"
            role="tab"
            aria-selected={status === value}
            onClick={() => { setStatus(value); setOffset(0) }}
            className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${status === value ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {value === 'open' ? 'Open' : value === 'reviewed' ? 'Reviewed' : 'All'}
          </button>
        ))}
      </div>
      {actionError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</p>}
      {loading && !data && <LoadingCard label="Loading reports…" />}
      {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
      {data && data.items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">No reports here.</p>
      )}
      <ul className="space-y-3">
        {data?.items.map((report) => (
          <li key={report.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                Report #{report.id} · Request #{report.request_id} ({report.service_label}, {report.request_status})
              </p>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${report.status === 'open' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                {report.status === 'open' ? 'Open' : 'Reviewed'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              By {report.reporter_name} ({report.reporter_role}) · {formatDateTime(report.created_at)}
            </p>
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-800">{report.reason}</p>
            {report.status === 'reviewed' ? (
              <p className="mt-3 text-sm text-slate-600">
                Reviewed {formatDateTime(report.reviewed_at)}
                {report.admin_note && <> · Note: {report.admin_note}</>}
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="min-w-[240px] flex-1 text-sm font-medium text-slate-700">
                  Admin note (optional)
                  <input
                    className="mt-1 block w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                    maxLength={1000}
                    value={notes[report.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [report.id]: e.target.value }))}
                  />
                </label>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void markReviewed(report.id)}
                  className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
                >
                  {busyId === report.id ? 'Saving…' : 'Mark reviewed'}
                </button>
              </div>
            )}
          </li>
        ))}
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

export default AdminReportsPage
