import { useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi, getApiError } from './api'
import type { AuthUser, UserRole } from './api'
import {
  isActivePartnerWorkspace,
  partnerApprovalLabel,
} from './utils/partnerAccess'

const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'Customer',
  partner: 'Delivery Partner',
}

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  customer: 'Create and track delivery requests.',
  partner: 'Complete profile and KYC onboarding for admin approval, then accept deliveries.',
}

function roleDescription(role: UserRole, user: AuthUser): string {
  if (role === 'customer') return ROLE_DESCRIPTIONS.customer
  switch (user.partner_approval_status) {
    case 'approved':
      return user.active_role === 'partner'
        ? 'Approved and active. Open the partner dashboard to manage availability, offers and deliveries.'
        : 'Approved. Switch your active role to Delivery Partner to accept and manage deliveries.'
    case 'pending':
      return 'KYC approval pending. Complete onboarding and wait for admin review before switching.'
    case 'rejected':
      return 'Application rejected. The Delivery Partner role cannot be activated.'
    default:
      return 'Complete partner profile and KYC onboarding; the role unlocks after admin approval.'
  }
}

function partnerSwitchLabel(user: AuthUser): string {
  switch (user.partner_approval_status) {
    case 'approved':
      return 'Switch to Delivery Partner'
    case 'pending':
      return 'Approval pending'
    case 'rejected':
      return 'Application rejected'
    default:
      return 'Approval required'
  }
}

function approvalBadgeClass(status: string | null): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-100 text-emerald-800'
    case 'pending':
      return 'bg-amber-100 text-amber-800'
    case 'rejected':
      return 'bg-rose-100 text-rose-800'
    default:
      return 'bg-slate-100 text-slate-600'
  }
}

