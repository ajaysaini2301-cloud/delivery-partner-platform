import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import { serviceSearchApi } from '../../services/catalogService'
import type { ServiceSearchItem } from '../../types/catalog'
import type { ServiceMode } from '../../types/delivery'
import { deliveryErrorMessage, describePrice } from '../../utils/deliveryPresentation'

const input =
  'block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
const secondary =
  'rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#F25C05]/50 hover:bg-[#FFF9F4] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/15 disabled:cursor-not-allowed disabled:opacity-60'

interface ServiceSearchSelectProps {
  serviceMode: ServiceMode
  selected: ServiceSearchItem | null
  onSelect: (service: ServiceSearchItem | null) => void
  /** Coordinates of the work/pickup location, when already known, to filter by availability and range. */
  point?: { latitude: number; longitude: number } | null
  locationLabel: string
  eyebrow?: string
}

/**
 * Customer requirement search: finds service names offered by available eligible Partners,
 * and lets the Customer pick one so the created request is auto-sent to all of them.
 */
function ServiceSearchSelect({
  serviceMode,
  selected,
  onSelect,
  point,
  locationLabel,
  eyebrow = 'Find a service (optional)',
}: ServiceSearchSelectProps) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ServiceSearchItem[]>([])
  const [searchedQuery, setSearchedQuery] = useState('')
  const [hasSearched, setHasSearched] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const sequence = useRef(0)

  async function search(event: FormEvent) {
    event.preventDefault()
    const current = ++sequence.current
    setLoading(true)
    setError('')
    try {
      const result = await serviceSearchApi.search({
        q: query.trim(),
        service_mode: serviceMode,
        latitude: point?.latitude,
        longitude: point?.longitude,
      })
      if (current !== sequence.current) return
      setItems(result.items)
      setSearchedQuery(result.query)
      setHasSearched(true)
    } catch (failure) {
      if (current !== sequence.current) return
      setError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }

  const placeholder =
    serviceMode === 'on_site'
      ? 'e.g. electrician, tap repair, AC service, painting'
      : 'e.g. parcel delivery, documents, furniture shifting'

  return (
    <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">{eyebrow}</p>
          <h2 className="mt-1 text-base font-extrabold text-slate-900">Search by your requirement</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Pick a service to send your request automatically to every available eligible partner offering it.
            Skip this to choose partners manually after creating the request.
          </p>
        </div>
      </div>

      {selected && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-bold">Selected service: {selected.service_name}</p>
              <p className="mt-0.5 text-xs leading-5 text-emerald-800">
                {selected.service_mode_label} · {selected.partner_count} eligible partner
                {selected.partner_count === 1 ? '' : 's'} available now · auto-sent to all eligible partners when you
                create the request.
              </p>
            </div>
            <button
              type="button"
              className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              onClick={() => onSelect(null)}
            >
              Remove service
            </button>
          </div>
        </div>
      )}

      <form onSubmit={(event) => void search(event)} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-sm font-semibold text-slate-700">
          What do you need?
          <input
            className={`mt-1 ${input}`}
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={placeholder}
          />
        </label>
        <button type="submit" disabled={loading} className={secondary}>
          {loading ? 'Searching…' : 'Search services'}
        </button>
      </form>
      {!point && (
        <p className="mt-2 text-xs text-slate-500">
          Add your {locationLabel} first to see which services have available partners near you.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </p>
      )}

      {hasSearched && !loading && items.length === 0 && (
        <p className="mt-3 rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-3 text-sm text-slate-600">
          No available service matched {searchedQuery ? `“${searchedQuery}”` : 'your search'}. Try different words,
          check your {locationLabel}, or skip service selection and choose partners manually.
        </p>
      )}

      {items.length > 0 && (
        <ul className="mt-4 space-y-2">
          {items.map((item) => {
            const isSelected = selected?.service_key === item.service_key && selected?.service_mode === item.service_mode
            return (
              <li
                key={`${item.service_mode}:${item.service_key}`}
                className={`rounded-xl border p-4 ${isSelected ? 'border-[#F25C05] bg-[#FFF9F4]' : 'border-slate-200'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900">
                      {item.service_name}
                      <span className="ml-2 inline-flex rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                        {item.partner_count} partner{item.partner_count === 1 ? '' : 's'} available
                      </span>
                    </p>
                    {item.description && <p className="mt-1 text-xs leading-5 text-slate-600">{item.description}</p>}
                    <p className="mt-1 text-xs text-slate-500">
                      {item.service_mode_label} · {describePrice(item.price_from, item.price_unit)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={
                      isSelected
                        ? 'rounded-xl border border-[#F25C05] bg-white px-4 py-2 text-sm font-semibold text-[#C2410C]'
                        : 'rounded-xl bg-[#F25C05] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#DC5200]'
                    }
                    onClick={() => onSelect(isSelected ? null : item)}
                  >
                    {isSelected ? 'Selected' : 'Select service'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default ServiceSearchSelect
