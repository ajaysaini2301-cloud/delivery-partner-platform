import { Suspense, lazy, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import AccountPanel from './AccountPanel'
import { authApi, getApiError } from './api'
import type { AuthUser, UserRole } from './api'
import { ScooterLogo } from './components/customer/CustomerArt'
import NotFoundPage from './pages/NotFoundPage'
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'))
const AdminApplicationDetailPage = lazy(() => import('./pages/admin/AdminApplicationDetailPage'))
const AdminApplicationsPage = lazy(() => import('./pages/admin/AdminApplicationsPage'))
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'))
const AdminReportsPage = lazy(() => import('./pages/admin/AdminReportsPage'))
const AdminServicesPage = lazy(() => import('./pages/admin/AdminServicesPage'))
const NewRequestPage = lazy(() => import('./pages/customer/NewRequestPage'))
const CustomerDashboardPage = lazy(() => import('./pages/customer/CustomerDashboardPage'))
const CustomerRequestsPage = lazy(() => import('./pages/customer/CustomerRequestsPage'))
const DeliveryDetailPage = lazy(() => import('./pages/shared/DeliveryDetailPage'))
const NotificationsPage = lazy(() => import('./pages/shared/NotificationsPage'))
const PartnerDashboardPage = lazy(() => import('./pages/partner/PartnerDashboardPage'))
const PartnerDeliveriesPage = lazy(() => import('./pages/partner/PartnerDeliveriesPage'))
const PartnerMessagesPage = lazy(() => import('./pages/partner/PartnerMessagesPage'))
const PartnerOffersPage = lazy(() => import('./pages/partner/PartnerOffersPage'))
const PartnerOpportunityPage = lazy(() => import('./pages/partner/PartnerOpportunityPage'))
const PartnerProfilePage = lazy(() => import('./pages/partner/PartnerProfilePage'))
const PartnerEditProfilePage = lazy(() => import('./pages/partner/PartnerEditProfilePage'))
const PartnerServicePage = lazy(() => import('./pages/partner/PartnerServicePage'))
const PartnerServiceFormPage = lazy(() => import('./pages/partner/PartnerServiceFormPage'))
const PartnerSettingsPage = lazy(() => import('./pages/partner/PartnerSettingsPage'))
import AdminRoute from './routes/AdminRoute'
import CustomerRoute from './routes/CustomerRoute'
import PartnerRoute, { PartnerEntryRedirect, RequireActivePartner } from './routes/PartnerRoute'

type Channel = 'email' | 'mobile'
type AuthMode = 'login' | 'register'
type LoginStage = 'identifier' | 'otp'

type FormValues = {
  full_name: string
  contactChannel: Channel
  email: string
  mobile: string
  role: UserRole
}
type FieldErrors = Partial<Record<keyof FormValues, string>>
type LoginValues = { identifier: string; otp: string }
type LoginFieldErrors = Partial<Record<keyof LoginValues, string>>

const initialForm: FormValues = {
  full_name: '',
  contactChannel: 'email',
  email: '',
  mobile: '',
  role: 'customer',
}

const initialLogin: LoginValues = { identifier: '', otp: '' }

function validate(values: FormValues): FieldErrors {
  const errors: FieldErrors = {}
  const name = values.full_name.trim()

  if (!name) errors.full_name = 'Enter your full name.'
  else if (name.length > 100 || !/^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*$/u.test(name)) {
    errors.full_name = 'Use letters, spaces, apostrophes, or hyphens only.'
  }

  if (values.contactChannel === 'email') {
    const email = values.email.trim()
    if (!email) errors.email = 'Enter your email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Enter a valid email address.'
    }
  } else {
    const mobile = values.mobile.trim()
    const normalizedMobile = mobile.replace(/[\s().-]/g, '')
    if (!mobile) errors.mobile = 'Enter your mobile number.'
    else if (!/^\+?[0-9]{7,20}$/.test(normalizedMobile)) {
      errors.mobile = 'Enter 7–20 digits, with an optional leading +.'
    }
  }

  if (values.role !== 'customer' && values.role !== 'partner') {
    errors.role = 'Choose Customer or Delivery Partner.'
  }
  return errors
}