function actionErrorMessage(code: string): string {
  switch (code) {
    case 'partner_approval_required':
      return 'Partner role activation requires an approved KYC application. Complete partner onboarding and wait for admin approval.'
    case 'role_not_assigned':
      return 'That role is not assigned to this account.'
    case 'customer_role_required':
      return 'Only an active Customer account can add the Delivery Partner role.'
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
  const [addingPartner, setAddingPartner] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeIsError, setNoticeIsError] = useState(false)

  const activeLabel = user.active_role ? ROLE_LABELS[user.active_role] : null
  const contactDetails = [user.email, user.mobile].filter(Boolean).join(' · ')
  const busy = switching !== null || addingPartner || loggingOut
  const canAddPartnerRole =
    user.active_role === 'customer' &&
    user.roles.includes('customer') &&
    !user.roles.includes('partner')
  const partnerApproved = user.partner_approval_status === 'approved'
  const activePartner = isActivePartnerWorkspace(user)
  const partnerHeading =
    user.partner_approval_status === 'rejected'
      ? 'Partner application'
      : partnerApproved
        ? 'Partner workspace'
        : 'Partner onboarding'
  const partnerDescription = activePartner
    ? 'You are approved and operating as a Delivery Partner. Open the dashboard to manage availability, offers and deliveries.'
    : partnerApproved
      ? 'Your partner approval is complete, but another role is currently active. Switch to Delivery Partner in Roles above to unlock partner operations. This applies to every signed-in session.'
      : user.partner_approval_status === 'rejected'
        ? 'Your KYC application was rejected. This decision is final and the Delivery Partner role cannot be activated.'
        : user.partner_approval_status === 'pending'
          ? 'Complete your partner profile, upload KYC documents and wait for admin review. Partner operations unlock after approval and switching your active role.'
          : 'Set up your partner profile and upload KYC documents to apply. Partner operations unlock after admin approval and switching your active role.'
  const partnerSectionClass = activePartner
    ? 'border-emerald-200 bg-emerald-50/60'
    : user.partner_approval_status === 'rejected'
      ? 'border-rose-200 bg-rose-50/60'
      : 'border-orange-200 bg-[#FFFBF7]'
  const partnerLinkTo = activePartner
    ? '/partner/dashboard'
    : user.partner_approval_status === 'rejected'
      ? '/partner/kyc/status'
      : '/partner/profile'
  const partnerLinkLabel = activePartner
    ? 'Open partner dashboard'
    : user.partner_approval_status === 'rejected'
      ? 'View application status'
      : user.partner_approval_status === 'pending'
        ? 'Continue partner onboarding'
        : partnerApproved
          ? 'Review partner profile'
          : 'Start partner onboarding'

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

  async function addPartnerRole() {
    if (busy || !canAddPartnerRole) return
    setAddingPartner(true)
    setNotice('')
    try {
      const result = await authApi.addPartnerRole()
      onUserChange(result.user)
      setNotice(
        'Delivery Partner role added. Complete partner onboarding; your active role stays Customer until admin approval and a manual switch.',
      )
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
      setAddingPartner(false)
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
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#F25C05]">Account</p>
          <h2 className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[27px]">
            Welcome, {user.full_name}
          </h2>
          {contactDetails && (
            <p className="mt-1 break-all text-[13px] leading-5 text-slate-500">{contactDetails}</p>
          )}
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
            activeLabel ? 'bg-[#FFF1E4] text-[#C2410C]' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#F25C05]" aria-hidden="true" />
          Active: {activeLabel ?? 'None'}
        </span>
      </header>

      {notice && (
        <div
          role={noticeIsError ? 'alert' : 'status'}
          className={`mt-3 rounded-xl border px-3.5 py-2.5 text-[13px] leading-5 ${
            noticeIsError
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice}
        </div>
      )}

      <div className="mt-4 grid gap-3 lg:grid-cols-2 lg:items-start">
        <div className="space-y-3">
          <section
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
            aria-labelledby="active_role_title"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="active_role_title" className="text-sm font-extrabold text-slate-900">
                Active role
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  activeLabel ? 'bg-[#FFF1E4] text-[#C2410C]' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {activeLabel ?? 'No active role'}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-500">
              One active role per account. Changing it applies to every signed-in session.
            </p>
          </section>

          <section
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
            aria-labelledby="roles_title"
          >
            <h3 id="roles_title" className="text-sm font-extrabold text-slate-900">
              Roles on this account
            </h3>
            {user.roles.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No roles are assigned to this account yet.</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {user.roles.map((role) => {
                  const active = role === user.active_role
                  return (
                    <div
                      key={role}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                        active ? 'border-[#F25C05]/40 bg-[#FFF7F1]' : 'border-slate-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[13px] font-bold text-slate-900">{ROLE_LABELS[role]}</p>
                          {role === 'partner' && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${approvalBadgeClass(
                                user.partner_approval_status,
                              )}`}
                            >
                              {partnerApprovalLabel(user.partner_approval_status)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                          {roleDescription(role, user)}
                        </p>
                      </div>
                      {active ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || (role === 'partner' && !partnerApproved)}
                          onClick={() => void switchRole(role)}
                          className="shrink-0 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#C2410C] transition hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {switching === role
                            ? 'Switching…'
                            : role === 'partner'
                              ? partnerSwitchLabel(user)
                              : `Switch to ${ROLE_LABELS[role]}`}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {canAddPartnerRole && (
              <div className="mt-3 rounded-xl border border-orange-200 bg-[#FFFBF7] p-3">
                <p className="text-[13px] font-bold text-slate-900">Become a Delivery Partner</p>
                <p className="mt-1 text-[11px] leading-4 text-slate-600">
                  Add the Delivery Partner role to this account. Your active role stays Customer;
                  partner operations unlock after admin approval and a manual role switch.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void addPartnerRole()}
                  className="mt-2.5 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#C2410C] transition hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {addingPartner ? 'Adding role...' : 'Become a Delivery Partner'}
                </button>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-3">
          {user.roles.includes('customer') && (
            <section
              className="rounded-2xl border border-[#FED7AA] bg-[#FFF7F1] p-4"
              aria-labelledby="customer_workspace_title"
            >
              <h3 id="customer_workspace_title" className="text-sm font-extrabold text-slate-900">
                Customer workspace
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                Create delivery requests, choose partners, agree on the price and track every delivery. Your active
                role must be Customer.
              </p>
              <Link
                to="/customer/dashboard"
                className="mt-3 inline-flex rounded-xl bg-[#F25C05] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
              >
                Open customer dashboard
              </Link>
            </section>
          )}

          {user.roles.includes('partner') && (
            <section
              className={`rounded-2xl border p-4 ${partnerSectionClass}`}
              aria-labelledby="partner_workspace_title"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="partner_workspace_title" className="text-sm font-extrabold text-slate-900">
                  {partnerHeading}
                </h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${approvalBadgeClass(
                    user.partner_approval_status,
                  )}`}
                >
                  {partnerApprovalLabel(user.partner_approval_status)}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">{partnerDescription}</p>
              <Link
                to={partnerLinkTo}
                className="mt-3 inline-flex rounded-xl bg-[#F25C05] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
              >
                {partnerLinkLabel}
              </Link>
            </section>
          )}
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <p className="text-[11px] leading-4 text-slate-500">Access is enforced by the server on every request.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void logout()}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loggingOut ? 'Logging out…' : 'Log out'}
        </button>
      </div>
    </>
  )
}

export default AccountPanel
