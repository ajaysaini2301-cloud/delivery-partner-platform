import { api } from '../api'
import type {
  AgreementInput,
  AvailabilityResponse,
  ChatMessage,
  CreateQuoteRequestInput,
  CreateRequestInput,
  DeliveryDetail,
  DeliverySummary,
  NearbyPartner,
  NotificationItem,
  Page,
  PartnerOffer,
  PartnerOfferDetail,
} from '../types/delivery'

const unwrap = <T>(promise: Promise<{ data: T }>) => promise.then(({ data }) => data)

export const availabilityService = {
  get: () => unwrap(api.get<AvailabilityResponse>('/api/partner/availability')),
  goOnline: (latitude: number, longitude: number) =>
    unwrap(api.put<AvailabilityResponse>('/api/partner/availability', { status: 'online', latitude, longitude })),
  goOffline: () => unwrap(api.put<AvailabilityResponse>('/api/partner/availability', { status: 'offline' })),
  updateLocation: (latitude: number, longitude: number) =>
    unwrap(api.put<AvailabilityResponse>('/api/partner/location', { latitude, longitude })),
}

export const customerService = {
  nearbyPartners: (latitude: number, longitude: number, radiusKm: number) =>
    unwrap(
      api.get<{ radius_km: number; partners: NearbyPartner[] }>('/api/customer/partners/nearby', {
        params: { latitude, longitude, radius_km: radiusKm },
      }),
    ),
  createRequest: (input: CreateRequestInput | CreateQuoteRequestInput) =>
    unwrap(api.post<DeliveryDetail>('/api/customer/requests', input)),
  listRequests: (status: string, offset = 0, limit = 20) =>
    unwrap(api.get<Page<DeliverySummary>>('/api/customer/requests', { params: { status: status || undefined, offset, limit } })),
  addOffers: (id: number, partnerIds: number[]) =>
    unwrap(api.post(`/api/customer/requests/${id}/offers`, { partner_ids: partnerIds })),
  broadcast: (id: number, radiusKm: number) =>
    unwrap(api.post(`/api/customer/requests/${id}/broadcast`, { radius_km: radiusKm })),
  cancel: (id: number, reason: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/cancel`, { reason: reason || undefined })),
  releasePartner: (id: number, reason = '') =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/release`, { reason: reason || undefined })),
  selectPartner: (id: number, offerId: number) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/select`, { offer_id: offerId })),
  confirmCompletion: (id: number) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/confirm-completion`)),
  reportIssue: (id: number, reason: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/report-issue`, { reason })),
  review: (id: number, rating: number, comment: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/review`, { rating, comment: comment || undefined })),
}

export const partnerJobService = {
  listOffers: (status: 'pending' | 'all', offset = 0, limit = 20) =>
    unwrap(api.get<Page<PartnerOffer>>('/api/partner/offers', { params: { status, offset, limit } })),
  getOffer: (offerId: number) => unwrap(api.get<PartnerOfferDetail>(`/api/partner/offers/${offerId}`)),
  withdrawInterest: (offerId: number) =>
    unwrap(api.post<PartnerOfferDetail>(`/api/partner/offers/${offerId}/withdraw-interest`)),
  /** Reserves the request (one Partner / broadcast) or, for requests sent to several Partners,
   *  returns the offer as `interested` so the Customer can confirm one. */
  accept: (offerId: number, amount = '', message = '') =>
    unwrap(
      api.post<DeliveryDetail | PartnerOfferDetail>(`/api/partner/offers/${offerId}/accept`, {
        amount: amount || undefined,
        message: message || undefined,
      }),
    ),
  decline: (offerId: number) => unwrap(api.post(`/api/partner/offers/${offerId}/decline`)),
  listDeliveries: (status: string, offset = 0, limit = 20) =>
    unwrap(api.get<Page<DeliverySummary>>('/api/partner/deliveries', { params: { status: status || undefined, offset, limit } })),
  withdraw: (id: number, reason = '') =>
    unwrap(api.post(`/api/partner/deliveries/${id}/withdraw`, { reason: reason || undefined })),
  startWork: (id: number) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/start`)),
  postProgress: (id: number, note: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/progress`, { note })),
  submitCompletion: (id: number, note: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/submit-completion`, { note: note || undefined })),
  pickup: (id: number, code: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/pickup`, { code })),
  complete: (id: number, code: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/complete`, { code })),
  fail: (id: number, reason: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/fail`, { reason })),
}

export const deliveryService = {
  get: (id: number) => unwrap(api.get<DeliveryDetail>(`/api/deliveries/${id}`)),
  proposePrice: (id: number, amount: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/price`, { amount })),
  confirm: (id: number) => unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/confirm`)),
  messages: (id: number, afterId = 0, partnerId?: number) =>
    unwrap(
      api.get<{ messages: ChatMessage[]; partner_id: number | null; can_send: boolean }>(
        `/api/deliveries/${id}/messages`,
        { params: { after_id: afterId, partner_id: partnerId } },
      ),
    ),
  sendMessage: (id: number, body: string, partnerId?: number) =>
    unwrap(api.post<ChatMessage>(`/api/deliveries/${id}/messages`, { body, partner_id: partnerId })),
  proposeTerms: (id: number, input: AgreementInput) =>
    unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/agreement`, input)),
  acceptTerms: (id: number, version: number) =>
    unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/agreement/accept`, { version })),
  reportProblem: (id: number, reason: string) =>
    unwrap(api.post<{ report_id: number; status: 'open' }>(`/api/deliveries/${id}/report`, { reason })),
}

export const notificationService = {
  list: (unreadOnly = false) =>
    unwrap(
      api.get<{ unread_count: number; items: NotificationItem[] }>('/api/notifications', {
        params: { unread_only: unreadOnly || undefined },
      }),
    ),
  markRead: (ids?: number[]) =>
    unwrap(api.post<{ updated: number; unread_count: number }>('/api/notifications/read', ids ? { ids } : {})),
}
