import type { AuthUser } from '../api'

export type DeliveryStatus =
  | 'open' | 'reserved' | 'confirmed' | 'picked_up' | 'in_progress' | 'completion_submitted'
  | 'completed' | 'cancelled' | 'expired' | 'failed'
export type EngagementMode = 'instant' | 'quote'
export type PricingMode = 'fixed' | 'negotiable'
export type TimingMode = 'now' | 'within' | 'scheduled' | 'flexible'
export type AssignmentMode = 'single' | 'selected' | 'open'
export type ServiceMode = 'on_site' | 'pickup_drop'
export type PartyRole = 'customer' | 'partner'
export type AvailabilityStatus = 'offline' | 'online' | 'busy'

export interface Timing {
  mode: TimingMode
  within_minutes: number | null
  scheduled_at: string | null
}

export interface AvailabilityResponse {
  status: AvailabilityStatus
  stored_status: 'offline' | 'online'
  online: boolean
  work_status: 'available' | 'busy'
  stored_work_status: 'available' | 'busy'
  status_changed_at?: string
  location: { latitude: number; longitude: number; updated_at: string; is_fresh: boolean } | null
  location_fresh_minutes: number
  schedule: WorkSchedule
}

export interface WorkSchedule {
  enabled: boolean
  working_days: number[]
  start_time: string
  end_time: string
  timezone: 'Asia/Kolkata'
}

export interface NearbyPartner {
  partner_id: number
  display_name: string
  distance_km: number
}

export type OfferStatus =
  | 'pending' | 'interested' | 'standby' | 'accepted' | 'declined' | 'closed' | 'expired' | 'withdrawn'

/** What a Customer sees to compare Partners: their own approved service and platform history. */
export interface PartnerCard {
  service_name: string | null
  service_description: string | null
  service_mode: ServiceMode | null
  experience_years: number | null
  price_amount: string | null
  price_unit: string | null
  working_hours: string | null
  service_radius_km: number | null
  city: string | null
  state: string | null
  partner_since: string | null
  working_days: number[]
  start_time: string | null
  end_time: string | null
  availability_status: 'available' | 'working' | 'offline'
  online?: boolean
  work_status?: 'available' | 'busy'
  recent_reviews: Array<{ rating: number; comment: string | null; created_at: string | null }>
  capabilities: { vehicle_type?: string; max_load_kg?: number }
  service_approved: boolean
  rating_avg: number | null
  rating_count: number
  completed_jobs: number
  kyc_verified: boolean
  has_profile_photo: boolean
}

export type ServicePartnerSort = 'nearby' | 'fee_asc' | 'fee_desc' | 'best_profile' | 'best_reviews'

/** A Partner offering the request's selected service, with eligibility for single selection. */
export interface ServicePartnerItem extends PartnerCard {
  partner_id: number
  display_name: string
  distance_km: number | null
  selectable: boolean
  ineligible_reason: string | null
  offer_status: OfferStatus | null
}

export interface ServicePartnerActiveOffer {
  offer_id: number
  partner_id: number
  partner_name: string
  status: OfferStatus
  expires_at: string | null
}

export interface ServicePartnersResponse {
  request_id: number
  service_mode: ServiceMode
  service_label: string
  service_key: string
  service_name: string
  radius_km: number | null
  sort: ServicePartnerSort
  active_offer: ServicePartnerActiveOffer | null
  partners: ServicePartnerItem[]
}

export interface ServicePartnerSelectionResult {
  offer_id: number
  request: DeliveryDetail
}

export interface SendLimits {
  mode: 'single' | 'multiple' | 'broadcast' | 'service' | null
  live: number
  max: number | null
  remaining: number
}

export interface DeliveryOfferSummary {
  id: number
  partner_id: number
  partner_name: string
  status: OfferStatus
  source: 'selected' | 'broadcast' | 'service'
  distance_km: number | null
  expires_at: string
  quote_amount: string | null
  message: string | null
  interested_at: string | null
  partner: PartnerCard | null
}

export interface AgreementVersion {
  id: number
  version: number
  proposer_role: PartyRole
  price: string
  scope: string
  start_at: string | null
  expected_completion_date: string | null
  materials: 'customer' | 'partner' | 'shared' | null
  extra_terms: string | null
  status: 'proposed' | 'accepted' | 'countered' | 'superseded' | 'void'
  accepted_at: string | null
  created_at: string
}

export interface AgreementState {
  current: AgreementVersion | null
  pending: AgreementVersion | null
  history: AgreementVersion[]
  rounds_used: number
  max_rounds: number
}

export interface ReviewInfo {
  rating: number
  comment: string | null
  created_at: string
}

export interface PriceHistoryItem {
  id: number
  proposer_role: PartyRole
  amount: string
  created_at: string
}

export interface DeliveryEvent {
  id: number
  event_type: string
  details: Record<string, unknown>
  created_at: string
}

export interface RequestAttachment {
  id: number
  mime_type: string
  file_name: string
}

