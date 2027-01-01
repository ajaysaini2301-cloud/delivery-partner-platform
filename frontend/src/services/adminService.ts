import axios from 'axios'
import { ApiError, api } from '../api'
import type { AdminServiceItem, ProblemReport } from '../types/catalog'
import type {
  AdminAccount,
  AdminApplicationDetailResponse,
  AdminApplicationListResponse,
  AdminApplicationSummaryResponse,
  AdminDashboardStats,
  AdminReviewPayload,
  AdminReviewResponse,
} from '../types/admin'

export interface AdminApplicationListParams {
  status?: string
  search?: string
  limit?: number
  offset?: number
}

// Blob responses carry JSON error bodies on failure. Decode them so callers
// keep the stable API error code instead of receiving a generic Blob parse error.
async function throwParsedBlobError(failure: unknown): Promise<never> {
  if (axios.isAxiosError(failure) && failure.response?.data instanceof Blob) {
    try {
      const parsed: unknown = JSON.parse(await failure.response.data.text())
      if (
        parsed &&
        typeof parsed === 'object' &&
        'error' in parsed &&
        typeof parsed.error === 'string'
      ) {
        throw new ApiError(parsed.error, failure.response.status)
      }
    } catch (parseFailure) {
      if (parseFailure instanceof ApiError) throw parseFailure
    }
  }
  throw failure
}

export const adminService = {
  getDashboard() {
    return api.get<AdminDashboardStats>('/api/admin/dashboard').then(({ data }) => data)
  },

  listServices(status: string, query: string, offset = 0, limit = 20) {
    return api
      .get<{ items: AdminServiceItem[]; total: number; limit: number; offset: number }>('/api/admin/services', {
        params: { status: status || undefined, q: query || undefined, offset, limit },
      })
      .then(({ data }) => data)
  },

  getService(serviceId: number) {
    return api.get<AdminServiceItem>(`/api/admin/services/${serviceId}`).then(({ data }) => data)
  },

  reviewService(serviceId: number, action: 'approve' | 'reject' | 'suspend', reason: string) {
    return api
      .post<AdminServiceItem>(`/api/admin/services/${serviceId}/review`, { action, reason: reason || undefined })
      .then(({ data }) => data)
  },

  listReports(status: 'open' | 'reviewed' | '', offset = 0, limit = 20) {
    return api
      .get<{ items: ProblemReport[]; total: number; limit: number; offset: number }>('/api/admin/reports', {
        params: { status: status || undefined, offset, limit },
      })
      .then(({ data }) => data)
  },

  reviewReport(reportId: number, note: string) {
    return api
      .post<{ id: number; status: 'reviewed'; admin_note: string | null }>(`/api/admin/reports/${reportId}/review`, {
        note: note || undefined,
      })
      .then(({ data }) => data)
  },

  login(emailOrMobile: string, password: string) {
    return api
      .post<{ admin: AdminAccount }>('/api/admin/auth/login', {
        email_or_mobile: emailOrMobile,
        password,
      })
      .then(({ data }) => data)
  },

  logout() {
    return api
      .post<{ logged_out: boolean }>('/api/admin/auth/logout')
      .then(({ data }) => data)
  },

  me() {
    return api
      .get<{ admin: AdminAccount }>('/api/admin/auth/me')
      .then(({ data }) => data)
  },

  listApplications(input: AdminApplicationListParams = {}) {
    const params: Record<string, string | number> = {}
    if (input.status) params.status = input.status
    if (input.search) params.search = input.search
    if (input.limit !== undefined) params.limit = input.limit
    if (input.offset !== undefined) params.offset = input.offset
    return api
      .get<AdminApplicationListResponse>('/api/admin/partner-applications', { params })
      .then(({ data }) => data)
  },

  getApplicationSummary(search?: string) {
    const params: Record<string, string> = {}
    if (search) params.search = search
    return api
      .get<AdminApplicationSummaryResponse>('/api/admin/partner-applications/summary', { params })
      .then(({ data }) => data)
  },

  getApplication(userId: number) {
    return api
      .get<AdminApplicationDetailResponse>(`/api/admin/partner-applications/${userId}`)
      .then(({ data }) => data)
  },

  getApplicationPhotoBlob(userId: number) {
    return api
      .get<Blob>(`/api/admin/partner-applications/${userId}/photo`, { responseType: 'blob' })
      .then(({ data }) => data)
      .catch(throwParsedBlobError)
  },

  getDocumentBlob(userId: number, documentId: number) {
    return api
      .get<Blob>(
        `/api/admin/partner-applications/${userId}/documents/${documentId}/file`,
        { responseType: 'blob' },
      )
      .then(({ data }) => data)
      .catch(throwParsedBlobError)
  },

  reviewApplication(userId: number, payload: AdminReviewPayload) {
    return api
      .post<AdminReviewResponse>(
        `/api/admin/partner-applications/${userId}/review`,
        payload,
      )
      .then(({ data }) => data)
  },
}
