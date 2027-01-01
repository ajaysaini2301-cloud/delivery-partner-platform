import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { getApiError } from '../../api'
import { serviceSearchApi } from '../../services/catalogService'
import type { ServiceSearchItem } from '../../types/catalog'
import type { ServiceMode } from '../../types/delivery'
import { deliveryErrorMessage, describePrice } from '../../utils/deliveryPresentation'
import { CustomerIcon } from './CustomerIcons'

const input =
  'block w-full rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
const secondary =
  'rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#F25C05]/50 hover:bg-[#FFF9F4] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/15 disabled:cursor-not-allowed disabled:opacity-60'

interface ServiceSearchSelectProps {
  serviceMode: ServiceMode
  selected: ServiceSearchItem | null
  onSelect: (service: ServiceSearchItem | null) => void
  /** Coordinates of the work/pickup location, when already known, to filter by availability and range. */
  point?: { latitude: number; longitude: number } | null
  locationLabel: string
  eyebrow?: string
  /** Render without the outer card and heading so a parent step card can own the layout. */
  embedded?: boolean
}

/**
 * Optional pickup-drop service picker: shows services offered by approved Partners in a
 * searchable dropdown so the Customer can pick one and choose a single Partner after posting.
 */
function ServiceSearchSelect({
  serviceMode,
  selected,
  onSelect,
  point,
  locationLabel,
  eyebrow = 'Find a service (optional)',
  embedded = false,
}: ServiceSearchSelectProps) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ServiceSearchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const sequence = useRef(0)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const latitude = point?.latitude
  const longitude = point?.longitude

  useEffect(() => {
    const current = ++sequence.current
    setLoading(true)
    setError('')
    serviceSearchApi
      .search({
        q: '',
        service_mode: serviceMode,
        latitude,
        longitude,
      })
      .then((result) => {
        if (current !== sequence.current) return
        setItems(result.items)
      })
      .catch((failure) => {
        if (current !== sequence.current) return
        setItems([])
        setError(deliveryErrorMessage(getApiError(failure).message))
      })
      .finally(() => {
        if (current === sequence.current) setLoading(false)
      })
  }, [serviceMode, latitude, longitude, attempt])

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return items
    return items.filter((item) => {
      const haystack = `${item.service_name} ${item.service_key} ${item.description ?? ''}`.toLowerCase()
      return tokens.every((token) => haystack.includes(token))
    })
  }, [items, query])

  const placeholder =
    serviceMode === 'on_site'
      ? 'Select a service or type to filter (e.g. electrician, AC service)'
      : 'Select a service or type to filter (e.g. parcel delivery, house shifting)'

  // Preserve the full union type inside the `!selected` branch so option matching
  // does not get narrowed to `never`.
  const selectedOption: ServiceSearchItem | null = selected

  const content = (
    <>
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">{eyebrow}</p>
            <h2 className="mt-1 text-base font-extrabold text-slate-900">Choose a service</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Open the dropdown to see every service offered by approved partners, or type to filter.
              Pick one to see matching partners after posting and send the request to the one you choose.
            </p>
          </div>
        </div>
      )}

      {selected && (
        <div className={`${embedded ? '' : 'mt-4'} rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold">
                {selected.service_name}
                <span className="ml-2 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {selected.service_mode_label}
                </span>
              </p>
              <p className="mt-0.5 text-xs leading-5 text-emerald-800">
                {selected.partner_count} approved partner{selected.partner_count === 1 ? '' : 's'} offer
                this. After posting, choose one partner to send this request to.
              </p>
            </div>
            <button
              type="button"
              className="shrink-0 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              onClick={() => onSelect(null)}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {!selected && (
      <div ref={wrapperRef} className={`relative ${embedded ? '' : 'mt-4'}`}>
        <label className="block text-sm font-semibold text-slate-700" htmlFor={listId}>
          Service
        </label>
        <div className="relative mt-1">
          <input
            id={listId}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${listId}-list`}
            aria-autocomplete="list"
            className={`${input} pr-11`}
            value={query}
            maxLength={200}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value)
              setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setOpen(false)
              } else if (event.key === 'Enter') {
                // Keep Enter from submitting the surrounding request form while choosing a service.
                event.preventDefault()
                setOpen(true)
              }
            }}
            placeholder={selected ? 'Search to change service…' : placeholder}
          />
          <button
            type="button"
            aria-label={open ? 'Close service list' : 'Show all partner services'}
            onClick={() => setOpen((value) => !value)}
            className="absolute inset-y-1 right-1 grid w-9 place-items-center rounded-lg text-slate-500 transition hover:bg-[#FFF8F1] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
          >
            <CustomerIcon
              name="chevron-down"
              className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        <p className="mt-1.5 text-[11px] leading-4 text-slate-400">
          {loading
            ? 'Loading partner services…'
            : error
              ? 'Could not load partner services.'
              : items.length === 0
                ? 'No partner services are available right now.'
                : `${items.length} service${items.length === 1 ? '' : 's'} · ${
                    point
                      ? 'filtered near your location'
                      : `add your ${locationLabel} to filter by distance`
                  }`}
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{error}</span>
            <button type="button" className={secondary} onClick={() => setAttempt((value) => value + 1)}>
              Retry
            </button>
          </div>
        )}

        {open && !error && (
          <div
            id={`${listId}-list`}
            role="listbox"
            aria-label="Partner services"
            className="absolute left-0 right-0 z-20 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-[#EFE5DA] bg-white p-1.5 shadow-[0_18px_40px_rgba(120,72,30,0.16)]"
          >
            {loading ? (
              <p className="px-3 py-4 text-sm text-slate-500">Loading services…</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-4 text-sm text-slate-600">
                {items.length === 0
                  ? 'No partner services are available right now. You can still post the request and choose a partner after posting.'
                  : `No partner service matches “${query.trim()}”. Try another word or clear the search.`}
              </p>
            ) : (
              <ul className="space-y-1">
                {filtered.map((item) => {
                  const isSelected =
                    selectedOption?.service_key === item.service_key &&
                    selectedOption?.service_mode === item.service_mode
                  return (
                    <li key={`${item.service_mode}:${item.service_key}`} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(isSelected ? null : item)
                          setQuery('')
                          setOpen(false)
                        }}
                        className={`flex w-full items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
                          isSelected
                            ? 'border-[#F25C05] bg-[#FFF9F4]'
                            : 'border-transparent hover:border-[#F1E8DF] hover:bg-[#FFF8F1]'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{item.service_name}</span>
                            <span className="inline-flex rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                              {item.partner_count} partner{item.partner_count === 1 ? '' : 's'}
                            </span>
                            {isSelected && (
                              <span className="inline-flex rounded-full bg-[#F25C05] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                                Selected
                              </span>
                            )}
                          </span>
                          {item.description && (
                            <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-slate-600">
                              {item.description}
                            </span>
                          )}
                          <span className="mt-1 block text-xs text-slate-500">
                            {item.service_mode_label} · {describePrice(item.price_from, item.price_unit)}
                          </span>
                        </span>
                        <CustomerIcon
                          name={isSelected ? 'check' : 'chevron-right'}
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isSelected ? 'text-[#F25C05]' : 'text-slate-400'
                          }`}
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </div>
      )}
    </>
  )

  if (embedded) return <div>{content}</div>

  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-6">
      {content}
    </section>
  )
}

export default ServiceSearchSelect
