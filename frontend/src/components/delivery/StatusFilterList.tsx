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

interface StatusFilterListProps {
  load: (status: string, offset: number, limit: number) => Promise<Page<DeliverySummary>>
  basePath: string
  emptyMessage: string
}

function StatusFilterList({ load, basePath, emptyMessage }: StatusFilterListProps) {
  const [status, setStatus] = useState('active')
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = usePolling(() => load(status, offset, PAGE_SIZE), 15000, [status, offset])

  return (
    <div>
      <div role="tablist" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button key={filter.label} type="button" role="tab" aria-selected={status === filter.value}
            onClick={() => { setStatus(filter.value); setOffset(0) }}
            className={`rounded-xl px-3.5 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              status === filter.value ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100'}`}>
            {filter.label}
          </button>
        ))}
      </div>
      {loading && !data && <LoadingCard label="Loading…" />}
      {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
      {data && (
        <>
          <DeliveryList items={data.items} basePath={basePath} emptyMessage={emptyMessage} />
          {data.total > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
              <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-semibold disabled:opacity-50">Previous</button>
              <span>{offset + 1}-{Math.min(offset + PAGE_SIZE, data.total)} of {data.total}</span>
              <button type="button" disabled={offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-semibold disabled:opacity-50">Next</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default StatusFilterList
