import axios from 'axios'
import { ApiError, api } from '../api'
import type {
  AdminAccount,
  AdminApplicationDetailResponse,
  AdminApplicationListResponse,
  AdminApplicationSummaryResponse,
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
