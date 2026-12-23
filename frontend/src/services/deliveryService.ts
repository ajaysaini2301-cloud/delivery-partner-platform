import { api } from '../api'
import type {
  AvailabilityResponse,
  ChatMessage,
  CreateRequestInput,
  DeliveryDetail,
  DeliverySummary,
  NearbyPartner,
  NotificationItem,
  Page,
  PartnerOffer,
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
  createRequest: (input: CreateRequestInput) => unwrap(api.post<DeliveryDetail>('/api/customer/requests', input)),
  listRequests: (status: string, offset = 0, limit = 20) =>
    unwrap(api.get<Page<DeliverySummary>>('/api/customer/requests', { params: { status: status || undefined, offset, limit } })),
  addOffers: (id: number, partnerIds: number[]) =>
    unwrap(api.post(`/api/customer/requests/${id}/offers`, { partner_ids: partnerIds })),
  broadcast: (id: number, radiusKm: number) =>
    unwrap(api.post(`/api/customer/requests/${id}/broadcast`, { radius_km: radiusKm })),
  cancel: (id: number, reason: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/cancel`, { reason: reason || undefined })),
  releasePartner: (id: number) => unwrap(api.post<DeliveryDetail>(`/api/customer/requests/${id}/release`)),
}

export const partnerJobService = {
  listOffers: (status: 'pending' | 'all', offset = 0, limit = 20) =>
    unwrap(api.get<Page<PartnerOffer>>('/api/partner/offers', { params: { status, offset, limit } })),
  accept: (offerId: number) => unwrap(api.post<DeliveryDetail>(`/api/partner/offers/${offerId}/accept`)),
  decline: (offerId: number) => unwrap(api.post(`/api/partner/offers/${offerId}/decline`)),
  listDeliveries: (status: string, offset = 0, limit = 20) =>
    unwrap(api.get<Page<DeliverySummary>>('/api/partner/deliveries', { params: { status: status || undefined, offset, limit } })),
  withdraw: (id: number) => unwrap(api.post(`/api/partner/deliveries/${id}/withdraw`)),
  pickup: (id: number, code: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/pickup`, { code })),
  complete: (id: number, code: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/complete`, { code })),
  fail: (id: number, reason: string) => unwrap(api.post<DeliveryDetail>(`/api/partner/deliveries/${id}/fail`, { reason })),
}

export const deliveryService = {
  get: (id: number) => unwrap(api.get<DeliveryDetail>(`/api/deliveries/${id}`)),
  proposePrice: (id: number, amount: string) =>
    unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/price`, { amount })),
  confirm: (id: number) => unwrap(api.post<DeliveryDetail>(`/api/deliveries/${id}/confirm`)),
  messages: (id: number, afterId = 0) =>
    unwrap(api.get<{ messages: ChatMessage[] }>(`/api/deliveries/${id}/messages`, { params: { after_id: afterId } })),
  sendMessage: (id: number, body: string) => unwrap(api.post<ChatMessage>(`/api/deliveries/${id}/messages`, { body })),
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
