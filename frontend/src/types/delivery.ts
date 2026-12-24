import type { AuthUser } from '../api'

export type DeliveryStatus =
  | 'open' | 'reserved' | 'confirmed' | 'picked_up' | 'completed' | 'cancelled' | 'expired' | 'failed'
export type PricingMode = 'fixed' | 'negotiable'
export type TimingMode = 'now' | 'within' | 'scheduled'
export type AssignmentMode = 'selected' | 'open'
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
  status_changed_at?: string
  location: { latitude: number; longitude: number; updated_at: string; is_fresh: boolean } | null
  location_fresh_minutes: number
}

export interface NearbyPartner {
  partner_id: number
  display_name: string
  distance_km: number
}

export interface DeliveryOfferSummary {
  id: number
  partner_id: number
  partner_name: string
  status: 'pending' | 'accepted' | 'declined' | 'closed' | 'expired' | 'withdrawn'
  source: 'selected' | 'broadcast'
  distance_km: number | null
  expires_at: string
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

export interface DeliveryDetail {
  id: number
  status: DeliveryStatus
  viewer_role: PartyRole
  product_description: string
  product_notes: string | null
  pickup_address: string
  drop_address: string
  timing: Timing
  pricing_mode: PricingMode
  assignment_mode: AssignmentMode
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
  completed_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  failure_reason: string | null
  created_at: string
  updated_at: string
  counterpart: { id: number; name: string } | null
  allowed_actions: string[]
  pickup_latitude?: number
  pickup_longitude?: number
  drop_latitude?: number | null
  drop_longitude?: number | null
  pickup_code?: string
  delivery_code?: string
  offers?: DeliveryOfferSummary[]
  price_history: PriceHistoryItem[]
  events: DeliveryEvent[]
}

export interface DeliverySummary {
  id: number
  status: DeliveryStatus
  viewer_role: PartyRole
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
  assignment_mode: AssignmentMode
  partner_ids?: number[]
  radius_km?: number
}

export interface DeliveryOutletContext {
  user: AuthUser
  onLoggedOut: (message?: string, isError?: boolean) => void
}
