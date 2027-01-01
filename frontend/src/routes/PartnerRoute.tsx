import { Link, Navigate, Outlet, useOutletContext } from 'react-router-dom'
import type { AuthUser } from '../api'
import PartnerLayout from '../layouts/PartnerLayout'
import type { PartnerOutletContext } from '../types/partner'
import { isActivePartnerWorkspace, partnerOnboardingPath } from '../utils/partnerAccess'

interface PartnerRouteProps {
  checkingSession: boolean
  user: AuthUser | null
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}

function SessionLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#FAF7F3] px-4">
      <div role="status" className="text-center">
        <span
          aria-hidden="true"
          className="mx-auto block h-8 w-8 animate-spin rounded-full border-4 border-orange-100 border-t-[#F25C05]"
        />
        <p className="mt-4 text-sm text-slate-500">Checking your session…</p>
      </div>
    </div>
  )
}

function PartnerAccessDenied() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#FAF7F3] px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-[#F1E8DF] bg-white p-8 text-center shadow-[0_12px_36px_rgba(120,72,30,0.08)]">
        <p className="text-sm font-semibold text-[#C2410C]">Partner workspace</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Partner access required</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          This account does not have the Delivery Partner role assigned. Return to your account to continue.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
        >
          Back to account
        </Link>
      </section>
    </div>
  )
}

export function PartnerEntryRedirect() {
  const { user } = useOutletContext<PartnerOutletContext>()
  return (
    <Navigate
      to={isActivePartnerWorkspace(user) ? '/partner/dashboard' : partnerOnboardingPath(user)}
      replace
    />
  )
}

export function RequireActivePartner() {
  const context = useOutletContext<PartnerOutletContext>()
  if (!isActivePartnerWorkspace(context.user)) {
    return <Navigate to={partnerOnboardingPath(context.user)} replace />
  }
  return <Outlet context={context} />
}

function PartnerRoute({ checkingSession, user, onUserChange, onLoggedOut }: PartnerRouteProps) {
  if (checkingSession) return <SessionLoader />
  if (!user) return <Navigate to="/" replace />
  if (!user.roles.includes('partner')) return <PartnerAccessDenied />
  return (
    <PartnerLayout
      user={user}
      onUserChange={onUserChange}
      onLoggedOut={onLoggedOut}
    />
  )
}

export default PartnerRoute
