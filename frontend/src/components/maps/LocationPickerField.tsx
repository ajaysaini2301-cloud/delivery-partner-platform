import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import {
  googleMapsConfigured,
  googleMapsErrorMessage,
  loadGoogleMaps,
  reverseGeocode,
  searchAddressSuggestions,
} from '../../utils/googleMaps'
import { geolocationMessage, requestCurrentPosition } from '../../utils/deliveryPresentation'

export interface LocationPickerSelection {
  latitude: number
  longitude: number
  address: string | null
}

interface LocationPickerFieldProps {
  id: string
  label: string
  address: string
  onAddressChange: (address: string) => void
  onSelectLocation: (selection: LocationPickerSelection) => void
  error?: string
  placeholder?: string
}

interface SuggestionOption {
  id: string
  primary: string
  secondary: string
  prediction?: google.maps.places.PlacePrediction
  address?: string
  latitude?: number
  longitude?: number
}

interface SearchFeedback {
  tone: 'info' | 'error' | 'setup'
  message: string
}

const inputClass =
  'block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/15'

function LocationPickerField({
  id,
  label,
  address,
  onAddressChange,
  onSelectLocation,
  error,
  placeholder = 'Search for an address or landmark',
}: LocationPickerFieldProps) {
  const configured = googleMapsConfigured()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null)
  const sequenceRef = useRef(0)
  const lastInternalAddressRef = useRef(address)

  const [searchTerm, setSearchTerm] = useState('')
  const [suggestions, setSuggestions] = useState<SuggestionOption[]>([])
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [locating, setLocating] = useState(false)
  const [feedback, setFeedback] = useState<SearchFeedback | null>(null)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    // Marker drags, place selection and current-location lookup update the
    // address from outside this field, so discard any stale query dropdown.
    if (address === lastInternalAddressRef.current) return
    lastInternalAddressRef.current = address
    sequenceRef.current += 1
    sessionTokenRef.current = null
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
          if (configured) {
            await loadGoogleMaps()
            if (sequence !== sequenceRef.current) return
            if (!sessionTokenRef.current) {
              sessionTokenRef.current = new google.maps.places.AutocompleteSessionToken()
            }
            const response = await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
              input: query,
              includedRegionCodes: ['in'],
              language: 'en',
              sessionToken: sessionTokenRef.current,
            })
            if (sequence !== sequenceRef.current) return
            const options: SuggestionOption[] = []
            for (const item of response.suggestions) {
              const prediction = item.placePrediction
              if (!prediction) continue
              options.push({
                id: prediction.placeId,
                primary: prediction.mainText?.text ?? prediction.text.text,
                secondary: prediction.secondaryText?.text ?? '',
                prediction,
              })
            }
            setSuggestions(options)
            setSearching(false)
            setOpen(options.length > 0)
            setFeedback(options.length === 0
              ? { tone: 'info', message: 'No matching places found. Try a more specific address or enter it manually.' }
              : null)
            return
          }
          const results = await searchAddressSuggestions(query)
          if (sequence !== sequenceRef.current) return
          const options: SuggestionOption[] = results.map((result) => ({
            id: result.id,
            primary: result.primary,
            secondary: result.secondary,
            address: result.address,
            latitude: result.latitude,
            longitude: result.longitude,
          }))
          setSuggestions(options)
          setSearching(false)
          setOpen(options.length > 0)
          setFeedback(options.length === 0
            ? { tone: 'info', message: 'No matching places found. Try a more specific address or enter it manually.' }
            : null)
        } catch (failure) {
          if (sequence !== sequenceRef.current) return
          setSuggestions([])
          setSearching(false)
          setOpen(false)
          setFeedback({ tone: 'error', message: googleMapsErrorMessage(failure) })
        }
      })()
    }, 350)

    return () => window.clearTimeout(timer)
  }, [searchTerm, configured])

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
      sessionTokenRef.current = null
    }
  }

  async function chooseSuggestion(suggestion: SuggestionOption) {
    if (selecting) return
    sequenceRef.current += 1
    setSearching(false)
    setSelecting(true)
    setLocalError('')
    setFeedback(null)
    try {
      let resolved: { address: string; latitude: number; longitude: number } | null = null
      if (suggestion.prediction) {
        await loadGoogleMaps()
        const place = suggestion.prediction.toPlace()
        await place.fetchFields({ fields: ['formattedAddress', 'location'] })
        const location = place.location
        if (location) {
          resolved = {
            address: place.formattedAddress?.trim() || suggestion.prediction.text.text,
            latitude: location.lat(),
            longitude: location.lng(),
          }
        }
      } else if (typeof suggestion.latitude === 'number' && typeof suggestion.longitude === 'number') {
        resolved = {
          address: suggestion.address || suggestion.primary,
          latitude: suggestion.latitude,
          longitude: suggestion.longitude,
        }
      }
      if (!resolved) {
        setLocalError('That place has no map pin. Try a different address or use your current location.')
        return
      }
      onSelectLocation(resolved)
      sessionTokenRef.current = null
      setSearchTerm('')
      setSuggestions([])
      setOpen(false)
    } catch (failure) {
      setLocalError(googleMapsErrorMessage(failure))
    } finally {
      // A selection attempt ends the autocomplete session whether or not the
      // Place Details request succeeds.
      sessionTokenRef.current = null
      setSelecting(false)
    }
  }

  async function handleUseCurrentLocation() {
    if (locating || selecting) return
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
          setLocalError('Your current location was found, but no address matched it. Enter the address manually or adjust the pin.')
        }
      } catch (failure) {
        setLocalError(googleMapsErrorMessage(failure))
      }
      onSelectLocation({
        latitude: position.latitude,
        longitude: position.longitude,
        address: resolvedAddress,
      })
      sessionTokenRef.current = null
    } catch (failure) {
      setLocalError(geolocationMessage(failure instanceof Error ? failure.message : ''))
    } finally {
      setLocating(false)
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
    if (event.key === 'Enter' && open && suggestions.length > 0 && !selecting) {
      event.preventDefault()
      void chooseSuggestion(suggestions[0])
    }
  }

  const listboxId = `${id}-suggestions`
  const errorId = `${id}-error`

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
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={open && suggestions.length > 0 ? listboxId : undefined}
            aria-autocomplete="list"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            autoComplete="off"
            maxLength={300}
            placeholder={placeholder}
            className={`${inputClass} ${error ? 'border-rose-400' : ''}`}
          />
          {open && suggestions.length > 0 && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={`${label} suggestions`}
              className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
            >
              {suggestions.map((suggestion) => (
                <li key={suggestion.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    disabled={selecting}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void chooseSuggestion(suggestion)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setOpen(false)
                        inputRef.current?.focus()
                      }
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-[#FFF7ED] focus:bg-[#FFF7ED] focus:outline-none disabled:opacity-60"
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
        <button
          type="button"
          disabled={locating || selecting}
          onClick={() => void handleUseCurrentLocation()}
          className="shrink-0 rounded-xl border border-[#F97316]/40 bg-[#FFF7ED] px-4 py-2.5 text-sm font-semibold text-[#C2410C] transition hover:bg-[#FFEDD5] focus:outline-none focus:ring-4 focus:ring-[#F97316]/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {locating ? 'Locating…' : 'Use my location'}
        </button>
      </div>
      {!configured && (
        <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
          Address search uses OpenStreetMap (© OpenStreetMap contributors) while no Google Maps API key is configured.
        </p>
      )}
      {searching && (
        <p role="status" className="mt-2 flex items-center gap-2 text-xs text-slate-500">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-orange-200 border-t-[#F97316]" aria-hidden="true" />
          Searching places…
        </p>
      )}
      {selecting && <p role="status" className="mt-2 text-xs text-slate-500">Loading selected place…</p>}
      {feedback && (
        <p
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`mt-2 text-xs leading-5 ${feedback.tone === 'error'
            ? 'text-rose-700'
            : feedback.tone === 'setup'
              ? 'text-amber-800'
              : 'text-slate-500'}`}
        >
          {feedback.message}
        </p>
      )}
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-rose-700">{error}</p>}
      {localError && <p role="alert" className="mt-2 text-xs leading-5 text-rose-700">{localError}</p>}
    </div>
  )
}

export default LocationPickerField
