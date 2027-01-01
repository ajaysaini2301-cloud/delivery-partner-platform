import type { ApprovalStatus, DocumentType, Gender, KycStatus } from '../types/partner'

export const KYC_STATUS_LABELS: Record<KycStatus, string> = {
  not_submitted: 'Not submitted',
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under review',
  approved: 'Approved',
  rejected: 'Rejected',
  resubmission_required: 'Resubmission required',
}

export const KYC_STATUS_STYLES: Record<KycStatus, string> = {
  not_submitted: 'bg-stone-100 text-stone-600',
  draft: 'bg-amber-50 text-amber-800',
  submitted: 'bg-amber-100 text-amber-800',
  under_review: 'bg-[#FFF1E4] text-[#C2410C]',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
  resubmission_required: 'bg-orange-100 text-orange-800',
}

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Approval pending',
  approved: 'Partner approved',
  rejected: 'Partner rejected',
}

export const APPROVAL_STATUS_STYLES: Record<ApprovalStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
}

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  aadhaar: 'Aadhaar card',
  pan: 'PAN card',
  address_proof: 'Address proof',
}

export const DOCUMENT_TYPE_DESCRIPTIONS: Record<DocumentType, string> = {
  aadhaar: 'Upload a clear PDF, JPEG, or PNG copy of your Aadhaar card and enter the 12-digit number.',
  pan: 'Upload a clear PDF, JPEG, or PNG copy of your PAN card and enter the 10-character PAN.',
  address_proof: 'Upload a PDF, JPEG, or PNG document showing your current address, such as a utility bill or rental agreement.',
}

export const GENDER_LABELS: Record<Gender, string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
}

export const PROFILE_FIELD_LABELS: Record<string, string> = {
  date_of_birth: 'Date of birth',
  gender: 'Gender',
  address_line: 'Address',
  city: 'City',
  state: 'State',
  pincode: 'Pincode',
  profile_photo: 'Profile photo',
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
    }
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function fileTypeLabel(mimeType: string): string {
  switch (mimeType) {
    case 'application/pdf':
      return 'PDF'
    case 'image/jpeg':
      return 'JPEG'
    case 'image/png':
      return 'PNG'
    case 'image/webp':
      return 'WebP'
    default:
      return 'File'
  }
}

export function fileExtensionForMime(mimeType: string): string {
  switch (mimeType) {
    case 'application/pdf':
      return '.pdf'
    case 'image/jpeg':
      return '.jpg'
    case 'image/png':
      return '.png'
    case 'image/webp':
      return '.webp'
    default:
      return ''
  }
}

export function partnerErrorMessage(code: string): string {
  switch (code) {
    case 'network_error':
      return 'Could not reach the server. Check that the backend is running and try again.'
    case 'request_failed':
      return 'We could not complete that request. Please try again.'
    case 'unauthenticated':
      return 'Your session has expired. Please log in again.'
    case 'account_unavailable':
      return 'This account is not available. Please contact an administrator.'
    case 'role_not_assigned':
    case 'active_role_required':
      return 'This account does not have access to the partner workspace.'
    case 'invalid_profile_data':
      return 'Some profile details are invalid. Review the fields and try again.'
    case 'account_fields_read_only':
      return 'Full name and verified contact details can only be changed from your account.'
    case 'kyc_locked':
      return 'Profile and KYC changes are locked in the current KYC status.'
    case 'profile_required':
      return 'Save your partner profile details first.'
    case 'profile_incomplete':
      return 'Complete your profile and upload a profile photo before submitting KYC.'
    case 'required_documents_missing':
      return 'Upload or replace every required document before submitting KYC.'
    case 'document_required':
    case 'file_required':
      return 'Choose a file to upload.'
    case 'file_too_large':
    case 'request_entity_too_large':
      return 'The selected file is too large.'
    case 'invalid_document_type':
      return 'Choose a supported document type.'
    case 'invalid_document_number':
      return 'Enter a valid Aadhaar or PAN number.'
    case 'document_number_not_supported':
      return 'Address proof does not take a document number.'
    case 'unsupported_file_type':
      return 'That file type is not supported. Check the allowed formats and extension.'
    case 'invalid_file_content':
      return 'The file content is invalid or does not match its file type.'
    case 'duplicate_document_number':
      return 'This document number is already linked to another current KYC document.'
    case 'document_not_found':
      return 'That KYC document could not be found.'
    case 'document_file_unavailable':
      return 'The KYC document file is currently unavailable.'
    case 'profile_photo_not_found':
      return 'The profile photo is not available. Upload a new photo.'
    case 'partner_approval_required':
      return 'Partner operations unlock after admin approval of your KYC application and switching your active role to Delivery Partner.'
    case 'invalid_kyc_transition':
      return 'That KYC status change is not allowed right now.'
    case 'server_configuration_error':
    case 'internal_server_error':
      return 'The server could not complete that request. Please try again later.'
    default:
      return 'We could not complete that request. Please try again.'
  }
}
