import type { AuthUser } from '../api'

export type KycStatus =
  | 'not_submitted'
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'resubmission_required'

export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export type Gender = 'male' | 'female' | 'other'

export type DocumentType = 'aadhaar' | 'pan' | 'address_proof'

export interface ProfileAccount {
  full_name: string
  email: string | null
  mobile: string | null
}

export interface PartnerProfile {
  date_of_birth: string
  gender: Gender
  address_line: string
  city: string
  state: string
  pincode: string
  has_profile_photo: boolean
  editable: boolean
  created_at: string
  updated_at: string
}

export interface ProfileCompletion {
  completed: boolean
  percentage: number
  missing_fields: string[]
  required_fields: string[]
}

export interface KycSummary {
  status: KycStatus
  approval_status: ApprovalStatus
}

export interface PartnerProfileResponse {
  account: ProfileAccount
  profile: PartnerProfile | null
  profile_completion: ProfileCompletion
  kyc: KycSummary
}

export interface PartnerProfileInput {
  date_of_birth: string
  gender: Gender
  address_line: string
  city: string
  state: string
  pincode: string
}

export interface KycDocument {
  id: number
  document_type: DocumentType
  version: number
  mime_type: string
  file_size_bytes: number
  has_document_number: boolean
  is_required: boolean
  needs_replacement: boolean
  uploaded_at: string
}

export interface KycReview {
  from_status: KycStatus
  to_status: KycStatus
  reason: string | null
  required_document_types: DocumentType[]
  created_at: string
}

export interface PartnerKycResponse {
  status: KycStatus
  approval_status: ApprovalStatus
  required_document_types: DocumentType[]
  supported_document_types: DocumentType[]
  documents: KycDocument[]
  outstanding_document_types: DocumentType[]
  replacement_required_document_types: DocumentType[]
  latest_review: KycReview | null
  profile_required: boolean
  profile_complete: boolean
  profile_missing_fields: string[]
  can_edit_profile: boolean
  can_upload: boolean
  can_submit: boolean
  submitted_at: string | null
}

export interface UploadProgress {
  loaded: number
  total: number | null
  percent: number | null
}

export interface PartnerOutletContext {
  user: AuthUser
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}
