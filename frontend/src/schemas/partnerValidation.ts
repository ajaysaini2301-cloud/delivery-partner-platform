import type { DocumentType, Gender } from '../types/partner'

export const MAX_KYC_DOCUMENT_BYTES = 5 * 1024 * 1024
export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024

const GENDERS: readonly Gender[] = ['male', 'female', 'other']
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
const PLACE_NAME = /^\p{L}[\p{L} .'&-]*$/u
const PINCODE = /^[1-9][0-9]{5}$/
const AADHAAR = /^[2-9][0-9]{11}$/
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/

const KYC_ALLOWED_TYPES: Record<string, readonly string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
}

const PHOTO_ALLOWED_TYPES: Record<string, readonly string[]> = {
  ...KYC_ALLOWED_TYPES,
  'image/webp': ['.webp'],
}

export interface ProfileFormValues {
  date_of_birth: string
  gender: Gender | ''
  address_line: string
  city: string
  state: string
  pincode: string
}

export type ProfileFieldErrors = Partial<Record<keyof ProfileFormValues, string>>

function padTwo(value: number): string {
  return String(value).padStart(2, '0')
}

export function latestAdultDateOfBirth(today = new Date()): string {
  const year = today.getFullYear() - 18
  const month = today.getMonth()
  const day = today.getDate()
  const latest = new Date(year, month, day)
  if (latest.getMonth() !== month) {
    latest.setDate(0)
  }
  return `${latest.getFullYear()}-${padTwo(latest.getMonth() + 1)}-${padTwo(latest.getDate())}`
}

function validateDateOfBirth(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'Date of birth is required.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'Enter a valid date of birth.'
  const parsed = new Date(`${trimmed}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    return 'Enter a valid date of birth.'
  }
  if (trimmed < '1900-01-01') return 'Date of birth must be on or after 1 January 1900.'
  if (trimmed > latestAdultDateOfBirth()) return 'You must be at least 18 years old.'
  return undefined
}

function validateAddressLine(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'Address is required.'
  if (trimmed.length < 5 || trimmed.length > 255) {
    return 'Address must be between 5 and 255 characters.'
  }
  if (CONTROL_CHARACTERS.test(trimmed)) return 'Address contains unsupported characters.'
  const alphanumericCount = (trimmed.match(/[\p{L}\p{N}]/gu) ?? []).length
  if (alphanumericCount < 3) return 'Enter a complete street address.'
  return undefined
}

function validatePlace(value: string, label: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return `${label} is required.`
  if (trimmed.length < 2 || trimmed.length > 100 || !PLACE_NAME.test(trimmed)) {
    return `Enter a valid ${label.toLowerCase()} using 2–100 letters.`
  }
  return undefined
}

export function validatePartnerProfile(values: ProfileFormValues): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {}
  const dateOfBirth = validateDateOfBirth(values.date_of_birth)
  if (dateOfBirth) errors.date_of_birth = dateOfBirth

  if (!GENDERS.includes(values.gender as Gender)) errors.gender = 'Select a gender.'

  const address = validateAddressLine(values.address_line)
  if (address) errors.address_line = address

  const city = validatePlace(values.city, 'City')
  if (city) errors.city = city

  const state = validatePlace(values.state, 'State')
  if (state) errors.state = state

  const pincode = values.pincode.trim()
  if (!pincode) errors.pincode = 'Pincode is required.'
  else if (!PINCODE.test(pincode)) {
    errors.pincode = 'Enter a valid 6-digit Indian pincode (first digit 1–9).'
  }
  return errors
}

export function normalizeDocumentNumber(documentType: DocumentType, value: string): string {
  if (documentType === 'aadhaar') return value.replace(/[\s-]/g, '')
  if (documentType === 'pan') return value.trim().toUpperCase()
  return ''
}

export function validateDocumentNumber(documentType: DocumentType, value: string): string | undefined {
  if (documentType === 'address_proof') return undefined
  const normalized = normalizeDocumentNumber(documentType, value)
  if (!normalized) {
    return `${documentType === 'aadhaar' ? 'Aadhaar' : 'PAN'} number is required.`
  }
  if (documentType === 'aadhaar') {
    for (const character of value.trim()) {
      if (!/[0-9\s-]/.test(character)) return 'Enter digits only for the Aadhaar number.'
    }
    if (!AADHAAR.test(normalized)) {
      return 'Enter a valid 12-digit Aadhaar number (first digit 2–9).'
    }
    return undefined
  }
  if (!/^[A-Z0-9]+$/.test(normalized) || !PAN.test(normalized)) {
    return 'Enter a valid PAN in the format ABCDE1234F.'
  }
  return undefined
}

function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot >= 0 ? filename.slice(dot).toLowerCase() : ''
}

function validateFile(
  file: File,
  maxBytes: number,
  maxLabel: string,
  allowedTypes: Record<string, readonly string[]>,
  typeMessage: string,
): string | undefined {
  if (file.size === 0) return 'The selected file is empty.'
  if (file.size > maxBytes) return `The selected file must be ${maxLabel} or smaller.`
  const mime = file.type.split(';', 1)[0].trim().toLowerCase()
  const extensions = allowedTypes[mime]
  if (!extensions) return typeMessage
  const extension = fileExtension(file.name)
  if (!extension || !extensions.includes(extension)) return typeMessage
  return undefined
}

export function validateKycFile(file: File): string | undefined {
  return validateFile(
    file,
    MAX_KYC_DOCUMENT_BYTES,
    '5 MB',
    KYC_ALLOWED_TYPES,
    'Unsupported document type. Choose a PDF, JPEG, or PNG file with a matching extension.',
  )
}

export function validateProfilePhotoFile(file: File): string | undefined {
  return validateFile(
    file,
    MAX_PROFILE_PHOTO_BYTES,
    '2 MB',
    PHOTO_ALLOWED_TYPES,
    'Unsupported photo type. Choose a JPEG, PNG, or WebP file with a matching extension.',
  )
}
