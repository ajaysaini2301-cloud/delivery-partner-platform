import type { DeliveryStatus, DeliverySummary, PartnerOffer, Timing } from '../types/delivery'

export const STATUS_LABELS: Record<DeliveryStatus, string> = {
  open: 'Finding a partner',
  reserved: 'Partner accepted - agree on price',
  confirmed: 'Confirmed - awaiting pickup',
  picked_up: 'Out for delivery',
  in_progress: 'Work in progress',
  completion_submitted: 'Awaiting completion confirmation',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Delivery failed',
}

export const STATUS_STYLES: Record<DeliveryStatus, string> = {
  open: 'bg-amber-100 text-amber-800',
  reserved: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-[#FFF1E4] text-[#C2410C]',
  picked_up: 'bg-[#FFF1E4] text-[#C2410C]',
  in_progress: 'bg-[#FFF1E4] text-[#C2410C]',
  completion_submitted: 'bg-amber-100 text-amber-800',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-stone-200 text-stone-700',
  expired: 'bg-stone-200 text-stone-700',
  failed: 'bg-rose-100 text-rose-800',
}

export const TERMINAL_STATUSES: DeliveryStatus[] = ['completed', 'cancelled', 'expired', 'failed']

export function formatMoney(value: string | null | undefined): string {
  return value === null || value === undefined ? '-' : `Rs ${value}`
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString()
}

export function googleMapsDirectionsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${latitude},${longitude}`)}`
}

export function describeTiming(timing: Timing): string {
  if (timing.mode === 'now') return 'As soon as possible'
  if (timing.mode === 'within') return `Within ${timing.within_minutes} minutes`
  if (timing.mode === 'flexible') return 'Flexible timing'
  return `Scheduled for ${formatDateTime(timing.scheduled_at)}`
}

export const EVENT_LABELS: Record<string, string> = {
  request_created: 'Request created',
  offers_sent: 'Request sent to partners',
  offer_accepted: 'Partner accepted the offer',
  offer_declined: 'Partner declined the offer',
  offer_removed: 'Customer removed the partner',
  price_proposed: 'Price proposed',
  delivery_confirmed: 'Both parties confirmed',
  picked_up: 'Item picked up',
  completed: 'Delivered',
  delivery_failed: 'Delivery failed',
  request_cancelled: 'Request cancelled',
  partner_withdrew: 'Partner withdrew',
  partner_released: 'Partner released by customer',
  reservation_expired: 'Reservation expired',
  request_expired: 'Request expired',
  interest_sent: 'Partner accepted',
  quote_updated: 'Partner updated the quote',
  interest_withdrawn: 'Partner withdrew acceptance',
  partner_selected: 'Customer confirmed the partner',
  terms_proposed: 'Terms proposed',
  agreement_confirmed: 'Agreement confirmed by both',
  agreement_amended: 'Agreement amended',
  work_started: 'Work started',
  progress_update: 'Progress update',
  completion_submitted: 'Partner marked the work complete',
  completion_issue: 'Customer reported an issue',
  review_submitted: 'Review submitted',
}

export const OFFER_STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting for reply',
  interested: 'Accepted — confirm to continue',
  standby: 'On standby',
  accepted: 'Selected',
  declined: 'Declined',
  closed: 'Closed',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
}

export const MATERIALS_LABELS: Record<string, string> = {
  customer: 'Customer provides materials',
  partner: 'Partner provides materials',
  shared: 'Shared (see terms)',
}

/** Display title for any request: service title, or the delivery item description. */
export function requestTitle(item: Pick<DeliverySummary, 'engagement_mode' | 'title' | 'product_description'>): string {
  return item.engagement_mode === 'quote' ? item.title ?? 'Service request' : item.product_description
}

/** One-line location summary: area for service work, pickup → drop for deliveries. */
export function requestLocationLine(
  item: Pick<DeliverySummary, 'engagement_mode' | 'service_label' | 'work_locality' | 'pickup_address' | 'drop_address'>,
): string {
  return item.engagement_mode === 'quote'
    ? `${item.service_label} · ${item.work_locality ?? ''}`
    : `${item.pickup_address} → ${item.drop_address}`
}

