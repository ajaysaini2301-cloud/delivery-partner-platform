import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import {
  geocodeAddress,
  locationErrorMessage,
  reverseGeocode,
  searchAddressSuggestions,
} from '../../utils/googleMaps'
import type { PlaceSearchResult } from '../../utils/googleMaps'
import { geolocationMessage, requestCurrentPosition } from '../../utils/deliveryPresentation'

export interface LocationPickerSelection {
  latitude: number
  longitude: number
  address: string | null
  city?: string
  state?: string
  pincode?: string
}

interface LocationPickerFieldProps {
  id: string
  label: string
  address: string
  onAddressChange: (address: string) => void
  onSelectLocation: (selection: LocationPickerSelection) => void
  error?: string
  hint?: string
  placeholder?: string
  maxLength?: number
  showCurrentLocation?: boolean
  /** When true, leaving the field with an unlocated address tries to locate it automatically. */
  resolveOnBlur?: boolean
  /** True when the parent already has valid coordinates for the current address. */
  hasLocation?: boolean
  onBlur?: () => void
}

interface SuggestionOption {
  id: string
  primary: string
  secondary: string
  address: string
  latitude: number
  longitude: number
  city?: string
  state?: string
  pincode?: string
}

interface SearchFeedback {
  tone: 'info' | 'error'
  message: string
}

const inputClass =
  'block w-full rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'

const mapButtonClass =
  'shrink-0 rounded-xl border border-orange-200 bg-[#FFF8F1] px-4 py-2.5 text-sm font-semibold text-[#C2410C] transition hover:bg-[#FFE4CC] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60'

function toSuggestion(result: PlaceSearchResult): SuggestionOption {
  return {
    id: result.id,
    primary: result.primary,
    secondary: result.secondary,
    address: result.address,
    latitude: result.latitude,
    longitude: result.longitude,
    city: result.city,
    state: result.state,
    pincode: result.pincode,
  }
}