function validateLoginIdentifier(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return 'Enter your email address or mobile number.'
  if (trimmed.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? undefined : 'Enter a valid email address.'
  }
  const normalized = trimmed.replace(/[\s().-]/g, '')
  return /^\+?[0-9]{7,20}$/.test(normalized)
    ? undefined
    : 'Enter a valid mobile number with 7–20 digits.'
}

function messageFor(code: string): string {
  switch (code) {
    case 'otp_delivery_unavailable':
      return 'Verification delivery is temporarily unavailable for this contact method. Please try again later or use the other contact method.'
    case 'account_already_exists':
      return 'An account with this email address or mobile number already exists.'
    case 'invalid_registration_data':
      return 'Some registration details are invalid. Review the fields and try again.'
    case 'invalid_credentials':
      return 'No account was found for that email address or mobile number.'
    case 'too_many_login_attempts':
      return 'Too many failed login attempts. Wait 15 minutes and try again.'
    case 'account_not_verified':
      return 'Verify your account with the code sent during registration before logging in.'
    case 'account_unavailable':
      return 'This account is not available. Please contact an administrator.'
    case 'invalid_request':
      return 'Some details are missing or invalid. Review the form and try again.'
    case 'invalid_verification_data':
      return 'Enter the six-digit code sent to your email address or mobile number.'
    case 'partner_approval_required':
      return 'Partner role activation requires an approved KYC application. Complete partner onboarding, wait for admin approval, then switch to the Delivery Partner role.'
    case 'otp_invalid':
      return 'That verification code is incorrect. Check the code and try again.'
    case 'otp_expired':
      return 'That verification code has expired. Request a new code.'
    case 'otp_attempt_limit':
      return 'Too many incorrect attempts. Request a new code before trying again.'
    case 'otp_resend_cooldown':
      return 'Please wait a minute before requesting another verification code.'
    case 'network_error':
      return 'Could not reach the server. Check that the backend is running and try again.'
    default:
      return 'We could not complete that request. Please try again.'
  }
}

