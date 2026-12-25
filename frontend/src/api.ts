import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL || '/'

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

// Multipart uploads must not inherit a JSON Content-Type so the browser can
// set the multipart boundary itself. Cookies stay credentialed like `api`.
export const uploadApi = axios.create({
  baseURL,
  withCredentials: true,
})

export type UserRole = 'customer' | 'partner'
export type ContactChannel = 'email' | 'mobile'

export interface AuthUser {
  id: number
  full_name: string
  mobile: string | null
  email: string | null
  roles: UserRole[]
  active_role: UserRole | null
  partner_approval_status: string | null
}

export interface RegisterInput {
  full_name: string
  role: UserRole
  email?: string
  mobile?: string
}

export interface ApiErrorBody {
  error: string
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export function getApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (axios.isAxiosError<ApiErrorBody>(error)) {
    return new ApiError(
      error.response?.data?.error || (error.response ? 'request_failed' : 'network_error'),
      error.response?.status || 0,
    )
  }
  return new ApiError('request_failed', 0)
}

export const authApi = {
  register(input: RegisterInput) {
    return api.post<{ message: string; channel: ContactChannel }>('/api/auth/register', input).then(({ data }) => data)
  },

  verifyEmail(email: string, otp: string) {
    return api.post<{ verified: boolean; account_status: string }>(
      '/api/auth/verify-email', { email, otp },
    ).then(({ data }) => data)
  },

  verifyMobile(mobile: string, otp: string) {
    return api.post<{ verified: boolean; account_status: string }>(
      '/api/auth/verify-mobile', { mobile, otp },
    ).then(({ data }) => data)
  },

  resendOtp(channel: ContactChannel, destination: string) {
    return api.post<{ message: string }>('/api/auth/resend-otp', {
      channel,
      [channel]: destination,
    }).then(({ data }) => data)
  },

  login(emailOrMobile: string) {
    return api.post<{ message: string; channel: ContactChannel }>('/api/auth/login', {
      email_or_mobile: emailOrMobile,
    }).then(({ data }) => data)
  },

  verifyLoginOtp(emailOrMobile: string, otp: string) {
    return api.post<{ user: AuthUser }>('/api/auth/login/verify-otp', {
      email_or_mobile: emailOrMobile,
      otp,
    }).then(({ data }) => data)
  },

  logout() {
    return api.post<{ logged_out: boolean }>('/api/auth/logout').then(({ data }) => data)
  },

  me() {
    return api.get<{ user: AuthUser }>('/api/auth/me').then(({ data }) => data)
  },

  switchRole(role: UserRole) {
    return api.post<{ active_role: UserRole }>('/api/auth/switch-role', { role }).then(({ data }) => data)
  },

  addPartnerRole() {
    return api.post<{ user: AuthUser }>('/api/auth/add-partner-role').then(({ data }) => data)
  },
}
