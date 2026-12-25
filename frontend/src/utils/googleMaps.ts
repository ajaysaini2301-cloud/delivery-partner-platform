/// <reference types="google.maps" />

export interface MapCoordinate {
  latitude: number | null
  longitude: number | null
}

export interface Coordinates {
  latitude: number
  longitude: number
}

type GoogleMapsErrorCode =
  | 'maps_key_missing'
  | 'maps_load_failed'
  | 'maps_auth_failed'
  | 'geocode_failed'

export class GoogleMapsError extends Error {
  constructor(
    message: string,
    readonly code: GoogleMapsErrorCode,
  ) {
    super(message)
    this.name = 'GoogleMapsError'
  }
}

export const GOOGLE_MAPS_SETUP_MESSAGE =
  'Google Maps is not configured. Add VITE_GOOGLE_MAPS_API_KEY to frontend/.env, enable Maps JavaScript API, Places API (New) and Geocoding API, then restart the frontend server.'

export const GOOGLE_MAPS_AUTH_FAILURE_MESSAGE =
  'Google Maps rejected the API key. Check frontend/.env, the key restrictions (allowed HTTP referrers and APIs), billing and quota, then reload the page.'

export interface PlaceSearchResult {
  id: string
  primary: string
  secondary: string
  address: string
  latitude: number
  longitude: number
}

interface PhotonFeature {
  properties?: {
    osm_id?: number | string
    osm_type?: string
    name?: string
    housenumber?: string
    street?: string
    district?: string
    city?: string
    county?: string
    state?: string
    postcode?: string
    country?: string
  }
  geometry?: { coordinates?: [number, number] }
}

interface NominatimResult {
  display_name?: string
  lat?: string
  lon?: string
  error?: string
}

async function fetchJson(url: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } })
  } catch {
    throw new GoogleMapsError(
      'Address lookup failed. Check your internet connection and try again.',
      'geocode_failed',
    )
  }
  if (!response.ok) {
    throw new GoogleMapsError(
      'Address lookup is temporarily unavailable. Try again in a moment.',
      'geocode_failed',
    )
  }
  return response.json()
}

export async function searchAddressSuggestions(query: string, limit = 5): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim()
  if (trimmed.length < 3) return []
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=${limit}&lang=en&bbox=68,6,97,36`
  const data = (await fetchJson(url)) as { features?: PhotonFeature[] }
  const features = Array.isArray(data.features) ? data.features : []
  const results: PlaceSearchResult[] = []
  for (const feature of features) {
    const coordinates = feature.geometry?.coordinates
    if (!coordinates || coordinates.length < 2) continue
    const [longitude, latitude] = coordinates
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
    const props = feature.properties ?? {}
    const name = (props.name ?? '').trim()
    const street = [props.housenumber, props.street].filter(Boolean).join(' ').trim()
    const primary = name || street || (props.city ?? '').trim() || trimmed
    const segments = [name, street, props.district, props.city, props.state, props.postcode, props.country]
      .map((part) => (part ?? '').trim())
      .filter((part) => part.length > 0)
    const unique = segments.filter((part, index) => segments.indexOf(part) === index)
    const address = unique.length > 0 ? unique.join(', ') : primary
    const secondary = unique.filter((part) => part !== primary).join(', ')
    results.push({
      id: `${props.osm_type ?? 'osm'}-${props.osm_id ?? `${latitude},${longitude}`}-${results.length}`,
      primary,
      secondary,
      address,
      latitude,
      longitude,
    })
  }
  return results
}

async function osmGeocode(address: string): Promise<GeocodedAddress | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&accept-language=en&q=${encodeURIComponent(address)}`
  const data = (await fetchJson(url)) as NominatimResult[] | NominatimResult
  const results = Array.isArray(data) ? data : [data]
  const first = results[0]
  if (!first || first.error) return null
  const latitude = Number(first.lat)
  const longitude = Number(first.lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    address: first.display_name?.trim() || address.trim(),
    latitude,
    longitude,
  }
}