function LocationPickerField({
  id,
  label,
  address,
  onAddressChange,
  onSelectLocation,
  error,
  hint,
  placeholder = 'Search for an address or landmark',
  maxLength = 300,
  showCurrentLocation = true,
  resolveOnBlur = false,
  hasLocation = false,
  onBlur,
}: LocationPickerFieldProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const sequenceRef = useRef(0)
  const lastInternalAddressRef = useRef(address)

  const [searchTerm, setSearchTerm] = useState('')
  const [suggestions, setSuggestions] = useState<SuggestionOption[]>([])
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [locating, setLocating] = useState(false)
  const [feedback, setFeedback] = useState<SearchFeedback | null>(null)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    // Marker drags, place selection and current-location lookup update the
    // address from outside this field, so discard any stale query dropdown.
    if (address === lastInternalAddressRef.current) return
    lastInternalAddressRef.current = address
    sequenceRef.current += 1
    setSearchTerm('')
    setSuggestions([])
    setOpen(false)
    setSearching(false)
    setFeedback(null)
  }, [address])

  useEffect(() => {
    if (!open) return
    function handlePointerDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open])

  useEffect(() => {
    const query = searchTerm.trim()
    const sequence = ++sequenceRef.current
    if (query.length < 3) {
      setSearching(false)
      setSuggestions([])
      setOpen(false)
      setFeedback(null)
      return
    }

    setSearching(true)
    setFeedback(null)
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const results = await searchAddressSuggestions(query)
          if (sequence !== sequenceRef.current) return
          const options = results.map(toSuggestion)
          setSuggestions(options)
          setSearching(false)
          setOpen(options.length > 0)
          setFeedback(
            options.length === 0
              ? { tone: 'info', message: 'No matching places found. Try a shorter area name, or press Find location.' }
              : null,
          )
        } catch (failure) {
          if (sequence !== sequenceRef.current) return
          setSuggestions([])
          setSearching(false)
          setOpen(false)
          setFeedback({ tone: 'error', message: locationErrorMessage(failure) })
        }
      })()
    }, 350)

    return () => window.clearTimeout(timer)
  }, [searchTerm])

  function handleInputChange(value: string) {
    lastInternalAddressRef.current = value
    onAddressChange(value)
    setSearchTerm(value)
    setLocalError('')
    setFeedback(null)
    if (!value.trim()) {
      sequenceRef.current += 1
      setSuggestions([])
      setSearching(false)
      setOpen(false)
    }
  }

  function applyResolvedLocation(
    result: { latitude: number; longitude: number; address?: string; city?: string; state?: string; pincode?: string },
    fallbackAddress: string,
    keepTypedAddress: boolean,
  ) {
    onSelectLocation({
      latitude: result.latitude,
      longitude: result.longitude,
      address: keepTypedAddress ? fallbackAddress : result.address || fallbackAddress,
      ...(result.city ? { city: result.city } : {}),
      ...(result.state ? { state: result.state } : {}),
      ...(result.pincode ? { pincode: result.pincode } : {}),
    })
    sequenceRef.current += 1
    setSearchTerm('')
    setSuggestions([])
    setOpen(false)
    setSearching(false)
    setFeedback(null)
  }

  async function chooseSuggestion(suggestion: SuggestionOption) {
    if (selecting || resolving) return
    sequenceRef.current += 1
    setSearching(false)
    setSelecting(true)
    setLocalError('')
    setFeedback(null)
    try {
      applyResolvedLocation(suggestion, suggestion.address || suggestion.primary, false)
    } finally {
      setSelecting(false)
    }
  }

  async function resolveTypedAddress() {
    if (selecting || locating || resolving) return
    const value = address.trim()
    if (value.length < 5) {
      setLocalError('Enter the full address first (at least 5 characters).')
      return
    }
    const sequence = ++sequenceRef.current
    setSearching(false)
    setSuggestions([])
    setOpen(false)
    setResolving(true)
    setLocalError('')
    setFeedback(null)
    try {
      const result = await geocodeAddress(value)
      if (sequence !== sequenceRef.current) return
      if (!result) {
        setLocalError(
          'Address not found. Add the area and city, pick a suggestion, or enter coordinates manually.',
        )
        return
      }
      applyResolvedLocation(result, value, true)
    } catch (failure) {
      if (sequence !== sequenceRef.current) return
      setLocalError(locationErrorMessage(failure))
    } finally {
      setResolving(false)
    }
  }

  async function handleUseCurrentLocation() {
    if (locating || selecting || resolving) return
    sequenceRef.current += 1
    setSearching(false)
    setSuggestions([])
    setOpen(false)
    setSearchTerm('')
    setLocating(true)
    setLocalError('')
    setFeedback(null)
    try {
      const position = await requestCurrentPosition()
      let resolvedAddress: string | null = null
      try {
        resolvedAddress = await reverseGeocode(position)
        if (!resolvedAddress) {
          setLocalError(
            'Your current location was found, but no address matched it. Enter the address manually or adjust the pin.',
          )
        }
      } catch (failure) {
        setLocalError(locationErrorMessage(failure))
      }
      onSelectLocation({
        latitude: position.latitude,
        longitude: position.longitude,
        address: resolvedAddress,
      })
    } catch (failure) {
      setLocalError(geolocationMessage(failure instanceof Error ? failure.message : ''))
    } finally {
      setLocating(false)
    }
  }

  function handleBlur() {
    onBlur?.()
    if (!resolveOnBlur || hasLocation || selecting || locating || resolving) return
    if (address.trim().length >= 5) {
      void resolveTypedAddress()
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }
    if (event.key === 'ArrowDown' && open && suggestions.length > 0) {
      event.preventDefault()
      const firstOption = wrapperRef.current?.querySelector<HTMLButtonElement>('[role="option"]')
      firstOption?.focus()
      return
    }
    if (event.key === 'Enter' && !selecting && !resolving) {
      if (open && suggestions.length > 0) {
        event.preventDefault()
        void chooseSuggestion(suggestions[0])
      } else if (address.trim().length >= 5) {
        event.preventDefault()
        void resolveTypedAddress()
      }
    }
  }

  const busy = selecting || locating || resolving
  const listboxId = `${id}-suggestions`
  const errorId = `${id}-error`
  const hintId = `${id}-hint`

  return (
    <div ref={wrapperRef} className="relative">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{label}</label>
      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            id={id}
            value={address}
            onChange={(event) => handleInputChange(event.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={open && suggestions.length > 0 ? listboxId : undefined}
            aria-autocomplete="list"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : hint ? hintId : undefined}
            autoComplete="off"
            maxLength={maxLength}
            placeholder={placeholder}
            className={`${inputClass} ${error ? 'border-rose-400' : ''}`}
          />
          {open && suggestions.length > 0 && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={`${label} suggestions`}
              className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-[#F1E8DF] bg-white p-1 shadow-[0_12px_30px_rgba(120,72,30,0.12)]"
            >
              {suggestions.map((suggestion) => (
                <li key={suggestion.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    disabled={busy}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void chooseSuggestion(suggestion)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setOpen(false)
                        inputRef.current?.focus()
                      }
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-[#FFF8F1] focus:bg-[#FFF8F1] focus:outline-none disabled:opacity-60"
                  >
                    <span className="block font-medium text-slate-900">{suggestion.primary}</span>
                    {suggestion.secondary && (
                      <span className="mt-0.5 block text-xs text-slate-500">{suggestion.secondary}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void resolveTypedAddress()}
            className={mapButtonClass}
          >
            {resolving ? 'Finding…' : 'Find location'}
          </button>
          {showCurrentLocation && (
            <button
              type="button"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void handleUseCurrentLocation()}
              className={mapButtonClass}
            >
              {locating ? 'Locating…' : 'Use my location'}
            </button>
          )}
        </div>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
        Address search uses OpenStreetMap — no Google Maps API key is needed.
      </p>
      {searching && (
        <p role="status" className="mt-2 flex items-center gap-2 text-xs text-slate-500">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-orange-200 border-t-[#F25C05]" aria-hidden="true" />
          Searching places…
        </p>
      )}
      {selecting && <p role="status" className="mt-2 text-xs text-slate-500">Loading selected place…</p>}
      {resolving && <p role="status" className="mt-2 text-xs text-slate-500">Finding address on map…</p>}
      {feedback && (
        <p
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`mt-2 text-xs leading-5 ${feedback.tone === 'error' ? 'text-rose-700' : 'text-slate-500'}`}
        >
          {feedback.message}
        </p>
      )}
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-rose-700">{error}</p>}
      {!error && hint && <p id={hintId} className="mt-1 text-xs text-slate-500">{hint}</p>}
      {localError && <p role="alert" className="mt-2 text-xs leading-5 text-rose-700">{localError}</p>}
    </div>
  )
}

export default LocationPickerField
