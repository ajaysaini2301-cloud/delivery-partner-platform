import type { PartnerCard, SendLimits, ServiceMode } from './delivery'
import type { KycStatus } from './partner'

export type VehicleType = 'bicycle' | 'two_wheeler' | 'three_wheeler' | 'car' | 'van' | 'truck'
export type PriceUnit = 'per_job' | 'per_hour' | 'per_visit' | 'per_day' | 'per_km'
export type ServiceApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended'

export interface ServiceCapabilities {
  vehicle_type?: VehicleType
  max_load_kg?: number
}

/** The Partner's own service (one per Partner account). */
export interface PartnerService {
  id: number
  service_name: string
  description: string
  service_mode: ServiceMode
  service_mode_label: string
  experience_years: number | null
  price_amount: string | null
  price_unit: PriceUnit | null
  service_radius_km: number
  base_address: string | null
  base_latitude: number | null
  base_longitude: number | null
  working_hours: string | null
  max_concurrent_jobs: number
  accepting_work: boolean
  capabilities: ServiceCapabilities
  approval_status: ServiceApprovalStatus
  submitted_at: string
  reviewed_at: string | null
  review_reason: string | null
  updated_at: string
}

export interface PartnerServiceInput {
  service_name: string
  description: string
  service_mode: ServiceMode
  experience_years: number | null
  price_amount?: string
  price_unit?: PriceUnit
  service_radius_km: number
  base_address?: string
  base_latitude?: number
  base_longitude?: number
  working_hours: string
  max_concurrent_jobs: number
  accepting_work: boolean
  capabilities: ServiceCapabilities
}

export interface ServiceReviewEntry {
  from_status: ServiceApprovalStatus
  to_status: ServiceApprovalStatus
  reason: string | null
  created_at: string
}

export interface ReviewSummary {
  rating_avg: number | null
  rating_count: number
  recent: { rating: number; comment: string | null; created_at: string }[]
}

export interface OwnServiceResponse {
  service: PartnerService | null
  history: ServiceReviewEntry[]
  reviews: ReviewSummary
  completed_jobs: number
  kyc_status: KycStatus | null
}

export interface MatchedPartner extends PartnerCard {
  partner_id: number
  display_name: string
  distance_km: number
  matched_words: string[]
  offer_status: string | null
}

export interface ServiceSearchItem {
  service_key: string
  service_name: string
  service_mode: ServiceMode
  service_mode_label: string
  description: string | null
  partner_count: number
  price_from: string | null
  price_unit: PriceUnit | null
}

export interface ServiceSearchResponse {
  query: string
  service_mode: ServiceMode | null
  radius_km: number | null
  items: ServiceSearchItem[]
}

/** Approved service offered by at least one approved Partner (dropdown option). */
export interface ServiceOptionItem {
  service_key: string
  service_name: string
  service_mode: ServiceMode
  service_mode_label: string
}

export interface ServiceOptionsResponse {
  service_mode: ServiceMode | null
  items: ServiceOptionItem[]
}

export interface MatchesResponse {
  radius_km: number
  service_mode: ServiceMode
  send_limits: SendLimits
  partners: MatchedPartner[]
}

export interface AdminServiceItem extends PartnerService {
  partner_id: number
  partner_name: string
  partner_email: string | null
  partner_mobile: string | null
  partner_approval_status: string
  history?: ServiceReviewEntry[]
  allowed_actions?: ('approve' | 'reject' | 'suspend')[]
}

export interface ProblemReport {
  id: number
  request_id: number
  reporter_role: 'customer' | 'partner'
  reporter_name: string
  reason: string
  status: 'open' | 'reviewed'
  admin_note: string | null
  created_at: string
  reviewed_at: string | null
  service_label: string
  request_status: string
}
