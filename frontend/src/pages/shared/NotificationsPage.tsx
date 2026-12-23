import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { notificationService } from '../../services/deliveryService'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

function NotificationsPage() {
  const location = useLocation()
  const detailBase = location.pathname.startsWith('/partner') ? '/partner/deliveries' : '/customer/requests'
  const { data, error, loading, reload } = usePolling(() => notificationService.list(), 10000)
  const [actionError, setActionError] = useState('')

  async function markAll() {
    setActionError('')
    try {
      await notificationService.markRead()
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Notifications</h1>
        <button type="button" disabled={!data || data.unread_count === 0} onClick={() => void markAll()}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          Mark all as read
        </button>
      </div>
      {actionError && <p role="alert" className="mb-3 text-sm text-rose-700">{actionError}</p>}
      {loading && !data && <LoadingCard label="Loading notifications…" />}
      {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
      {data && data.items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">
          You have no notifications.
        </p>
      )}
      <ul className="space-y-2">
        {data?.items.map((item) => (
          <li key={item.id} className={`rounded-2xl border p-4 ${item.is_read ? 'border-slate-200 bg-white' : 'border-indigo-200 bg-indigo-50'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-semibold text-slate-900">{item.title}</p>
              <span className="text-xs text-slate-500">{formatDateTime(item.created_at)}</span>
            </div>
            <p className="mt-1 text-sm text-slate-700">{item.body}</p>
            {item.request_id !== null && (
              <Link to={`${detailBase}/${item.request_id}`} onClick={() => void notificationService.markRead([item.id])}
                className="mt-2 inline-block text-sm font-semibold text-indigo-700 hover:underline">
                View delivery #{item.request_id}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default NotificationsPage
