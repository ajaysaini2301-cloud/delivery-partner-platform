import { useEffect, useId, useState } from 'react'
import { getApiError } from '../../api'
import { serviceSearchApi } from '../../services/catalogService'
import type { ServiceOptionItem } from '../../types/catalog'
import type { ServiceMode } from '../../types/delivery'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'
import { CustomerIcon } from './CustomerIcons'

interface ServiceDropdownProps {
  serviceMode: ServiceMode
  selected: ServiceOptionItem | null
  onSelect: (service: ServiceOptionItem | null) => void
  error?: string
}

/**
 * Required service picker for the request form: lists every approved service ever added
 * by a Partner for this work type. Availability and Partner choice happen after posting.
 */
function ServiceDropdown({ serviceMode, selected, onSelect, error }: ServiceDropdownProps) {
  const id = useId()
  const [items, setItems] = useState<ServiceOptionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    serviceSearchApi
      .options(serviceMode)
      .then((result) => {
        if (!active) return
        setItems(result.items)
      })
      .catch((failure) => {
        if (!active) return
        setItems([])
        setLoadError(deliveryErrorMessage(getApiError(failure).message))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [serviceMode, attempt])

  const selectedValue =
    selected && items.some((item) => item.service_key === selected.service_key)
      ? selected.service_key
      : ''

  const selectClass = `mt-1 block w-full appearance-none rounded-xl border bg-white px-3 py-2 pr-9 text-sm text-slate-900 outline-none transition focus:ring-4 ${
    error
      ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-100'
      : 'border-slate-200 focus:border-[#F25C05] focus:ring-[#F25C05]/12'
  } disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500`

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600" htmlFor={id}>
        Service <span className="text-rose-600">*</span>
      </label>
      <div className="relative">
        <select
          id={id}
          value={selectedValue}
          disabled={loading || Boolean(loadError)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            const next = items.find((item) => item.service_key === event.target.value) ?? null
            onSelect(next)
          }}
          className={selectClass}
        >
          <option value="" disabled>
            {loading
              ? 'Loading services...'
              : items.length === 0
                ? 'No services available'
                : 'Select a service'}
          </option>
          {items.map((item) => (
            <option key={`${item.service_mode}:${item.service_key}`} value={item.service_key}>
              {item.service_name}
            </option>
          ))}
        </select>
        <CustomerIcon
          name="chevron-down"
          className="pointer-events-none absolute right-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-slate-400"
        />
      </div>

      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      {loadError ? (
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <span>Could not load services. {loadError}</span>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : !loading && items.length === 0 ? (
        <p className="mt-1 text-[11px] text-slate-400">
          No approved services are available right now. Please try again later.
        </p>
      ) : (
        <p className="mt-1 text-[11px] text-slate-400">
          After posting, you will see partners for this service and choose one.
        </p>
      )}
    </div>
  )
}

export default ServiceDropdown
