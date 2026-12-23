import { Link } from 'react-router-dom'
import type { DeliverySummary } from '../../types/delivery'
import { describeTiming, formatDateTime, formatMoney } from '../../utils/deliveryPresentation'
import DeliveryStatusBadge from './DeliveryStatusBadge'

interface DeliveryListProps {
  items: DeliverySummary[]
  basePath: string
  emptyMessage: string
}

function DeliveryList({ items, basePath, emptyMessage }: DeliveryListProps) {
  if (items.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    )
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            to={`${basePath}/${item.id}`}
            className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-semibold text-slate-900">
                #{item.id} · {item.product_description}
              </p>
              <DeliveryStatusBadge status={item.status} />
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {item.pickup_address} → {item.drop_address}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {formatMoney(item.agreed_price ?? item.current_price)} · {item.pricing_mode} ·{' '}
              {describeTiming(item.timing)} · {formatDateTime(item.created_at)}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default DeliveryList
