import { Link } from 'react-router-dom'
import { CustomerIcon } from '../customer/CustomerIcons'
import type { DeliverySummary } from '../../types/delivery'
import {
  describeTiming,
  formatDateTime,
  formatMoney,
  requestLocationLine,
  requestTitle,
} from '../../utils/deliveryPresentation'
import DeliveryStatusBadge from './DeliveryStatusBadge'

type ListTone = 'customer' | 'partner'

interface DeliveryListProps {
  items: DeliverySummary[]
  basePath: string
  emptyMessage: string
  tone?: ListTone
}

function DeliveryList({ items, basePath, emptyMessage, tone = 'partner' }: DeliveryListProps) {
  const isCustomer = tone === 'customer'

  if (items.length === 0) {
    if (isCustomer) {
      return (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-5 py-10 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05]">
            <CustomerIcon name="orders" className="h-5 w-5" />
          </span>
          <p className="text-sm font-bold text-slate-800">{emptyMessage}</p>
        </div>
      )
    }
    return (
      <p className="rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-10 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    )
  }

  if (isCustomer) {
    return (
      <ul className="space-y-2.5">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              to={`${basePath}/${item.id}`}
              className="group flex items-start gap-3 rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.04)] transition hover:border-[#F25C05]/40 hover:shadow-[0_6px_18px_rgba(242,92,5,0.08)] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05] transition group-hover:bg-[#FFE4CC]">
                <CustomerIcon name="box" className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-slate-900">
                      #DP{item.id}
                      <span className="ml-1.5 font-medium text-slate-700">
                        · {requestTitle(item)}
                      </span>
                    </span>
                  </span>
                  <DeliveryStatusBadge status={item.status} />
                </span>
                <span className="mt-1 block truncate text-sm text-slate-600">
                  {requestLocationLine(item)}
                </span>
                <span className="mt-1.5 block text-xs text-slate-500">
                  {formatMoney(item.agreed_price ?? item.current_price)} ·{' '}
                  {describeTiming(item.timing)} · {formatDateTime(item.created_at)}
                </span>
              </span>
              <CustomerIcon
                name="chevron-right"
                className="mt-2 h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#F25C05]"
              />
            </Link>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            to={`${basePath}/${item.id}`}
            className="block rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] transition hover:border-[#F25C05]/40 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-semibold text-slate-900">
                #{item.id} · {requestTitle(item)}
              </p>
              <DeliveryStatusBadge status={item.status} />
            </div>
            <p className="mt-1 text-sm text-slate-600">{requestLocationLine(item)}</p>
            <p className="mt-2 text-xs text-slate-500">
              {formatMoney(item.agreed_price ?? item.current_price)} ·{' '}
              {item.engagement_mode === 'quote' ? item.service_label : item.pricing_mode} ·{' '}
              {describeTiming(item.timing)} · {formatDateTime(item.created_at)}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default DeliveryList
