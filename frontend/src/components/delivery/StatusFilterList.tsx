import { useState } from 'react'
import { ErrorCard, LoadingCard } from '../partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import type { DeliverySummary, Page } from '../../types/delivery'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'
import DeliveryList from './DeliveryList'

const FILTERS = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
]
const PAGE_SIZE = 20

type ListTone = 'customer' | 'partner'

interface StatusFilterListProps {
  load: (status: string, offset: number, limit: number) => Promise<Page<DeliverySummary>>
  basePath: string
  emptyMessage: string
  tone?: ListTone
}

function StatusFilterList({
  load,
  basePath,
  emptyMessage,
  tone = 'partner',
}: StatusFilterListProps) {
  const [status, setStatus] = useState('active')
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = usePolling(
    () => load(status, offset, PAGE_SIZE),
    15000,
    [status, offset],
  )
  const isCustomer = tone === 'customer'

  const tabClass = (active: boolean) => {
    if (isCustomer) {
      return `rounded-full px-4 py-2 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
        active
          ? 'bg-[#F25C05] text-white shadow-[0_6px_16px_rgba(242,92,5,0.25)]'
          : 'bg-[#FAF7F3] text-slate-600 hover:bg-[#FFF1E4] hover:text-[#C2410C]'
      }`
    }
    return `rounded-xl px-3.5 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
      active ? 'bg-[#FFF1E4] text-[#C2410C]' : 'text-slate-600 hover:bg-[#FFF8F1] hover:text-[#C2410C]'
    }`
  }

  return (
    <div>
      <div role="tablist" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            role="tab"
            aria-selected={status === filter.value}
            onClick={() => {
              setStatus(filter.value)
              setOffset(0)
            }}
            className={tabClass(status === filter.value)}
          >
            {filter.label}
          </button>
        ))}
      </div>
      {loading && !data && <LoadingCard tone={tone} label="Loading…" />}
      {error && !data && (
        <ErrorCard tone={tone} message={deliveryErrorMessage(error)} onRetry={reload} />
      )}
      {error && data && (
        <p role="status" className="mb-3 text-xs text-amber-700">
          Could not refresh right now — showing the last loaded orders.
        </p>
      )}
      {data && (
        <>
          <DeliveryList
            items={data.items}
            basePath={basePath}
            emptyMessage={emptyMessage}
            tone={tone}
          />
          {data.total > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className="rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2 font-semibold hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-50"
              >
                Previous
              </button>
              <span>
                {offset + 1}-{Math.min(offset + PAGE_SIZE, data.total)} of {data.total}
              </span>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= data.total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
                className="rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2 font-semibold hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default StatusFilterList
