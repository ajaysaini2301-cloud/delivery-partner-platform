import { api } from '../api'
import type {
  MatchesResponse,
  OwnServiceResponse,
  PartnerServiceInput,
  ServiceOptionsResponse,
  ServiceSearchResponse,
} from '../types/catalog'
import type { DeliveryDetail, ServiceMode } from '../types/delivery'

const unwrap = <T>(promise: Promise<{ data: T }>) => promise.then(({ data }) => data)

/** Customer: approved services ever added by Partners, or search by requirement. */
export const serviceSearchApi = {
  options: (serviceMode?: ServiceMode) =>
    unwrap(
      api.get<ServiceOptionsResponse>('/api/customer/services', {
        params: { service_mode: serviceMode || undefined },
      }),
    ),
  search: (params: {
    q: string
    service_mode: ServiceMode
    latitude?: number
    longitude?: number
    radius_km?: number
  }) =>
    unwrap(
      api.get<ServiceSearchResponse>('/api/customer/services/search', {
        params: {
          q: params.q || undefined,
          service_mode: params.service_mode,
          latitude: params.latitude,
          longitude: params.longitude,
          radius_km: params.radius_km,
        },
      }),
    ),
}

/** The Partner's own (single) service. */
export const partnerServiceApi = {
  get: () => unwrap(api.get<OwnServiceResponse>('/api/partner/service')),
  save: (input: PartnerServiceInput) => unwrap(api.put<OwnServiceResponse>('/api/partner/service', input)),
}

/** Signed-in views of an approved Partner's public profile photo. */
export const partnerPublicApi = {
  photoBlob: (partnerId: number) =>
    unwrap(api.get<Blob>(`/api/partners/${partnerId}/photo`, { responseType: 'blob' })),
}

/** Customer: matching Partners for a request and how to send it (D1/D2). */
export const matchingApi = {
  matches: (requestId: number, radiusKm?: number) =>
    unwrap(
      api.get<MatchesResponse>(`/api/customer/requests/${requestId}/matches`, {
        params: { radius_km: radiusKm },
      }),
    ),
  send: (requestId: number, mode: 'single' | 'multiple' | 'broadcast', partnerIds: number[], radiusKm?: number) =>
    unwrap(
      api.post<{ offers_sent: number; request: DeliveryDetail }>(`/api/customer/requests/${requestId}/send`, {
        mode,
        partner_ids: mode === 'broadcast' ? undefined : partnerIds,
        radius_km: radiusKm,
      }),
    ),
}
