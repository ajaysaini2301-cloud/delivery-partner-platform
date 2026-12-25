import { api } from '../api'
import type { MatchesResponse, OwnServiceResponse, PartnerServiceInput } from '../types/catalog'
import type { DeliveryDetail } from '../types/delivery'

const unwrap = <T>(promise: Promise<{ data: T }>) => promise.then(({ data }) => data)

/** The Partner's own (single) service. */
export const partnerServiceApi = {
  get: () => unwrap(api.get<OwnServiceResponse>('/api/partner/service')),
  save: (input: PartnerServiceInput) => unwrap(api.put<OwnServiceResponse>('/api/partner/service', input)),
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
