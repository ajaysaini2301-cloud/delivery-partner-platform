import type { DeliveryStatus, Timing } from '../types/delivery'

export const STATUS_LABELS: Record<DeliveryStatus, string> = {
  open: 'Finding a partner',
  reserved: 'Partner accepted - agree on price',
  confirmed: 'Confirmed - awaiting pickup',
  picked_up: 'Out for delivery',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Delivery failed',
}

export const STATUS_STYLES: Record<DeliveryStatus, string> = {
  open: 'bg-sky-100 text-sky-800',
  reserved: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-indigo-100 text-indigo-800',
  picked_up: 'bg-violet-100 text-violet-800',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-slate-200 text-slate-700',
  expired: 'bg-slate-200 text-slate-700',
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
  return `Scheduled for ${formatDateTime(timing.scheduled_at)}`
}

export const EVENT_LABELS: Record<string, string> = {
  request_created: 'Request created',
  offers_sent: 'More partners invited',
  offer_accepted: 'Partner accepted the offer',
  offer_declined: 'Partner declined the offer',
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
  invalid_reason: 'Enter a short reason (3-500 characters).',
  invalid_radius: 'Choose a radius between 0.5 and 50 km.',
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
