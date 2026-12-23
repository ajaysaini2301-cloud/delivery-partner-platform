import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi, getApiError } from './api'
import type { AuthUser, UserRole } from './api'

const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'Customer',
  partner: 'Delivery Partner',
}

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  customer: 'Create and track delivery requests.',
  partner: 'Complete profile and KYC onboarding for admin approval, then accept deliveries.',
}

function actionErrorMessage(code: string): string {
  switch (code) {
    case 'partner_approval_required':
      return 'Partner role activation requires an approved KYC application. Complete partner onboarding and wait for admin approval.'
    case 'role_not_assigned':
      return 'That role is not assigned to this account.'
    case 'invalid_role':
      return 'That role is not supported.'
    case 'unauthenticated':
      return 'Your session has expired. Please log in again.'
    case 'account_unavailable':
      return 'This account is not available.'
    case 'network_error':
      return 'Could not reach the server. Check that the backend is running and try again.'
    default:
      return 'We could not complete that request. Please try again.'
  }
}

interface AccountPanelProps {
  user: AuthUser
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}

function AccountPanel({ user, onUserChange, onLoggedOut }: AccountPanelProps) {
  const [switching, setSwitching] = useState<UserRole | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeIsError, setNoticeIsError] = useState(false)

  const activeLabel = user.active_role ? ROLE_LABELS[user.active_role] : null
  const contactDetails = [user.email, user.mobile].filter(Boolean).join(' · ')
  const busy = switching !== null || loggingOut

  async function switchRole(role: UserRole) {
    if (role === user.active_role || busy) return
    setSwitching(role)
    setNotice('')
    try {
      const result = await authApi.switchRole(role)
      onUserChange({ ...user, active_role: result.active_role })
      setNotice(`Active role is now ${ROLE_LABELS[result.active_role]}. This applies to every session on this account.`)
      setNoticeIsError(false)
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setNotice(actionErrorMessage(apiError.message))
      setNoticeIsError(true)
    } finally {
      setSwitching(null)
    }
  }

  async function logout() {
    if (busy) return
    setLoggingOut(true)
    setNotice('')
    try {
      await authApi.logout()
      onLoggedOut('You have been logged out.')
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setNotice(actionErrorMessage(apiError.message))
      setNoticeIsError(true)
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <>
      <div className="mb-7">
        <p className="text-sm font-semibold text-indigo-700">Account</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">Welcome, {user.full_name}</h2>
        {contactDetails && (
          <p className="mt-2 break-all text-sm leading-6 text-slate-500">{contactDetails}</p>
        )}
      </div>

      {notice && (
        <div
          role={noticeIsError ? 'alert' : 'status'}
          className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeIsError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {notice}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 p-5" aria-labelledby="active_role_title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="active_role_title" className="font-semibold">Active role</h3>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              One active role per account. Changing it applies to every signed-in session.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${activeLabel ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-700'}`}
          >
            {activeLabel ?? 'No active role'}
          </span>
        </div>
      </section>

      {user.roles.includes('customer') && (
        <section
          className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5"
          aria-labelledby="customer_workspace_title"
        >
          <h3 id="customer_workspace_title" className="font-semibold text-slate-900">
            Customer workspace
          </h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Create delivery requests, choose partners, agree on the price and track every delivery.
            Your active role must be Customer.
          </p>
          <Link
            to="/customer/requests"
            className="mt-4 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            Open customer workspace
          </Link>
        </section>
      )}

      {user.roles.includes('partner') && (
        <section
          className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5"
          aria-labelledby="partner_workspace_title"
        >
          <h3 id="partner_workspace_title" className="font-semibold text-slate-900">
            Partner onboarding
          </h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Complete your partner profile, upload KYC documents and track review status. Onboarding is
            available to partner-role accounts before approval.
          </p>
          <Link
            to="/partner/profile"
            className="mt-4 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            Open partner workspace
          </Link>
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-slate-200 p-5" aria-labelledby="roles_title">
        <h3 id="roles_title" className="font-semibold">Roles on this account</h3>
        {user.roles.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No roles are assigned to this account yet.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {user.roles.map((role) => {
              const active = role === user.active_role
              return (
                <div
                  key={role}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${active ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200'}`}
                >
                  <div>
                    <p className="text-sm font-semibold">{ROLE_LABELS[role]}</p>
                    <p className="mt-0.5 text-xs leading-5 text-slate-500">{ROLE_DESCRIPTIONS[role]}</p>
                  </div>
                  {active ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Active</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void switchRole(role)}
                      className="rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {switching === role ? 'Switching…' : `Switch to ${ROLE_LABELS[role]}`}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs leading-5 text-slate-500">Access is enforced by the server on every request.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void logout()}
          className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loggingOut ? 'Logging out…' : 'Log out'}
        </button>
      </div>
    </>
  )
}

export default AccountPanel
