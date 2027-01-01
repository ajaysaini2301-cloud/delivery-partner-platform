/// <reference types="google.maps" />

export interface MapCoordinate {
  latitude: number | null
  longitude: number | null
}

export interface Coordinates {
  latitude: number
  longitude: number
}

type LocationLookupErrorCode = 'lookup_failed' | 'network_error'

export class LocationLookupError extends Error {
  constructor(
    message: string,
    readonly code: LocationLookupErrorCode,
  ) {
    super(message)
    this.name = 'LocationLookupError'
  }
}

export interface PlaceSearchResult {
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

export interface GeocodedAddress {
  address: string
  latitude: number
  longitude: number
  city?: string
  state?: string
  pincode?: string
}

interface PhotonProperties {
  osm_id?: number | string
  osm_type?: string
  name?: string
  housenumber?: string
  street?: string
  locality?: string
  district?: string
  city?: string
  county?: string
  state?: string
  postcode?: string
  country?: string
}

interface PhotonFeature {
  properties?: PhotonProperties
  geometry?: { coordinates?: [number, number] }
}

interface NominatimAddress {
  city?: string
  town?: string
  village?: string
  suburb?: string
  state_district?: string
  state?: string
  postcode?: string
}

interface NominatimResult {
  display_name?: string
  lat?: string
  lon?: string
  address?: NominatimAddress
  error?: string
}

const FETCH_TIMEOUT_MS = 12000
const INDIA_BBOX = '68,6,97,36'

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
  } catch {
    throw new LocationLookupError(
      'Address lookup failed. Check your internet connection and try again.',
      'network_error',
    )
  } finally {
    window.clearTimeout(timeout)
  }
  if (!response.ok) {
    throw new LocationLookupError(
      'Address lookup is temporarily unavailable. Try again in a moment.',
      'lookup_failed',
    )
  }
  try {
    return await response.json()
  } catch {
    throw new LocationLookupError(
      'Address lookup returned an unexpected response. Try again in a moment.',
      'lookup_failed',
    )
  }
}

function clean(value: string | undefined | null): string {
  return (value ?? '').trim()
}