export const SERVICE_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  pending: { label: 'Waiting for admin approval', className: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', className: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Not approved', className: 'bg-rose-100 text-rose-800' },
  suspended: { label: 'Suspended', className: 'bg-slate-200 text-slate-700' },
}

export const PRICE_UNIT_LABELS: Record<string, string> = {
  per_job: 'per job',
  per_hour: 'per hour',
  per_visit: 'per visit',
  per_day: 'per day',
  per_km: 'per km',
}

export function describePrice(amount: string | null, unit: string | null): string {
  return amount && unit ? `From Rs ${amount} ${PRICE_UNIT_LABELS[unit] ?? unit}` : 'Price on request'
}

export function offerTitle(offer: PartnerOffer): string {
  return offer.engagement_mode === 'quote' ? offer.title ?? 'Service request' : offer.product_description
}

const ERROR_MESSAGES: Record<string, string> = {
  unauthenticated: 'Your session has expired. Please log in again.',
  active_role_required: 'Switch to the right role on your account page to use this section.',
  role_not_assigned: 'This account does not have the required role.',
  partner_approval_required: 'Partner operations unlock after admin approval of your KYC application and switching your active role to Delivery Partner.',
  account_unavailable: 'This account is not available.',
  network_error: 'Could not reach the server. Check your connection and try again.',
  invalid_location: 'Enter a valid latitude (-90 to 90) and longitude (-180 to 180).',
  invalid_price: 'Enter an amount between 10 and 50000 with at most two decimals.',
  invalid_timing: 'Choose a valid time: within 15-720 minutes, or scheduled 30 minutes to 14 days ahead.',
  invalid_product: 'Describe the item in 3-500 characters.',
  invalid_address: 'Enter an address of at least 5 characters.',
  invalid_partner_selection: 'Select between 1 and 5 partners.',
  partner_not_available: 'One of the selected partners is no longer online or available. Refresh the list.',
  too_many_active_requests: 'You already have the maximum number of active requests.',
  partner_not_online: 'Go online before doing this.',
  invalid_work_schedule: 'Choose valid working days and an end time later than the start time.',
  partner_busy: 'Finish your current delivery before accepting another one.',
  active_delivery_in_progress: 'You cannot go offline while a delivery is in progress.',
  request_no_longer_available: 'Another partner already accepted this request.',
  offer_not_available: 'This offer is no longer available.',
  offer_not_found: 'This offer could not be found.',
  request_not_found: 'This delivery could not be found.',
  request_not_open: 'This request is no longer open.',
  invalid_state_transition: 'That action is not possible in the current state.',
  not_your_turn: 'Wait for the other party to respond first.',
  fixed_price_no_counteroffer: 'This request has a fixed price. Accept it or withdraw.',
  negotiation_limit_reached: 'The negotiation round limit was reached. Confirm the current price or withdraw.',
  price_locked_or_unavailable: 'The price can no longer be changed.',
  invalid_code: 'That code is incorrect.',
  too_many_code_attempts: 'Too many incorrect codes. Contact support.',
  chat_not_available: 'Chat is only available while the delivery is active.',
  invalid_message: 'Write a message of up to 1000 characters.',
  rate_limited: 'You are sending messages too quickly. Wait a moment.',
  invalid_reason: 'Enter a reason with enough detail (problem reports need at least 10 characters).',
  invalid_radius: 'Choose a radius between 0.5 and 50 km.',
  invalid_service_mode: 'Choose on-site work or pickup & drop.',
  invalid_service_name: 'Give your service a name of 3-80 characters.',
  invalid_service_key: 'Choose a valid service from the list.',
  service_not_available: 'This service is no longer available. Choose another service.',
  service_not_selected: 'This request does not have a service selected, so partners cannot be listed.',
  service_auto_send_only: 'This service request uses one chosen partner. Pick the partner from the request page after posting.',
  offer_already_active: 'A partner is already being contacted for this request. Wait for their reply or for the offer to expire.',
  offer_pending: 'Waiting for this partner to reply.',
  offer_declined: 'This partner declined the request.',
  offer_already_accepted: 'This partner already accepted the request.',
  invalid_sort: 'Choose a valid partner sort option.',
  invalid_send_mode: 'Choose how to send the request.',
  send_mode_locked: 'This request was already sent in a different way. Keep using the same option.',
  live_offer_exists: 'Remove the pending invitation or wait for the partner to reply before choosing another.',
  too_many_partners: 'You can send this request to at most 5 partners at a time.',
  broadcast_not_available: 'Broadcasting is only available for pickup & drop requests.',
  amount_not_supported: "For pickup & drop, accept the customer's price; you can negotiate after connecting.",
  invalid_review_action: 'Choose approve, reject or suspend.',
  invalid_review_transition: 'That review action is not possible in the current status.',
  self_review_forbidden: 'You cannot review your own service.',
  invalid_title: 'Give the request a title of 3-120 characters.',
  invalid_details: 'Describe the work in 10-3000 characters.',
  invalid_locality: 'Enter the area or locality (2-120 characters).',
  invalid_skills: 'Choose skills from the list for this service.',
  invalid_experience: 'Experience must be between 0 and 60 years.',
  invalid_description: 'Describe the service in 20-1000 characters.',
  invalid_working_hours: 'Keep working hours under 200 characters.',
  invalid_capacity: 'Choose between 1 and 10 concurrent jobs.',
  invalid_capabilities: 'Check the vehicle type and maximum load.',
  invalid_service_data: 'Some service details are invalid.',
  partner_profile_required: 'Complete your partner profile before creating your service.',
  kyc_submission_required: 'Submit your KYC application before adding your service.',
  kyc_rejected: 'Your KYC application was rejected, so your service cannot be changed.',
  kyc_approval_required: 'Approve the partner KYC application before approving their service.',
  service_not_found: 'This service could not be found.',
  service_not_active: 'Your service must be approved by an admin, match this request type and accept new work.',
  partner_at_capacity: 'This partner cannot take more jobs right now.',
  quote_mode_only: 'This action is only for service requests.',
  quote_requires_interest: 'Send your interest and quote for this request instead.',
  use_agreement: 'Use the agreement section for this request.',
  agreement_not_editable: 'The agreement can no longer be changed.',
  no_pending_agreement: 'There is no proposal waiting for your answer.',
  agreement_version_mismatch: 'The terms changed. Review the latest version before accepting.',
  invalid_scope: 'Describe the scope of work in 10-3000 characters.',
  invalid_start_at: 'Choose a valid start date and time.',
  invalid_completion_date: 'Choose a completion date on or after the start date, within two years.',
  invalid_materials: 'Choose who provides the materials.',
  invalid_terms: 'Keep extra terms under 2000 characters.',
  invalid_note: 'Write a note of 3-1000 characters.',
  reason_required: 'Please give a reason. It is recorded for both parties.',
  review_not_allowed: 'Reviews are available after the work is completed.',
  review_exists: 'You already reviewed this request.',
  invalid_rating: 'Choose a rating from 1 to 5 stars.',
  invalid_comment: 'Keep the comment under 1000 characters.',
  report_not_allowed: 'Problems can be reported once a partner is connected.',
  too_many_reports: 'You already have open reports for this request. An admin will review them.',
  report_not_found: 'This report could not be found.',
  report_already_reviewed: 'This report was already reviewed.',
  invalid_status_filter: 'Choose a valid status filter.',
  invalid_request: 'The request is invalid. Refresh and try again.',
  attachment_required: 'Choose a file to upload.',
  unsupported_file_type: 'Use a JPEG, PNG, WEBP image or a PDF document.',
  invalid_file_content: 'That file is not a valid image or PDF. Choose another file.',
  file_too_large: 'Each attachment must be 10 MB or smaller.',
  too_many_attachments: 'A request can have at most 5 attachments.',
  request_attachments_locked: 'Attachments can only be added while the request is open or reserved.',
  attachment_not_found: 'This attachment could not be found.',
  attachment_unavailable: 'This attachment is currently unavailable.',
}

export function deliveryErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? 'We could not complete that request. Please try again.'
}

export function requestCurrentPosition(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('geolocation_unsupported'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => reject(new Error('geolocation_denied')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    )
  })
}

export function geolocationMessage(code: string): string {
  return code === 'geolocation_unsupported'
    ? 'This browser does not support location. Enter coordinates manually.'
    : 'Location permission was denied or unavailable. Allow it in the browser, or enter coordinates manually.'
}