async function osmReverse(coords: Coordinates): Promise<string | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=en&lat=${coords.latitude}&lon=${coords.longitude}`
  const data = (await fetchJson(url)) as NominatimResult
  if (!data || data.error) return null
  return data.display_name?.trim() || null
}

const SCRIPT_ID = 'dpp-google-maps-script'
const CALLBACK_NAME = '__dppGoogleMapsInit'
let loadingPromise: Promise<void> | null = null
let pendingReject: ((reason: GoogleMapsError) => void) | null = null
let authFailed = false
const authFailureListeners = new Set<() => void>()

declare global {
  interface Window {
    __dppGoogleMapsInit?: () => void
    gm_authFailure?: () => void
  }
}

function googleGlobal(): { maps?: typeof google.maps } | undefined {
  return (globalThis as unknown as { google?: { maps?: typeof google.maps } }).google
}

export function googleMapsApiKey(): string {
  return (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim()
}

export function googleMapsConfigured(): boolean {
  return googleMapsApiKey().length > 0
}

export function subscribeGoogleMapsAuthFailure(listener: () => void): () => void {
  authFailureListeners.add(listener)
  if (authFailed) listener()
  return () => {
    authFailureListeners.delete(listener)
  }
}

function authFailureError(): GoogleMapsError {
  return new GoogleMapsError(GOOGLE_MAPS_AUTH_FAILURE_MESSAGE, 'maps_auth_failed')
}

function gracefullyWrapLoadError(failure: unknown): GoogleMapsError {
  if (failure instanceof GoogleMapsError) return failure
  return new GoogleMapsError(
    'Google Maps libraries could not load. Check your connection and API key restrictions, then reload the page.',
    'maps_load_failed',
  )
}

async function loadLibraries(): Promise<void> {
  const maps = googleGlobal()?.maps
  if (!maps?.importLibrary) {
    throw new GoogleMapsError('Google Maps did not initialize. Reload the page and try again.', 'maps_load_failed')
  }
  await Promise.all([
    google.maps.importLibrary('maps'),
    google.maps.importLibrary('places'),
    google.maps.importLibrary('marker'),
    google.maps.importLibrary('geocoding'),
  ])
}

export function loadGoogleMaps(): Promise<void> {
  if (!googleMapsConfigured()) {
    return Promise.reject(new GoogleMapsError(GOOGLE_MAPS_SETUP_MESSAGE, 'maps_key_missing'))
  }
  if (authFailed) return Promise.reject(authFailureError())
  if (googleGlobal()?.maps?.importLibrary) {
    return loadLibraries().catch((failure) => {
      throw gracefullyWrapLoadError(failure)
    })
  }
  if (loadingPromise) return loadingPromise

  loadingPromise = new Promise<void>((resolve, reject) => {
    pendingReject = reject
    const previous = document.getElementById(SCRIPT_ID)
    if (previous) previous.remove()

    window.gm_authFailure = () => {
      authFailed = true
      loadingPromise = null
      pendingReject?.(authFailureError())
      pendingReject = null
      authFailureListeners.forEach((listener) => listener())
    }

    const script = document.createElement('script')
    script.id = SCRIPT_ID
    script.async = true
    script.defer = true
    window.__dppGoogleMapsInit = () => {
      loadLibraries()
        .then(() => {
          pendingReject = null
          resolve()
        })
        .catch((failure) => {
          loadingPromise = null
          pendingReject = null
          script.remove()
          reject(gracefullyWrapLoadError(failure))
        })
    }
    script.onerror = () => {
      loadingPromise = null
      pendingReject = null
      script.remove()
      reject(new GoogleMapsError(
        'Google Maps could not load. Check your internet connection and API key restrictions, then try again.',
        'maps_load_failed',
      ))
    }
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey())}&v=weekly&loading=async&callback=${CALLBACK_NAME}`
    document.head.appendChild(script)
  })
  return loadingPromise
}

export async function reverseGeocode(coords: Coordinates): Promise<string | null> {
  if (googleMapsConfigured()) {
    try {
      await loadGoogleMaps()
      const geocoder = new google.maps.Geocoder()
      const response = await geocoder.geocode({
        location: { lat: coords.latitude, lng: coords.longitude },
      })
      const address = response.results[0]?.formatted_address?.trim()
      if (address) return address
    } catch {
      // Fall back to OpenStreetMap reverse geocoding below.
    }
  }
  return osmReverse(coords)
}

export interface GeocodedAddress {
  address: string
  latitude: number
  longitude: number
}

export async function geocodeAddress(address: string): Promise<GeocodedAddress | null> {
  if (googleMapsConfigured()) {
    try {
      await loadGoogleMaps()
      const geocoder = new google.maps.Geocoder()
      const response = await geocoder.geocode({ address, region: 'in' })
      const first = response.results[0]
      const location = first?.geometry?.location
      if (first && location) {
        return {
          address: first.formatted_address?.trim() || address.trim(),
          latitude: location.lat(),
          longitude: location.lng(),
        }
      }
    } catch {
      // Fall back to OpenStreetMap geocoding below.
    }
  }
  return osmGeocode(address)
}

export function googleMapsErrorMessage(error: unknown): string {
  if (error instanceof GoogleMapsError) return error.message
  return 'Google Maps request failed. Check your connection, API key restrictions and quota, then try again.'
}
