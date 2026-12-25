import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { authApi, getApiError } from '../api'
import type { AuthUser } from '../api'
import CustomerLayout from '../layouts/CustomerLayout'
import { deliveryErrorMessage } from '../utils/deliveryPresentation'

interface CustomerRouteProps {
  checkingSession: boolean
  user: AuthUser | null
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}

function CustomerRoleGate({
  user,
  onUserChange,
  onLoggedOut,
}: {
  user: AuthUser
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}) {
  const [switching, setSwitching] = useState(false)
  const [error, setError] = useState('')

  async function switchToCustomer() {
    if (switching) return
    setSwitching(true)
    setError('')
    try {
      const result = await authApi.switchRole('customer')
      onUserChange({ ...user, active_role: result.active_role })
    } catch (failure) {
      const apiError = getApiError(failure)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setError(deliveryErrorMessage(apiError.message))
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-[#F6F7FA] px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-orange-100 bg-white p-8 text-center shadow-xl shadow-orange-100/50">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#FFF1E4] text-lg font-extrabold text-[#C2410C]">
          DP
        </span>
        <p className="mt-4 text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">
          Customer workspace
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
          Switch to Customer role
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Your active role is currently {user.active_role ?? 'not set'}. Switch your active role to
          Customer to create and manage delivery requests. This manual switch applies to every signed-in
          session.
        </p>
        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
          >
            {error}
          </div>
        )}
        <button
          type="button"
          disabled={switching}
          onClick={() => void switchToCustomer()}
          className="mt-6 inline-flex items-center rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {switching && (
            <span
              aria-hidden="true"
              className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            />
          )}
          {switching ? 'Switching role…' : 'Switch to Customer role'}
        </button>
        <div className="mt-4">
          <Link
            to="/"
            className="text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/40"
          >
            Back to account
          </Link>
        </div>
      </section>
    </div>
  )
}

function CustomerRoute({ checkingSession, user, onUserChange, onLoggedOut }: CustomerRouteProps) {
  if (checkingSession) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#F6F7FA] px-4">
        <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-orange-100 border-t-[#F25C05]"
          />
          Checking your session…
        </p>
      </div>
    )
  }
  if (!user) return <Navigate to="/" replace />
  if (!user.roles.includes('customer')) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#F6F7FA] px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-orange-100 bg-white p-8 text-center shadow-xl shadow-orange-100/50">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#FFF1E4] text-lg font-extrabold text-[#C2410C]">
            DP
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            Customer access required
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            This account does not have the Customer role assigned.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
          >
            Back to account
          </Link>
        </section>
      </div>
    )
  }
  if (user.active_role !== 'customer') {
    return (
      <CustomerRoleGate user={user} onUserChange={onUserChange} onLoggedOut={onLoggedOut} />
    )
  }
  return <CustomerLayout user={user} onLoggedOut={onLoggedOut} />
}

export default CustomerRoute
