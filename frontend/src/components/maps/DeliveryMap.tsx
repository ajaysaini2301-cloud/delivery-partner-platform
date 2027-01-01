import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Coordinates } from '../../utils/googleMaps'

export interface MapPoint {
  latitude?: number | null
  longitude?: number | null
}

interface DeliveryMapProps {
  pickup: MapPoint
  drop?: MapPoint | null
  editable?: boolean
  onPickupChange?: (coords: Coordinates) => void
  onDropChange?: (coords: Coordinates) => void
  className?: string
  pickupLetter?: string
  pickupTitle?: string
  /** Bottom hint shown while no markers are placed. Pass null to hide it. */
  emptyHint?: string | null
  ariaLabel?: string
}

const DEFAULT_CENTER: [number, number] = [22.5937, 78.9629]
const DEFAULT_ZOOM = 5
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'

function normalizedPoint(point: MapPoint | null | undefined): Coordinates | null {
  if (!point) return null
  const { latitude, longitude } = point
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

function pinIcon(letter: string, color: string, ringColor: string): L.DivIcon {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="42" height="54" viewBox="0 0 42 54"><path d="M21 1.5C10.8 1.5 2.5 9.9 2.5 20.2 2.5 34 21 52.5 21 52.5s18.5-18.5 18.5-32.3C39.5 9.9 31.2 1.5 21 1.5Z" fill="${color}" stroke="#ffffff" stroke-width="2"/><circle cx="21" cy="20" r="11.5" fill="${ringColor}"/><text x="21" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="${color}">${letter}</text></svg>`
  return L.divIcon({
    className: 'dpp-map-pin',
    html: svg,
    iconSize: [42, 54],
    iconAnchor: [21, 52],
  })
}

function DeliveryMap({
  pickup,
  drop,
  editable = false,
  onPickupChange,
  onDropChange,
  className = 'h-80',
  pickupLetter = 'P',
  pickupTitle = 'Pickup point',
  emptyHint,
  ariaLabel = 'Delivery pickup and drop-off map',
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pickupMarkerRef = useRef<L.Marker | null>(null)
  const dropMarkerRef = useRef<L.Marker | null>(null)
  const routeLineRef = useRef<L.Polyline | null>(null)
  const skipNextFitRef = useRef(false)
  const skipFitTimeoutRef = useRef<number | null>(null)
  const onPickupChangeRef = useRef(onPickupChange)
  const onDropChangeRef = useRef(onDropChange)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    onPickupChangeRef.current = onPickupChange
  }, [onPickupChange])

  useEffect(() => {
    onDropChangeRef.current = onDropChange
  }, [onDropChange])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
    })
    L.tileLayer(TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map)
    mapRef.current = map
    setReady(true)
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      window.clearTimeout(resizeTimer)
      if (skipFitTimeoutRef.current !== null) {
        window.clearTimeout(skipFitTimeoutRef.current)
        skipFitTimeoutRef.current = null
      }
      pickupMarkerRef.current = null
      dropMarkerRef.current = null
      routeLineRef.current = null
      mapRef.current = null
      setReady(false)
      map.remove()
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const activeMap: L.Map = map

    const pickupPoint = normalizedPoint(pickup)
    const dropPoint = normalizedPoint(drop)

    function removeMarker(markerRef: { current: L.Marker | null }) {
      if (markerRef.current) {
        markerRef.current.remove()
        markerRef.current = null
      }
    }

    function syncMarker(
      kind: 'pickup' | 'drop',
      markerRef: { current: L.Marker | null },
      point: Coordinates | null,
    ) {
      if (!point) {
        removeMarker(markerRef)
        return
      }
      const latlng: [number, number] = [point.latitude, point.longitude]
      if (markerRef.current) {
        if (Boolean(markerRef.current.options.draggable) === Boolean(editable)) {
          markerRef.current.setLatLng(latlng)
          return
        }
        removeMarker(markerRef)
      }
      const marker = L.marker(latlng, {
        icon:
          kind === 'pickup'
            ? pinIcon(pickupLetter, '#F25C05', '#FFF1E4')
            : pinIcon('D', '#292524', '#F5F5F4'),
        title: kind === 'pickup' ? pickupTitle : 'Drop-off point',
        draggable: Boolean(editable),
        zIndexOffset: kind === 'pickup' ? 200 : 100,
      }).addTo(activeMap)
      if (editable) {
        marker.on('dragend', () => {
          const position = marker.getLatLng()
          skipNextFitRef.current = true
          if (skipFitTimeoutRef.current !== null) {
            window.clearTimeout(skipFitTimeoutRef.current)
          }
          skipFitTimeoutRef.current = window.setTimeout(() => {
            skipNextFitRef.current = false
            skipFitTimeoutRef.current = null
          }, 500)
          const next = { latitude: position.lat, longitude: position.lng }
          if (kind === 'pickup') onPickupChangeRef.current?.(next)
          else onDropChangeRef.current?.(next)
        })
      }
      markerRef.current = marker
    }

    syncMarker('pickup', pickupMarkerRef, pickupPoint)
    syncMarker('drop', dropMarkerRef, dropPoint)

    if (routeLineRef.current) {
      routeLineRef.current.remove()
      routeLineRef.current = null
    }
    if (pickupPoint && dropPoint) {
      routeLineRef.current = L.polyline(
        [
          [pickupPoint.latitude, pickupPoint.longitude],
          [dropPoint.latitude, dropPoint.longitude],
        ],
        { color: '#F25C05', weight: 3, opacity: 0.55, dashArray: '6 8', interactive: false },
      ).addTo(activeMap)
    }

    if (skipNextFitRef.current) {
      skipNextFitRef.current = false
      if (skipFitTimeoutRef.current !== null) {
        window.clearTimeout(skipFitTimeoutRef.current)
        skipFitTimeoutRef.current = null
      }
      return
    }

    if (pickupPoint && dropPoint) {
      map.fitBounds(
        L.latLngBounds(
          [pickupPoint.latitude, pickupPoint.longitude],
          [dropPoint.latitude, dropPoint.longitude],
        ),
        { padding: [48, 48], maxZoom: 15, animate: false },
      )
    } else {
      const onlyPoint = pickupPoint ?? dropPoint
      if (onlyPoint) {
        map.setView([onlyPoint.latitude, onlyPoint.longitude], Math.max(map.getZoom(), 14), {
          animate: false,
        })
      } else {
        map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false })
      }
    }
  }, [ready, pickup.latitude, pickup.longitude, drop?.latitude, drop?.longitude, editable, pickupLetter, pickupTitle])

  const hasPoint = normalizedPoint(pickup) !== null || normalizedPoint(drop) !== null

  return (
    <div className={`relative isolate overflow-hidden rounded-2xl border border-orange-200 bg-[#FAF7F3] ${className}`}>
      <div ref={containerRef} role="region" aria-label={ariaLabel} className="h-full w-full" />
      {!hasPoint && emptyHint !== null && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[500] flex justify-center px-3">
          <p className="rounded-full bg-white/95 px-3 py-1.5 text-center text-xs font-medium text-slate-600 shadow">
            {emptyHint ?? 'Select pickup and drop-off addresses to place markers.'}
          </p>
        </div>
      )}
      {editable && hasPoint && (
        <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-lg bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow">
          Drag a marker to adjust its point
        </div>
      )}
    </div>
  )
}

export default DeliveryMap
