import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import { adminService } from '../../services/adminService'
import { adminErrorMessage, safeAdminRedirect } from '../../utils/adminPresentation'

interface LoginFieldErrors {
  identifier?: string
  password?: string
}

function AdminLoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const locationState = (location.state ?? null) as { from?: unknown; notice?: unknown } | null
  const initialNotice = typeof locationState?.notice === 'string' ? locationState.notice : ''
  const redirectTo = safeAdminRedirect(locationState?.from)

  const [checkingExisting, setCheckingExisting] = useState(true)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [notice, setNotice] = useState(initialNotice)
  const [noticeIsError, setNoticeIsError] = useState(false)

  useEffect(() => {
    let cancelled = false
    adminService
      .me()
      .then(() => {
        if (!cancelled) navigate(redirectTo, { replace: true })
      })
      .catch(() => {
        // No active Admin session (401) or unavailable account: keep the login form.
      })
      .finally(() => {
        if (!cancelled) setCheckingExisting(false)
      })
    return () => {
      cancelled = true
    }
  }, [navigate, redirectTo])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors: LoginFieldErrors = {}
    if (!identifier.trim()) errors.identifier = 'Enter your Admin email address or mobile number.'
    if (!password) errors.password = 'Enter your password.'
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setNotice('')
    setNoticeIsError(false)
    try {
      await adminService.login(identifier.trim(), password)
      navigate(redirectTo, { replace: true })
    } catch (error) {
      setNotice(adminErrorMessage(getApiError(error).message))
      setNoticeIsError(true)
    } finally {
      setSubmitting(false)
    }
  }

  if (checkingExisting) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
        <div role="status" className="text-center">
          <span
            aria-hidden="true"
            className="mx-auto block h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-900"
          />
          <p className="mt-4 text-sm text-slate-500">Checking your Admin session…</p>
        </div>
      </div>
    )
  }

  const inputClass = (field: keyof LoginFieldErrors) =>
    `mt-1.5 block w-full rounded-xl border bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 ${
      fieldErrors[field] ? 'border-rose-400' : 'border-slate-200'
    }`

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-md">
        <div className="mb-5 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            ← Back to main site
          </Link>
          <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
            Admin only
          </span>
        </div>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/60 sm:p-8">
          <p className="text-sm font-semibold text-indigo-700">Internal operations</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Admin sign in</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Use the Admin account provisioned from the server CLI. Customer and Delivery Partner
            logins do not work here.
          </p>

          {notice && (
            <div
              role={noticeIsError ? 'alert' : 'status'}
              className={`mt-5 rounded-xl border px-4 py-3 text-sm leading-6 ${
                noticeIsError
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-sky-200 bg-sky-50 text-sky-800'
              }`}
            >
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin_identifier" className="text-sm font-medium text-slate-700">
                Admin email or mobile number
              </label>
              <input
                id="admin_identifier"
                name="identifier"
                autoComplete="username"
                required
                value={identifier}
                onChange={(event) => {
                  setIdentifier(event.target.value)
                  setFieldErrors((current) => ({ ...current, identifier: undefined }))
                  setNotice('')
                }}
                className={inputClass('identifier')}
                placeholder="admin@example.com or 9876543210"
                aria-invalid={Boolean(fieldErrors.identifier)}
                aria-describedby={fieldErrors.identifier ? 'admin_identifier_error' : undefined}
              />
              {fieldErrors.identifier && (
                <p id="admin_identifier_error" className="mt-1 text-xs text-rose-700">
                  {fieldErrors.identifier}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="admin_password" className="text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin_password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    setFieldErrors((current) => ({ ...current, password: undefined }))
                    setNotice('')
                  }}
                  className={`${inputClass('password')} pr-16`}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'admin_password_error' : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-3 my-auto h-8 rounded px-1 text-xs font-semibold text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-pressed={showPassword}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              {fieldErrors.password && (
                <p id="admin_password_error" className="mt-1 text-xs text-rose-700">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Signing in…
                </>
              ) : (
                'Sign in to Admin console'
              )}
            </button>
          </form>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500">
            Admin accounts cannot be created through public registration. Admin sessions use a
            separate cookie and are never shared with Customer or Delivery Partner sessions.
          </div>
        </section>
      </div>
    </main>
  )
}

export default AdminLoginPage