export interface DeliveryDetail {
  id: number
  status: DeliveryStatus
  viewer_role: PartyRole
  service_mode: ServiceMode
  service_label: string
  service_key: string | null
  service_name: string | null
  engagement_mode: EngagementMode
  location_model: 'route' | 'work_site'
  title: string | null
  details: string | null
  work_locality: string | null
  work_address?: string
  work_latitude?: number
  work_longitude?: number
  product_description: string
  product_notes: string | null
  pickup_address: string
  drop_address: string
  timing: Timing
  pricing_mode: PricingMode
  assignment_mode: AssignmentMode | null
  initial_price: string
  current_price: string
  agreed_price: string | null
  last_proposed_by: PartyRole
  negotiation_rounds: number
  max_negotiation_rounds: number
  expires_at: string
  reservation_expires_at: string | null
  confirmed_at: string | null
  picked_up_at: string | null
  started_at: string | null
  completion_submitted_at: string | null
  completion_note: string | null
  completed_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  failure_reason: string | null
  created_at: string
  updated_at: string
  counterpart: { id: number; name: string } | null
  agreement: AgreementState | null
  review: ReviewInfo | null
  attachments: RequestAttachment[]
  allowed_actions: string[]
  action_requirements: Record<string, 'reason_required'>
  pickup_latitude?: number
  pickup_longitude?: number
  drop_latitude?: number | null
  drop_longitude?: number | null
  pickup_code?: string
  delivery_code?: string
  offers?: DeliveryOfferSummary[]
  partner_service?: PartnerCard | null
  send_limits?: SendLimits
  price_history: PriceHistoryItem[]
  events: DeliveryEvent[]
}

export interface PartnerConversation {
  request_id: number
  customer_id: number
  customer_name: string
  title: string
  status: DeliveryStatus
  engagement_mode: EngagementMode
  last_message: string
  last_message_at: string
  last_message_mine: boolean
  can_send: boolean
  has_job_access: boolean
}

export interface DeliverySummary {
  id: number
  status: DeliveryStatus
  viewer_role: PartyRole
  service_mode: ServiceMode
  service_label: string
  service_key: string | null
  service_name: string | null
  engagement_mode: EngagementMode
  title: string | null
  work_locality: string | null
  product_description: string
  pickup_address: string
  drop_address: string
  pricing_mode: PricingMode
  initial_price: string
  current_price: string
  agreed_price: string | null
  timing: Timing
  created_at: string
  updated_at: string
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface PartnerOffer {
  offer_id: number
  request_id: number
  offer_status: string
  source: string
  service_key: string | null
  service_name: string | null
  distance_km: number | null
  expires_at: string
  created_at: string
  request_status: DeliveryStatus
  product_description: string
  pickup_address: string
  drop_address: string
  pricing_mode: PricingMode
  price: string
  timing: Timing
  customer_name: string
  service_mode: ServiceMode
  service_label: string
  engagement_mode: EngagementMode
  assignment_mode: AssignmentMode | null
  /** "reserve": accepting books the request; "interest": the Customer confirms one of several Partners. */
  accept_behaviour: 'reserve' | 'interest'
  product_notes: string | null
  title: string | null
  details: string | null
  work_locality: string | null
  budget: string | null
  quote_amount: string | null
  message: string | null
  interested_at: string | null
  attachments?: RequestAttachment[]
}

export interface PartnerOfferDetail extends PartnerOffer {
  attachments: RequestAttachment[]
  can_accept: boolean
  can_decline: boolean
  can_withdraw_interest: boolean
  can_message: boolean
  is_connected: boolean
}

export interface CreateQuoteRequestInput {
  service_mode: 'on_site'
  title: string
  details: string
  work_address: string
  work_locality: string
  work_latitude: number
  work_longitude: number
  timing_mode: 'flexible' | 'scheduled'
  scheduled_at?: string
  budget?: string
  radius_km?: number
  service_key?: string
}

export interface AgreementInput {
  price: string
  scope: string
  start_at?: string
  expected_completion_date?: string
  materials?: 'customer' | 'partner' | 'shared'
  extra_terms?: string
}

export interface ChatMessage {
  id: number
  sender_id: number
  sender_name: string
  body: string
  created_at: string
  mine: boolean
}

export interface NotificationItem {
  id: number
  request_id: number | null
  event_type: string
  title: string
  body: string
  is_read: boolean
  created_at: string
}

export interface CreateRequestInput {
  product_description: string
  product_notes?: string
  pickup_address: string
  pickup_latitude: number
  pickup_longitude: number
  drop_address: string
  drop_latitude: number
  drop_longitude: number
  timing_mode: TimingMode
  within_minutes?: number
  scheduled_at?: string
  pricing_mode: PricingMode
  price: string
  assignment_mode?: AssignmentMode
  partner_ids?: number[]
  radius_km?: number
  service_key?: string
}

export interface DeliveryOutletContext {
  user: AuthUser
  onLoggedOut: (message?: string, isError?: boolean) => void
}