function stripPincode(value: string): string {
  return value
    .replace(/\b\d{6}\b/g, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim()
}

/**
 * Photon works best with locality/landmark text and can return nothing for a
 * pasted full postal address. Generate progressively simpler fallbacks such as
 * "Vaishali Nagar, Jaipur" from "Flat 402, Shree Residency, Vaishali Nagar, Jaipur 302021".
 */
function queryVariants(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const variants: string[] = []
  const add = (value: string) => {
    const next = value.trim()
    if (next.length < 3) return
    if (!variants.some((existing) => existing.toLowerCase() === next.toLowerCase())) {
      variants.push(next)
    }
  }

  add(trimmed)
  add(stripPincode(trimmed))
  add(trimmed.replace(/\s*,\s*/g, ' '))
  add(stripPincode(trimmed.replace(/\s*,\s*/g, ' ')))

  if (trimmed.includes(',')) {
    const parts = trimmed
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (let index = 1; index < parts.length; index += 1) {
      const remaining = parts.slice(index).join(', ')
      add(remaining)
      add(stripPincode(remaining))
      if (index >= 1 && parts.length - index >= 2) {
        const lastTwo = parts.slice(-2).join(', ')
        add(lastTwo)
        add(stripPincode(lastTwo))
      }
    }
    // Also try a compact keyword query with punctuation removed.
    add(stripPincode(trimmed.replace(/[,#]/g, ' ').replace(/\s+/g, ' ')))
  }

  return variants.slice(0, 8)
}

function parsePhotonFeature(feature: PhotonFeature, fallback: string, index: number): PlaceSearchResult | null {
  const coordinates = feature.geometry?.coordinates
  if (!coordinates || coordinates.length < 2) return null
  const [longitude, latitude] = coordinates
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  const props = feature.properties ?? {}
  const name = clean(props.name)
  const street = [clean(props.housenumber), clean(props.street)].filter(Boolean).join(' ').trim()
  const primary = name || street || clean(props.city) || fallback
  const segments = [
    name,
    street,
    clean(props.district),
    clean(props.city),
    clean(props.state),
    clean(props.postcode),
    clean(props.country),
  ].filter((part) => part.length > 0)
  const unique = segments.filter((part, position) => segments.indexOf(part) === position)
  const address = unique.length > 0 ? unique.join(', ') : primary
  const secondary = unique.filter((part) => part !== primary).join(', ')
  const city = clean(props.city) || clean(props.locality) || clean(props.district) || clean(props.county)
  const state = clean(props.state)
  const pincode = clean(props.postcode)
  return {
    id: `${props.osm_type ?? 'osm'}-${props.osm_id ?? `${latitude},${longitude}`}-${index}`,
    primary,
    secondary,
    address,
    latitude,
    longitude,
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(pincode ? { pincode } : {}),
  }
}

async function photonSearch(query: string, limit: number): Promise<PlaceSearchResult[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=${limit}&lang=en&bbox=${INDIA_BBOX}`
  const data = (await fetchJson(url)) as { features?: PhotonFeature[] }
  const features = Array.isArray(data.features) ? data.features : []
  const results: PlaceSearchResult[] = []
  for (const feature of features) {
    const parsed = parsePhotonFeature(feature, query, results.length)
    if (parsed) results.push(parsed)
  }
  return results
}

export async function searchAddressSuggestions(query: string, limit = 5): Promise<PlaceSearchResult[]> {
  const variants = queryVariants(query)
  for (const variant of variants) {
    const results = await photonSearch(variant, limit)
    if (results.length > 0) return results
  }
  return []
}

async function nominatimSearch(address: string): Promise<GeocodedAddress | null> {
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1` +
    `&countrycodes=in&accept-language=en&q=${encodeURIComponent(address)}`
  const data = (await fetchJson(url)) as NominatimResult[] | NominatimResult
  const results = Array.isArray(data) ? data : [data]
  const first = results[0]
  if (!first || first.error) return null
  const latitude = Number(first.lat)
  const longitude = Number(first.lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  const details = first.address
  const city = clean(details?.city) || clean(details?.town) || clean(details?.village) || clean(details?.suburb)
  const state = clean(details?.state)
  const pincode = clean(details?.postcode)
  return {
    address: clean(first.display_name) || address.trim(),
    latitude,
    longitude,
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(pincode ? { pincode } : {}),
  }
}

export async function geocodeAddress(address: string): Promise<GeocodedAddress | null> {
  const variants = queryVariants(address)
  for (const variant of variants) {
    const results = await photonSearch(variant, 1)
    const first = results[0]
    if (first) {
      return {
        address: first.address || variant,
        latitude: first.latitude,
        longitude: first.longitude,
        ...(first.city ? { city: first.city } : {}),
        ...(first.state ? { state: first.state } : {}),
        ...(first.pincode ? { pincode: first.pincode } : {}),
      }
    }
  }
  for (const variant of variants.slice(0, 3)) {
    try {
      const result = await nominatimSearch(variant)
      if (result) return result
    } catch {
      // Try the next fallback query; the caller still gets a clear error if all fail.
    }
  }
  return null
}

async function photonReverse(coords: Coordinates): Promise<string | null> {
  const url = `https://photon.komoot.io/reverse?lat=${coords.latitude}&lon=${coords.longitude}&lang=en&limit=1`
  const data = (await fetchJson(url)) as { features?: PhotonFeature[] }
  const first = Array.isArray(data.features) ? data.features[0] : undefined
  if (!first) return null
  const parsed = parsePhotonFeature(first, '', 0)
  return parsed?.address ?? null
}

async function nominatimReverse(coords: Coordinates): Promise<string | null> {
  const url =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18` +
    `&accept-language=en&lat=${coords.latitude}&lon=${coords.longitude}`
  const data = (await fetchJson(url)) as NominatimResult
  if (!data || data.error) return null
  return clean(data.display_name) || null
}

export async function reverseGeocode(coords: Coordinates): Promise<string | null> {
  try {
    const address = await nominatimReverse(coords)
    if (address) return address
  } catch {
    // Fall back to Photon reverse geocoding below.
  }
  try {
    return await photonReverse(coords)
  } catch {
    return null
  }
}

export function locationErrorMessage(error: unknown): string {
  if (error instanceof LocationLookupError) return error.message
  if (error instanceof Error && error.message) return error.message
  return 'Address lookup failed. Check your internet connection and try again.'
}
