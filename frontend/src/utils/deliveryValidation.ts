export const MIN_RADIUS_KM = 0.5
export const MAX_RADIUS_KM = 50

export interface NumberValidation {
  value: number | null
  error: string | null
}

function parseFiniteNumber(raw: string | number): number | null {
  const text = typeof raw === 'number' ? String(raw) : raw.trim()
  if (!text) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

export function parseRadiusKm(raw: string | number): NumberValidation {
  const value = parseFiniteNumber(raw)
  if (value === null || value < MIN_RADIUS_KM || value > MAX_RADIUS_KM) {
    return { value: null, error: 'Enter a radius between 0.5 and 50 km.' }
  }
  return { value, error: null }
}

export function parseLatitude(raw: string): NumberValidation {
  const value = parseFiniteNumber(raw)
  if (value === null || value < -90 || value > 90) {
    return { value: null, error: 'Enter a latitude between -90 and 90.' }
  }
  return { value, error: null }
}

export function parseLongitude(raw: string): NumberValidation {
  const value = parseFiniteNumber(raw)
  if (value === null || value < -180 || value > 180) {
    return { value: null, error: 'Enter a longitude between -180 and 180.' }
  }
  return { value, error: null }
}
