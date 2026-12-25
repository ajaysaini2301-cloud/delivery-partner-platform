import { useEffect, useRef, useState } from 'react'
import {
  GOOGLE_MAPS_AUTH_FAILURE_MESSAGE,
  GOOGLE_MAPS_SETUP_MESSAGE,
  googleMapsConfigured,
  googleMapsErrorMessage,
  loadGoogleMaps,
  subscribeGoogleMapsAuthFailure,
} from '../../utils/googleMaps'
import type { Coordinates } from '../../utils/googleMaps'

export interface MapPoint {
  latitude: number | null | undefined
  longitude: number | null | undefined
}

interface DeliveryMapProps {
  pickup: MapPoint
  drop?: MapPoint | null
  editable?: boolean
  onPickupChange?: (coords: Coordinates) => void
  onDropChange?: (coords: Coordinates) => void
  className?: string
}

const DEFAULT_CENTER = { lat: 22.5937, lng: 78.9629 }

function normalizedPoint(point: MapPoint | null | undefined): Coordinates | null {
  if (!point) return null
  const { latitude, longitude } = point
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

function pinIcon(letter: string, color: string, ringColor: string): google.maps.Icon {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="42" height="54" viewBox="0 0 42 54"><path d="M21 1.5C10.8 1.5 2.5 9.9 2.5 20.2 2.5 34 21 52.5 21 52.5s18.5-18.5 18.5-32.3C39.5 9.9 31.2 1.5 21 1.5Z" fill="${color}" stroke="#ffffff" stroke-width="2"/><circle cx="21" cy="20" r="11.5" fill="${ringColor}"/><text x="21" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="${color}">${letter}</text></svg>`
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new google.maps.Size(42, 54),
    anchor: new google.maps.Point(21, 52),
  }
}

function DeliveryMap({
  pickup,
  drop,
  editable = false,
  onPickupChange,
  onDropChange,
  className = 'h-80',
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<google.maps.Map | null>(null)
  const pickupMarkerRef = useRef<google.maps.Marker | null>(null)
  const dropMarkerRef = useRef<google.maps.Marker | null>(null)
  const skipNextFitRef = useRef(false)
  const skipFitTimeoutRef = useRef<number | null>(null)
  const onPickupChangeRef = useRef(onPickupChange)
  const onDropChangeRef = useRef(onDropChange)

  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [retryTick, setRetryTick] = useState(0)

  useEffect(() => {
    onPickupChangeRef.current = onPickupChange
  }, [onPickupChange])

  useEffect(() => {
    onDropChangeRef.current = onDropChange
  }, [onDropChange])

  useEffect(() => {
    let cancelled = false

    function removeMarkers() {
      if (pickupMarkerRef.current) {
        google.maps.event.clearInstanceListeners(pickupMarkerRef.current)
        pickupMarkerRef.current.setMap(null)
        pickupMarkerRef.current = null
      }
      if (dropMarkerRef.current) {
        google.maps.event.clearInstanceListeners(dropMarkerRef.current)
        dropMarkerRef.current.setMap(null)
        dropMarkerRef.current = null
      }
    }

    setError('')
    setReady(false)
    mapRef.current = null

    if (!googleMapsConfigured()) {
      setLoading(false)
      setError('')
      return
    }

    const unsubscribe = subscribeGoogleMapsAuthFailure(() => {
      if (cancelled) return
      removeMarkers()
      mapRef.current = null
      setReady(false)
      setLoading(false)
      setError(GOOGLE_MAPS_AUTH_FAILURE_MESSAGE)
    })

    setLoading(true)
    loadGoogleMaps()
      .then(() => {
        if (cancelled) return
        const container = containerRef.current
        if (!container) {
          setLoading(false)
          setError('Google Map could not be initialized. Reload the page and try again.')
          return
        }
        const map = new google.maps.Map(container, {
          center: DEFAULT_CENTER,
          zoom: 5,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          gestureHandling: 'cooperative',
        })
        mapRef.current = map
        setReady(true)
        setLoading(false)
      })
      .catch((failure) => {
        if (cancelled) return
        setReady(false)
        setLoading(false)
        setError(googleMapsErrorMessage(failure))
      })

    return () => {
      cancelled = true
      unsubscribe()
      if (skipFitTimeoutRef.current !== null) {
        window.clearTimeout(skipFitTimeoutRef.current)
        skipFitTimeoutRef.current = null
      }
      skipNextFitRef.current = false
      removeMarkers()
      mapRef.current = null
    }
  }, [retryTick])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return

    const pickupPoint = normalizedPoint(pickup)
    const dropPoint = normalizedPoint(drop)

    function syncMarker(
      kind: 'pickup' | 'drop',
      markerRef: { current: google.maps.Marker | null },
      point: Coordinates | null,
    ) {
      const existing = markerRef.current
      if (!point) {
        if (existing) {
          google.maps.event.clearInstanceListeners(existing)
          existing.setMap(null)
          markerRef.current = null
        }
        return
      }
      if (existing) {
        existing.setPosition({ lat: point.latitude, lng: point.longitude })
        existing.setDraggable(Boolean(editable))
        return
      }
      const marker = new google.maps.Marker({
        map,
        position: { lat: point.latitude, lng: point.longitude },
        title: kind === 'pickup' ? 'Pickup point' : 'Drop-off point',
        icon: kind === 'pickup'
          ? pinIcon('P', '#F97316', '#FFF7ED')
          : pinIcon('D', '#0F172A', '#F1F5F9'),
        draggable: Boolean(editable),
        zIndex: kind === 'pickup' ? 2 : 1,
      })
      if (editable) {
        marker.addListener('dragend', () => {
          const position = marker.getPosition()
          if (!position) return
          skipNextFitRef.current = true
          if (skipFitTimeoutRef.current !== null) {
            window.clearTimeout(skipFitTimeoutRef.current)
          }
          skipFitTimeoutRef.current = window.setTimeout(() => {
            skipNextFitRef.current = false
            skipFitTimeoutRef.current = null
          }, 400)
          const next = { latitude: position.lat(), longitude: position.lng() }
          if (kind === 'pickup') onPickupChangeRef.current?.(next)
          else onDropChangeRef.current?.(next)
        })
      }
      markerRef.current = marker
    }

    syncMarker('pickup', pickupMarkerRef, pickupPoint)
    syncMarker('drop', dropMarkerRef, dropPoint)

    if (skipNextFitRef.current) {
      skipNextFitRef.current = false
      if (skipFitTimeoutRef.current !== null) {
        window.clearTimeout(skipFitTimeoutRef.current)
        skipFitTimeoutRef.current = null
      }
      return
    }

    if (pickupPoint && dropPoint) {
      const bounds = new google.maps.LatLngBounds()
      bounds.extend({ lat: pickupPoint.latitude, lng: pickupPoint.longitude })
      bounds.extend({ lat: dropPoint.latitude, lng: dropPoint.longitude })
      map.fitBounds(bounds, 48)
    } else {
      const onlyPoint = pickupPoint ?? dropPoint
      if (onlyPoint) {
        map.panTo({ lat: onlyPoint.latitude, lng: onlyPoint.longitude })
        if ((map.getZoom() ?? 0) < 13) map.setZoom(14)
      }
    }
  }, [ready, pickup.latitude, pickup.longitude, drop?.latitude, drop?.longitude, editable])

  const hasPoint = normalizedPoint(pickup) !== null || normalizedPoint(drop) !== null

  if (!googleMapsConfigured()) {
    return (
      <div className={`relative overflow-hidden rounded-2xl border border-[#FED7AA] bg-[#F9FAFB] ${className}`}>
        <div
          role="alert"
          className="flex h-full min-h-56 flex-col items-center justify-center gap-3 px-5 py-8 text-center"
        >
          <span
            className="grid h-10 w-10 place-items-center rounded-full bg-[#FFF7ED] text-lg font-bold text-[#F97316]"
            aria-hidden="true"
          >
            !
          </span>
          <p className="text-sm font-semibold text-slate-900">Map setup required</p>
          <p className="max-w-lg text-sm leading-6 text-slate-600">{GOOGLE_MAPS_SETUP_MESSAGE}</p>
        </div>
      </div>
    )
  }

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-[#FED7AA] bg-[#F9FAFB] ${className}`}>
      {error ? (
        <div role="alert" className="flex h-full min-h-56 flex-col items-center justify-center gap-3 px-5 py-8 text-center">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-[#FFF7ED] text-lg font-bold text-[#F97316]" aria-hidden="true">!</span>
          <p className="text-sm font-semibold text-slate-900">Map unavailable</p>
          <p className="max-w-lg text-sm leading-6 text-slate-600">{error}</p>
          {googleMapsConfigured() && error !== GOOGLE_MAPS_AUTH_FAILURE_MESSAGE && (
            <button
              type="button"
              onClick={() => {
                setError('')
                setLoading(true)
                setRetryTick((current) => current + 1)
              }}
              className="rounded-xl border border-[#F97316]/40 bg-[#FFF7ED] px-4 py-2 text-sm font-semibold text-[#C2410C] transition hover:bg-[#FFEDD5] focus:outline-none focus:ring-4 focus:ring-[#F97316]/20"
            >
              Try again
            </button>
          )}
        </div>
      ) : (
        <>
          <div ref={containerRef} role="region" aria-label="Delivery pickup and drop-off map" className="h-full w-full" />
          {loading && (
            <div className="absolute inset-0 grid place-items-center bg-[#F9FAFB]/90">
              <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-orange-200 border-t-[#F97316]" aria-hidden="true" />
                Loading Google Map…
              </p>
            </div>
          )}
          {!loading && !hasPoint && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
              <p className="rounded-full bg-white/95 px-3 py-1.5 text-center text-xs font-medium text-slate-600 shadow">
                Select pickup and drop-off addresses to place markers.
              </p>
            </div>
          )}
          {editable && !loading && hasPoint && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow">
              Drag a marker to adjust its point
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default DeliveryMap
