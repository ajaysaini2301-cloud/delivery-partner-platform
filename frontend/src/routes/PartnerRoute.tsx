import { Link, Navigate } from 'react-router-dom'
import type { AuthUser } from '../api'
import PartnerLayout from '../layouts/PartnerLayout'

interface PartnerRouteProps {
  checkingSession: boolean
  user: AuthUser | null
  onLoggedOut: (message?: string, isError?: boolean) => void
}

function SessionLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
      <div role="status" className="text-center">
        <span
          aria-hidden="true"
          className="mx-auto block h-8 w-8 animate-spin rounded-full border-4 border-indigo-100 border-t-indigo-700"
        />
        <p className="mt-4 text-sm text-slate-500">Checking your session…</p>
      </div>
    </div>
  )
}

function PartnerAccessDenied() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200/60">
        <p className="text-sm font-semibold text-indigo-700">Partner workspace</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Partner access required</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          This account does not have the Delivery Partner role assigned. Return to your account to continue.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
        >
          Back to account
        </Link>
      </section>
    </div>
  )
}

function PartnerRoute({ checkingSession, user, onLoggedOut }: PartnerRouteProps) {
  if (checkingSession) return <SessionLoader />
  if (!user) return <Navigate to="/" replace />
  if (!user.roles.includes('partner')) return <PartnerAccessDenied />
  return <PartnerLayout user={user} onLoggedOut={onLoggedOut} />
}

export default PartnerRoute
