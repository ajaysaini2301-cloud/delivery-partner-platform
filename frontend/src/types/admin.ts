import type {
  PartnerService,
  ServiceApprovalStatus,
  ServiceReviewEntry,
} from './catalog'
import type { ApprovalStatus, DocumentType, Gender, KycStatus } from './partner'

export type ReviewTargetStatus =
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'resubmission_required'

export interface AdminAccount {
  id: number
  full_name: string
  email: string
  mobile: string
}

export interface AdminApplicationListItem {
  user_id: number
  full_name: string
  email: string | null
  mobile: string | null
  city: string
  state: string
  kyc_status: KycStatus
  approval_status: ApprovalStatus
  submitted_at: string | null
  updated_at: string
  has_profile_photo: boolean
  service_approval_status: ServiceApprovalStatus | null
}

export interface AdminPagination {
  total: number
  limit: number
  offset: number
  has_more: boolean
}

export interface AdminApplicationListResponse {
  items: AdminApplicationListItem[]
  pagination: AdminPagination
  filters: {
    status: KycStatus | null
    search: string | null
  }
}

export interface AdminApplicationSummaryResponse {
  status_counts: Record<KycStatus, number>
  total: number
  search: string | null
}

export interface AdminKycDocument {
  id: number
  document_type: DocumentType
  version: number
  mime_type: string
  file_size_bytes: number
  has_document_number: boolean
  uploaded_at: string
}

export interface AdminReviewRecord {
  id: number
  reviewer_user_id: number
  reviewer_full_name: string
  from_status: KycStatus
  to_status: ReviewTargetStatus
  reason: string | null
  required_document_types: DocumentType[]
  created_at: string
}

export interface AdminApplicationService extends PartnerService {
  history: ServiceReviewEntry[]
  allowed_actions: ('approve' | 'reject' | 'suspend')[]
}

export interface AdminPartnerApplication {
  user_id: number
  account: {
    full_name: string
    email: string | null
    mobile: string | null
  }
  profile: {
    date_of_birth: string
    gender: Gender
    address_line: string
    city: string
    state: string
    pincode: string
    has_profile_photo: boolean
    profile_photo_mime_type: string | null
    profile_photo_size_bytes: number | null
    profile_photo_updated_at: string | null
  }
  kyc: {
    status: KycStatus
    approval_status: ApprovalStatus
    submitted_at: string | null
    required_document_types: DocumentType[]
    supported_document_types: DocumentType[]
    documents: AdminKycDocument[]
  }
  service: AdminApplicationService | null
  reviews: AdminReviewRecord[]
  allowed_review_targets: ReviewTargetStatus[]
  created_at: string
  updated_at: string
}

export interface AdminApplicationDetailResponse {
  application: AdminPartnerApplication
}

export interface AdminReviewPayload {
  target_status: ReviewTargetStatus
  reason?: string
  required_document_types?: DocumentType[]
}

export interface AdminReviewServiceResult {
  id: number
  from_status: ServiceApprovalStatus
  to_status: ServiceApprovalStatus
  reason: string | null
}

export interface AdminReviewResult {
  id: number
  partner_profile_id: number
  reviewer_user_id: number
  from_status: KycStatus
  to_status: ReviewTargetStatus
  reason: string | null
  required_document_types: DocumentType[]
  created_at: string
  service_review: AdminReviewServiceResult | null
}

export interface AdminReviewResponse {
  review: AdminReviewResult
  application: AdminPartnerApplication
}

export interface AdminOutletContext {
  admin: AdminAccount
  onSessionExpired: () => void
}

export interface AdminDashboardStats {
  users: { customers: number; partners: number; approved_partners: number; online_partners: number }
  queues: { kyc_waiting: number; services_pending: number; reports_open: number; services_approved: number }
  requests: {
    total: number
    by_status: Record<string, number>
    last_7_days: { date: string; count: number }[]
  }
  recent_applications: { user_id: number; full_name: string; kyc_status: string; submitted_at: string | null }[]
  recent_services: {
    id: number
    service_name: string
    partner_name: string
    service_mode: 'on_site' | 'pickup_drop'
    submitted_at: string | null
  }[]
}