function App() {
  const navigate = useNavigate()
  const [form, setForm] = useState<FormValues>(initialForm)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [page, setPage] = useState<'register' | 'verify' | 'complete'>('register')
  const [notice, setNotice] = useState('')
  const [noticeIsError, setNoticeIsError] = useState(false)
  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [registerResendUntil, setRegisterResendUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [loginStage, setLoginStage] = useState<LoginStage>('identifier')
  const [loginForm, setLoginForm] = useState<LoginValues>(initialLogin)
  const [loginErrors, setLoginErrors] = useState<LoginFieldErrors>({})
  const [loginSubmitting, setLoginSubmitting] = useState(false)
  const [loginVerifying, setLoginVerifying] = useState(false)
  const [loginResending, setLoginResending] = useState(false)
  const [loginResendUntil, setLoginResendUntil] = useState(0)

  useEffect(() => {
    let cancelled = false
    authApi.me()
      .then(({ user }) => {
        if (!cancelled) setCurrentUser(user)
      })
      .catch((error) => {
        if (cancelled) return
        const apiError = getApiError(error)
        if (apiError.status === 401) return
        setNotice(messageFor(apiError.message))
        setNoticeIsError(true)
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const activeUntil = Math.max(registerResendUntil, loginResendUntil)
    if (activeUntil <= Date.now()) return
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= activeUntil) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [registerResendUntil, loginResendUntil])

  function updateField<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setForm((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
    setNotice('')
  }

  function updateContactChannel(channel: Channel) {
    setForm((current) => ({ ...current, contactChannel: channel }))
    setFieldErrors((current) => ({ ...current, email: undefined, mobile: undefined }))
    setNotice('')
    setNoticeIsError(false)
  }

  function updateLoginField<K extends keyof LoginValues>(field: K, value: LoginValues[K]) {
    setLoginForm((current) => ({ ...current, [field]: value }))
    setLoginErrors((current) => ({ ...current, [field]: undefined }))
    setNotice('')
  }

  function switchAuthMode(mode: AuthMode) {
    if (mode === authMode) return
    setAuthMode(mode)
    setNotice('')
    setNoticeIsError(false)
    setLoginStage('identifier')
    setLoginForm(initialLogin)
    setLoginErrors({})
    setLoginResendUntil(0)
    if (mode === 'register' && page === 'complete') setPage('register')
  }

  function handleLoggedOut(message = '', isError = false) {
    setCurrentUser(null)
    setAuthMode('login')
    setPage('register')
    setLoginStage('identifier')
    setForm(initialForm)
    setFieldErrors({})
    setCode('')
    setRegisterResendUntil(0)
    setLoginForm(initialLogin)
    setLoginErrors({})
    setLoginResendUntil(0)
    setNotice(message)
    setNoticeIsError(isError)
  }

  async function submitLoginIdentifier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const identifier = loginForm.identifier.trim()
    const identifierError = validateLoginIdentifier(identifier)
    setLoginErrors(identifierError ? { identifier: identifierError } : {})
    setNotice('')
    if (identifierError) return

    setLoginSubmitting(true)
    try {
      const result = await authApi.login(identifier)
      setLoginStage('otp')
      setLoginForm((current) => ({ ...current, identifier, otp: '' }))
      setLoginErrors({})
      setLoginResendUntil(Date.now() + 60_000)
      setNow(Date.now())
      setNotice(result.message)
      setNoticeIsError(false)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setLoginSubmitting(false)
    }
  }

  async function submitLoginOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const otp = loginForm.otp.trim()
    if (!/^\d{6}$/.test(otp)) {
      setLoginErrors({ otp: 'Enter the six-digit code from your message.' })
      setNotice('')
      return
    }
    setLoginVerifying(true)
    setNotice('')
    try {
      const result = await authApi.verifyLoginOtp(loginForm.identifier.trim(), otp)
      setCurrentUser(result.user)
      setLoginStage('identifier')
      setLoginForm(initialLogin)
      setLoginErrors({})
      setLoginResendUntil(0)
      setNotice('')
      setNoticeIsError(false)
      const destination = result.user.active_role === 'customer' || (
        !result.user.active_role && result.user.roles.includes('customer')
      )
        ? '/customer/dashboard'
        : result.user.active_role === 'partner'
          ? '/partner/dashboard'
          : result.user.roles.includes('partner')
            ? '/partner/profile'
            : '/'
      navigate(destination)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setLoginVerifying(false)
    }
  }

  function changeLoginIdentifier() {
    setLoginStage('identifier')
    setLoginForm((current) => ({ ...current, otp: '' }))
    setLoginErrors({})
    setLoginResendUntil(0)
    setNotice('')
    setNoticeIsError(false)
  }

  async function resendLoginCode() {
    if (loginResending || loginResendUntil > now) return
    setLoginResending(true)
    setNotice('')
    try {
      const result = await authApi.login(loginForm.identifier.trim())
      setLoginResendUntil(Date.now() + 60_000)
      setNow(Date.now())
      setNotice(result.message)
      setNoticeIsError(false)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setLoginResending(false)
    }
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors = validate(form)
    setFieldErrors(errors)
    setNotice('')
    if (Object.keys(errors).length) return

    setSubmitting(true)
    try {
      const channel = form.contactChannel
      const result = await authApi.register(
        channel === 'email'
          ? {
              full_name: form.full_name.trim(),
              email: form.email.trim().toLowerCase(),
              role: form.role,
            }
          : {
              full_name: form.full_name.trim(),
              mobile: form.mobile.trim(),
              role: form.role,
            },
      )
      setPage('verify')
      setCode('')
      setRegisterResendUntil(Date.now() + 60_000)
      setNow(Date.now())
      setNotice(result.message)
      setNoticeIsError(false)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setSubmitting(false)
    }
  }

  async function verifyRegistration() {
    if (!/^\d{6}$/.test(code)) return
    const channel = form.contactChannel
    const destination = channel === 'email' ? form.email.trim().toLowerCase() : form.mobile.trim()
    setVerifying(true)
    setNotice('')
    try {
      const result = channel === 'email'
        ? await authApi.verifyEmail(destination, code)
        : await authApi.verifyMobile(destination, code)
      if (!result.verified) {
        setNotice('Verification was not confirmed by the server. Try again.')
        setNoticeIsError(true)
        return
      }
      setPage('complete')
      setNotice(form.role === 'partner'
        ? 'Your contact is verified. Delivery Partner access remains pending admin approval.'
        : `Your ${channel === 'email' ? 'email address' : 'mobile number'} is verified. Your account is active.`)
      setNoticeIsError(false)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setVerifying(false)
    }
  }

  async function resendRegistrationCode() {
    const channel = form.contactChannel
    if (resending || registerResendUntil > now) return
    setResending(true)
    setNotice('')
    try {
      const destination = channel === 'email' ? form.email.trim().toLowerCase() : form.mobile.trim()
      await authApi.resendOtp(channel, destination)
      setRegisterResendUntil(Date.now() + 60_000)
      setNow(Date.now())
      setNotice(`A new verification code was sent to your ${channel === 'email' ? 'email address' : 'mobile number'}.`)
      setNoticeIsError(false)
    } catch (error) {
      setNotice(messageFor(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setResending(false)
    }
  }

  const inputClass = (field: keyof FormValues) =>
    `mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15 ${fieldErrors[field] ? 'border-rose-400' : 'border-[#EFE5DA]'}`

  const loginInputClass = (field: keyof LoginValues) =>
    `mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15 ${loginErrors[field] ? 'border-rose-400' : 'border-[#EFE5DA]'}`

  const registrationChannel = form.contactChannel
  const registrationDestination = registrationChannel === 'email'
    ? form.email.trim().toLowerCase()
    : form.mobile.trim()
  const registerCooldown = Math.max(0, Math.ceil((registerResendUntil - now) / 1000))
  const loginCooldown = Math.max(0, Math.ceil((loginResendUntil - now) / 1000))

  const authHome = (
    <main className="min-h-screen bg-[linear-gradient(180deg,#FFF9F4_0%,#FAF7F3_100%)] px-4 py-4 text-slate-900 sm:px-6 sm:py-4">
      {checkingSession ? (
        <div className="grid min-h-[75vh] place-items-center">
          <div role="status" className="rounded-2xl border border-orange-100 bg-white px-10 py-8 text-center shadow-[0_24px_70px_rgba(242,92,5,0.10)]">
            <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-4 border-orange-100 border-t-[#F25C05]" aria-hidden="true" />
            <p className="mt-4 text-sm text-slate-500">Checking your session…</p>
          </div>
        </div>
      ) : currentUser ? (
        <div className="mx-auto max-w-6xl overflow-hidden rounded-3xl border border-orange-100 bg-white shadow-[0_24px_70px_rgba(242,92,5,0.10)]">
          <div className="grid md:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)]">
            <aside
              className="relative hidden flex-col justify-between overflow-hidden p-6 text-white md:flex xl:p-7"
              style={{ background: 'linear-gradient(180deg, #F76B0C 0%, #F05800 58%, #E95200 100%)' }}
            >
              <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-amber-200/25 blur-3xl" />
              <div className="absolute -bottom-20 -left-14 h-52 w-52 rounded-full bg-white/10 blur-3xl" />
              <div className="relative">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                    <ScooterLogo className="h-6 w-6 text-white" />
                  </span>
                  <span className="text-sm font-extrabold leading-[1.2] tracking-wide">
                    Delivery Partner
                    <br />
                    Platform
                  </span>
                </div>
                <div className="mt-10 max-w-[230px]">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/80">Move together</p>
                  <h1 className="mt-2.5 text-[27px] font-extrabold leading-[1.12]">One account. Every delivery.</h1>
                  <p className="mt-3 text-sm leading-6 text-white/85">
                    Switch roles, open your workspace and manage every delivery from one place.
                  </p>
                </div>
              </div>
              <p className="relative text-xs leading-5 text-white/75">
                Secure account setup with one-time email or mobile verification.
              </p>
            </aside>

            <section className="px-5 py-4 sm:px-7 sm:py-5">
              <div className="mb-4 flex items-center gap-2 md:hidden">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#FFF1E4] text-[#F25C05]">
                  <ScooterLogo className="h-5 w-5" />
                </span>
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#F25C05]">Delivery Partner Platform</p>
              </div>
              <AccountPanel
                user={currentUser}
                onUserChange={setCurrentUser}
                onLoggedOut={handleLoggedOut}
              />
            </section>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-5xl overflow-hidden rounded-3xl border border-orange-100 bg-white shadow-[0_24px_70px_rgba(242,92,5,0.10)]">
          <div className="grid min-h-[640px] md:grid-cols-[0.85fr_1.15fr]">
            <aside
              className="relative hidden flex-col justify-between overflow-hidden p-10 text-white md:flex"
              style={{ background: 'linear-gradient(180deg, #F76B0C 0%, #F05800 58%, #E95200 100%)' }}
            >
              <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-amber-200/25 blur-3xl" />
              <div className="absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
              <div className="relative">
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                    <ScooterLogo className="h-7 w-7 text-white" />
                  </span>
                  <span className="font-extrabold tracking-wide">Delivery Partner Platform</span>
                </div>
                <div className="mt-24 max-w-sm">
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/80">Move together</p>
                  <h1 className="mt-4 text-4xl font-extrabold leading-tight">A simpler way to get moving.</h1>
                  <p className="mt-5 leading-7 text-white/85">Create one account to order deliveries or join the partner network.</p>
                </div>
              </div>
              <p className="relative text-sm text-white/75">Secure account setup with one-time email or mobile verification.</p>
            </aside>

            <section className="px-5 py-8 sm:px-10 sm:py-10 lg:px-14">
              <div className="mx-auto max-w-lg">
                <div className="mb-8 md:hidden">
                  <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-[#F25C05]">
                    <ScooterLogo className="h-5 w-5 text-[#F25C05]" />
                    Delivery Partner Platform
                  </p>
                </div>
                <>
                  <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-orange-100 bg-[#FFF4EA] p-1" role="tablist" aria-label="Account access">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === 'login'}
                      onClick={() => switchAuthMode('login')}
                      className={`rounded-lg px-3 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40 ${authMode === 'login' ? 'bg-white text-[#C2410C] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Log in
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === 'register'}
                      onClick={() => switchAuthMode('register')}
                      className={`rounded-lg px-3 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40 ${authMode === 'register' ? 'bg-white text-[#C2410C] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Create account
                    </button>
                  </div>

                  {authMode === 'login' ? (
                    loginStage === 'identifier' ? (
                      <>
                        <div className="mb-7">
                          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F25C05]">Welcome back</p>
                          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">Log in to your account</h2>
                          <p className="mt-2 text-sm leading-6 text-slate-500">Enter your email address or mobile number and we’ll send you a one-time code. No password needed.</p>
                        </div>

                        {notice && (
                          <div role={noticeIsError ? 'alert' : 'status'} className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeIsError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                            {notice}
                          </div>
                        )}

                        <form onSubmit={submitLoginIdentifier} noValidate className="space-y-4">
                          <div>
                            <label htmlFor="identifier" className="text-sm font-medium text-slate-700">Email or mobile number</label>
                            <input
                              id="identifier"
                              name="identifier"
                              autoComplete="username"
                              required
                              value={loginForm.identifier}
                              onChange={(event) => updateLoginField('identifier', event.target.value)}
                              className={loginInputClass('identifier')}
                              placeholder="you@example.com or 9876543210"
                              aria-invalid={Boolean(loginErrors.identifier)}
                              aria-describedby={loginErrors.identifier ? 'identifier_error' : undefined}
                            />
                            {loginErrors.identifier && <p id="identifier_error" className="mt-1 text-xs text-rose-700">{loginErrors.identifier}</p>}
                          </div>

                          <button
                            type="submit"
                            disabled={loginSubmitting}
                            className="mt-2 flex w-full items-center justify-center rounded-xl bg-[#F25C05] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {loginSubmitting ? <><span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />Sending code…</> : 'Send verification code'}
                          </button>
                          <p className="text-center text-xs leading-5 text-slate-500">
                            New here?{' '}
                            <button type="button" onClick={() => switchAuthMode('register')} className="font-semibold text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40">
                              Create an account
                            </button>
                          </p>
                        </form>
                      </>
                    ) : (
                      <>
                        <div className="mb-7">
                          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F25C05]">One-time code</p>
                          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">Enter verification code</h2>
                          <p className="mt-2 text-sm leading-6 text-slate-500">We sent a six-digit code to your email address or mobile number. It expires after 10 minutes.</p>
                        </div>

                        {notice && (
                          <div role={noticeIsError ? 'alert' : 'status'} className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeIsError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                            {notice}
                          </div>
                        )}

                        <form onSubmit={submitLoginOtp} noValidate className="space-y-4">
                          <div className="rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-4 py-3">
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Code sent for</p>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                              <p className="break-all text-sm font-semibold text-slate-900">{loginForm.identifier.trim()}</p>
                              <button type="button" onClick={changeLoginIdentifier} className="text-xs font-semibold text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40">
                                Change
                              </button>
                            </div>
                          </div>

                          <div>
                            <label htmlFor="login_otp" className="text-sm font-medium text-slate-700">Six-digit code</label>
                            <input
                              id="login_otp"
                              name="otp"
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              pattern="[0-9]{6}"
                              maxLength={6}
                              required
                              value={loginForm.otp}
                              onChange={(event) => updateLoginField('otp', event.target.value.replace(/\D/g, '').slice(0, 6))}
                              className={`${loginInputClass('otp')} text-center text-lg tracking-[0.4em]`}
                              aria-invalid={Boolean(loginErrors.otp)}
                              aria-describedby={loginErrors.otp ? 'login_otp_error' : undefined}
                            />
                            {loginErrors.otp && <p id="login_otp_error" className="mt-1 text-xs text-rose-700">{loginErrors.otp}</p>}
                          </div>

                          <button
                            type="submit"
                            disabled={loginVerifying || loginForm.otp.length !== 6}
                            className="mt-2 flex w-full items-center justify-center rounded-xl bg-[#F25C05] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {loginVerifying ? <><span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />Verifying…</> : 'Verify and log in'}
                          </button>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={loginResending || loginCooldown > 0}
                              onClick={() => void resendLoginCode()}
                              className="rounded-xl px-2 py-2 text-sm font-semibold text-[#C2410C] hover:bg-[#FFF1E4] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40 disabled:cursor-not-allowed disabled:text-slate-400"
                            >
                              {loginCooldown > 0 ? `Resend in ${loginCooldown}s` : loginResending ? 'Sending…' : 'Resend code'}
                            </button>
                            <button
                              type="button"
                              onClick={changeLoginIdentifier}
                              className="rounded-xl px-2 py-2 text-sm font-semibold text-slate-600 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40"
                            >
                              Use a different contact
                            </button>
                          </div>
                        </form>
                      </>
                    )
                  ) : page === 'register' ? (
                    <>
                      <div className="mb-7">
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F25C05]">Get started</p>
                        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">Create your account</h2>
                        <p className="mt-2 text-sm leading-6 text-slate-500">Enter your details and choose whether you want to verify by email or mobile.</p>
                      </div>

                      {notice && <div role={noticeIsError ? 'alert' : 'status'} className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeIsError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{notice}</div>}

                      <form onSubmit={submitRegistration} noValidate className="space-y-4">
                        <div>
                          <label htmlFor="full_name" className="text-sm font-medium text-slate-700">Full name</label>
                          <input id="full_name" name="full_name" autoComplete="name" required value={form.full_name} onChange={(event) => updateField('full_name', event.target.value)} className={inputClass('full_name')} placeholder="Ajay Kumar" aria-invalid={Boolean(fieldErrors.full_name)} aria-describedby={fieldErrors.full_name ? 'full_name_error' : undefined} />
                          {fieldErrors.full_name && <p id="full_name_error" className="mt-1 text-xs text-rose-700">{fieldErrors.full_name}</p>}
                        </div>

                        <fieldset>
                          <legend className="text-sm font-medium text-slate-700">Verification contact</legend>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            {(['email', 'mobile'] as const).map((channel) => (
                              <label key={channel} className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm font-semibold transition ${form.contactChannel === channel ? 'border-[#F25C05] bg-[#FFF7F1] text-[#C2410C] ring-2 ring-[#F25C05]/15' : 'border-[#EFE5DA] text-slate-700 hover:border-[#F25C05]/40'}`}>
                                <input type="radio" name="contactChannel" value={channel} checked={form.contactChannel === channel} onChange={() => updateContactChannel(channel)} className="accent-[#F25C05]" />
                                {channel === 'email' ? 'Email address' : 'Mobile number'}
                              </label>
                            ))}
                          </div>
                        </fieldset>

                        {form.contactChannel === 'email' ? (
                          <div>
                            <label htmlFor="email" className="text-sm font-medium text-slate-700">Email address</label>
                            <input id="email" name="email" type="email" autoComplete="email" required value={form.email} onChange={(event) => updateField('email', event.target.value)} className={inputClass('email')} placeholder="you@example.com" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'email_error' : undefined} />
                            {fieldErrors.email && <p id="email_error" className="mt-1 text-xs text-rose-700">{fieldErrors.email}</p>}
                          </div>
                        ) : (
                          <div>
                            <label htmlFor="mobile" className="text-sm font-medium text-slate-700">Mobile number</label>
                            <input id="mobile" name="mobile" type="tel" autoComplete="tel" inputMode="tel" required value={form.mobile} onChange={(event) => updateField('mobile', event.target.value)} className={inputClass('mobile')} placeholder="9876543210" aria-invalid={Boolean(fieldErrors.mobile)} aria-describedby={fieldErrors.mobile ? 'mobile_error' : undefined} />
                            {fieldErrors.mobile && <p id="mobile_error" className="mt-1 text-xs text-rose-700">{fieldErrors.mobile}</p>}
                          </div>
                        )}

                        <fieldset>
                          <legend className="text-sm font-medium text-slate-700">Choose your account role</legend>
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            {([
                              ['customer', 'Customer', 'Send and receive deliveries.'],
                              ['partner', 'Delivery Partner', 'Join the delivery network.'],
                            ] as const).map(([role, title, description]) => (
                              <label key={role} className={`flex cursor-pointer gap-3 rounded-xl border p-3.5 transition ${form.role === role ? 'border-[#F25C05] bg-[#FFF7F1] ring-2 ring-[#F25C05]/15' : 'border-[#EFE5DA] hover:border-[#F25C05]/40'}`}>
                                <input type="radio" name="role" value={role} checked={form.role === role} onChange={() => updateField('role', role)} className="mt-1 accent-[#F25C05]" />
                                <span><span className="block text-sm font-semibold">{title}</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">{description}</span></span>
                              </label>
                            ))}
                          </div>
                          {fieldErrors.role && <p className="mt-1 text-xs text-rose-700">{fieldErrors.role}</p>}
                          <p className="mt-2 rounded-xl bg-[#FAF7F3] px-3 py-2 text-xs leading-5 text-slate-600">
                            Choose carefully: this account keeps the role selected here. Adding the other role
                            later is not available yet.
                          </p>
                        </fieldset>

                        <button type="submit" disabled={submitting} className="mt-2 flex w-full items-center justify-center rounded-xl bg-[#F25C05] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60">
                          {submitting ? <><span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />Creating account…</> : 'Create account'}
                        </button>
                        <p className="text-center text-xs leading-5 text-slate-500">We’ll send a six-digit verification code to your {form.contactChannel === 'email' ? 'email address' : 'mobile number'}. No password is needed.</p>
                      </form>
                    </>
                  ) : page === 'verify' ? (
                    <>
                      <div className="mb-7">
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F25C05]">Contact verification</p>
                        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">Verify your contact</h2>
                        <p className="mt-2 text-sm leading-6 text-slate-500">
                          Enter the six-digit code sent to your {registrationChannel === 'email' ? 'email address' : 'mobile number'}. Codes expire after 10 minutes.
                        </p>
                      </div>
                      {notice && <div role={noticeIsError ? 'alert' : 'status'} className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeIsError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{notice}</div>}
                      <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-extrabold text-slate-900">{registrationChannel === 'email' ? 'Email address' : 'Mobile number'}</h3>
                            <p className="mt-1 break-all text-sm text-slate-500">{registrationDestination}</p>
                          </div>
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">Pending</span>
                        </div>
                        <label htmlFor="registration_otp" className="mt-4 block text-sm font-medium text-slate-700">Six-digit code</label>
                        <input
                          id="registration_otp"
                          name="otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          value={code}
                          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          className="mt-1.5 block w-full rounded-xl border border-[#EFE5DA] px-3.5 py-3 text-center text-lg tracking-[0.4em] outline-none focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15"
                          aria-label={`${registrationChannel} verification code`}
                        />
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={verifying || code.length !== 6}
                            onClick={() => void verifyRegistration()}
                            className="rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {verifying ? 'Verifying…' : `Verify ${registrationChannel === 'email' ? 'email' : 'mobile'}`}
                          </button>
                          <button
                            type="button"
                            disabled={resending || registerCooldown > 0}
                            onClick={() => void resendRegistrationCode()}
                            className="rounded-xl px-2 py-2.5 text-sm font-semibold text-[#C2410C] hover:bg-[#FFF1E4] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40 disabled:cursor-not-allowed disabled:text-slate-400"
                          >
                            {registerCooldown > 0 ? `Resend in ${registerCooldown}s` : resending ? 'Sending…' : 'Resend code'}
                          </button>
                        </div>
                      </section>
                      <button
                        type="button"
                        onClick={() => {
                          setPage('register')
                          setCode('')
                          setRegisterResendUntil(0)
                          setNotice('')
                          setNoticeIsError(false)
                        }}
                        className="mt-5 text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40"
                      >
                        ← Change registration details
                      </button>
                    </>
                  ) : (
                    <div className="py-16 text-center">
                      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-2xl text-emerald-700" aria-hidden="true">✓</div>
                      <h2 className="mt-5 text-2xl font-extrabold text-slate-900">Contact verified</h2>
                      {notice && <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-600">{notice}</p>}
                      {form.role === 'partner' && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Partner role stays unavailable until admin approval.</p>}
                      <button
                        type="button"
                        onClick={() => {
                          const identifier = registrationChannel === 'email'
                            ? form.email.trim().toLowerCase()
                            : form.mobile.trim()
                          setLoginForm({ identifier, otp: '' })
                          setLoginStage('identifier')
                          setLoginErrors({})
                          setLoginResendUntil(0)
                          setAuthMode('login')
                          setNotice('Registration verified. Log in to continue.')
                          setNoticeIsError(false)
                        }}
                        className="mt-6 rounded-xl bg-[#F25C05] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
                      >
                        Continue to login
                      </button>
                    </div>
                  )}
                </>
              </div>
            </section>
          </div>
        </div>
      )}
    </main>
  )

  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center bg-[#FAF7F3]">
          <p role="status" className="text-sm text-slate-500">Loading…</p>
        </div>
      }
    >
    <Routes>
      <Route path="/" element={authHome} />
      <Route
        path="/partner"
        element={
          <PartnerRoute
            checkingSession={checkingSession}
            user={currentUser}
            onUserChange={setCurrentUser}
            onLoggedOut={handleLoggedOut}
          />
        }
      >
        <Route index element={<PartnerEntryRedirect />} />
        <Route element={<RequireActivePartner />}>
          <Route path="dashboard" element={<PartnerDashboardPage />} />
          <Route path="offers" element={<PartnerOffersPage />} />
          <Route path="offers/:offerId" element={<PartnerOpportunityPage />} />
          <Route path="deliveries" element={<PartnerDeliveriesPage />} />
          <Route path="deliveries/:requestId" element={<DeliveryDetailPage />} />
          <Route path="messages" element={<PartnerMessagesPage />} />
          <Route path="messages/:requestId" element={<PartnerMessagesPage />} />
          <Route path="settings" element={<PartnerSettingsPage />} />
        </Route>
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<PartnerProfilePage />} />
        <Route path="profile/edit" element={<PartnerEditProfilePage />} />
        <Route path="service" element={<PartnerServicePage />} />
        <Route path="service/new" element={<PartnerServiceFormPage mode="create" />} />
        <Route path="service/edit" element={<PartnerServiceFormPage mode="edit" />} />
        <Route path="kyc" element={<Navigate to="/partner/profile?tab=kyc" replace />} />
        <Route path="kyc/status" element={<Navigate to="/partner/profile?tab=status" replace />} />
        <Route path="*" element={<PartnerEntryRedirect />} />
      </Route>
      <Route
        path="/customer"
        element={
          <CustomerRoute
            checkingSession={checkingSession}
            user={currentUser}
            onUserChange={setCurrentUser}
            onLoggedOut={handleLoggedOut}
          />
        }
      >
        <Route index element={<Navigate to="/customer/dashboard" replace />} />
        <Route path="dashboard" element={<CustomerDashboardPage />} />
        <Route path="requests" element={<CustomerRequestsPage />} />
        <Route path="requests/new" element={<NewRequestPage />} />
        <Route path="requests/new/pickup-drop" element={<Navigate to="/customer/requests/new" replace />} />
        <Route path="requests/:requestId" element={<DeliveryDetailPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="*" element={<Navigate to="/customer/dashboard" replace />} />
      </Route>
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin" element={<AdminRoute />}>
        <Route index element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboardPage />} />
        <Route path="applications" element={<AdminApplicationsPage />} />
        <Route path="applications/:partnerId" element={<AdminApplicationDetailPage />} />
        <Route path="services" element={<AdminServicesPage />} />
        <Route path="reports" element={<AdminReportsPage />} />
        <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  )
}

export default App
