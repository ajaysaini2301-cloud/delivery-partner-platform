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
  await loadGoogleMaps()
  const geocoder = new google.maps.Geocoder()
  try {
    const response = await geocoder.geocode({
      location: { lat: coords.latitude, lng: coords.longitude },
    })
    const address = response.results[0]?.formatted_address?.trim()
    return address || null
  } catch (failure) {
    const code = typeof failure === 'object' && failure !== null && 'code' in failure
      ? String((failure as { code?: unknown }).code)
      : ''
    if (code === 'ZERO_RESULTS') return null
    throw new GoogleMapsError(
      'The address could not be fetched for that map point. Check the Geocoding API configuration and try again.',
      'geocode_failed',
    )
  }
}

export function googleMapsErrorMessage(error: unknown): string {
  if (error instanceof GoogleMapsError) return error.message
  return 'Google Maps request failed. Check your connection, API key restrictions and quota, then try again.'
}
