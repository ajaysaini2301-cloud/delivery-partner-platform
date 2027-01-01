import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { notificationService } from '../../services/deliveryService'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

const PARTNER_OFFER_EVENTS = ["new_offer", "partner_released", "reservation_expired", "offer_removed"]
const PARTNER_MESSAGE_EVENT = "new_message"

function NotificationsPage() {
  const location = useLocation()
  const isCustomer = location.pathname.startsWith('/customer')
  const detailBase = isCustomer ? '/customer/requests' : '/partner/deliveries'
  // Partners are not participants of these requests (yet or any more), so link to the offers list.
  const { data, error, loading, reload } = useSharedPolling(
    SHARED_POLL_KEYS.notifications,
    () => notificationService.list(),
    10000,
  )
  const [actionError, setActionError] = useState('')
  const tone = isCustomer ? 'customer' : 'partner'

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
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {isCustomer && (
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#C2410C]">
              Activity
            </p>
          )}
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
            Notifications
            {data && data.unread_count > 0 && (
              <span className="ml-2 inline-flex translate-y-[-2px] items-center rounded-full bg-[#FFF1E4] px-2.5 py-1 text-xs font-bold text-[#C2410C]">
                {data.unread_count} unread
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isCustomer
              ? 'Updates about your offers, pickups, deliveries and expiry.'
              : 'Updates about offers, pickups and assigned deliveries.'}
          </p>
        </div>
        <button
          type="button"
          disabled={!data || data.unread_count === 0}
          onClick={() => void markAll()}
          className={
            isCustomer
              ? 'rounded-xl border border-orange-200 bg-white px-3.5 py-2 text-sm font-bold text-[#C2410C] transition hover:bg-[#FFF7ED] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-50'
              : 'rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-50'
          }
        >
          Mark all as read
        </button>
      </header>

      {actionError && (
        <p role="alert" className="text-sm text-rose-700">
          {actionError}
        </p>
      )}
      {loading && !data && <LoadingCard tone={tone} label="Loading notifications…" />}
      {error && !data && (
        <ErrorCard tone={tone} message={deliveryErrorMessage(error)} onRetry={reload} />
      )}
      {error && data && (
        <p role="status" className="text-xs text-amber-700">
          Could not refresh right now — showing the last loaded notifications.
        </p>
      )}
      {data && data.items.length === 0 && (
        <div
          className={
            isCustomer
              ? 'flex flex-col items-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-5 py-10 text-center'
              : 'rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-10 text-center text-sm text-slate-500'
          }
        >
          {isCustomer && (
            <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FFF1E4] text-[#C2410C]">
              <CustomerIcon name="bell" className="h-5 w-5" />
            </span>
          )}
          <p className={isCustomer ? 'text-sm font-bold text-slate-800' : 'text-sm text-slate-500'}>
            You have no notifications.
          </p>
        </div>
      )}
      <ul className="space-y-2.5">
        {data?.items.map((item) => (
          <li
            key={item.id}
            className={
              isCustomer
                ? `rounded-2xl border p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] ${
                    item.is_read
                      ? 'border-[#F1E8DF] bg-white'
                      : 'border-orange-200 bg-[#FFF9F4]'
                  }`
                : `rounded-2xl border p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] ${item.is_read ? 'border-[#F1E8DF] bg-white' : 'border-orange-200 bg-[#FFF8F1]'}`
            }
          >
            <div className="flex items-start gap-3">
              {isCustomer && (
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[#C2410C]">
                  <CustomerIcon name="bell" className="h-4 w-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    {!item.is_read && isCustomer && (
                      <span
                        aria-label="Unread"
                        className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#F25C05] align-middle"
                      />
                    )}
                    {item.title}
                  </p>
                  <span className="shrink-0 text-xs text-slate-500">
                    {formatDateTime(item.created_at)}
                  </span>
                </div>
                <p className="mt-1 text-sm leading-6 text-slate-700">{item.body}</p>
                {item.request_id !== null && (
                  <Link
                    to={
                      !isCustomer && PARTNER_OFFER_EVENTS.includes(item.event_type)
                        ? '/partner/offers'
                        : !isCustomer && item.event_type === PARTNER_MESSAGE_EVENT
                          ? `/partner/messages/${item.request_id}`
                          : `${detailBase}/${item.request_id}`
                    }
                    onClick={() => {
                      void notificationService
                        .markRead([item.id])
                        .then(() => reload())
                        .catch(() => undefined)
                    }}
                    className={
                      isCustomer
                        ? 'mt-2 inline-flex items-center gap-1 text-sm font-bold text-[#C2410C] hover:underline'
                        : 'mt-2 inline-block text-sm font-semibold text-[#C2410C] hover:underline'
                    }
                  >
                    {isCustomer
                      ? `View order #DP${item.request_id}`
                      : PARTNER_OFFER_EVENTS.includes(item.event_type)
                        ? 'View offers'
                        : item.event_type === PARTNER_MESSAGE_EVENT
                          ? 'Open chat'
                          : `View job #${item.request_id}`}
                    {isCustomer && <CustomerIcon name="chevron-right" className="h-3.5 w-3.5" />}
                  </Link>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default NotificationsPage
