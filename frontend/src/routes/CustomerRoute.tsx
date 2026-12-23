import { Link, Navigate } from 'react-router-dom'
import type { AuthUser } from '../api'
import CustomerLayout from '../layouts/CustomerLayout'

interface CustomerRouteProps {
  checkingSession: boolean
  user: AuthUser | null
  onLoggedOut: (message?: string, isError?: boolean) => void
}

function CustomerRoute({ checkingSession, user, onLoggedOut }: CustomerRouteProps) {
  if (checkingSession) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
        <p role="status" className="text-sm text-slate-500">Checking your session…</p>
      </div>
    )
  }
  if (!user) return <Navigate to="/" replace />
  if (!user.roles.includes('customer')) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200/60">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Customer access required</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">This account does not have the Customer role assigned.</p>
          <Link to="/" className="mt-6 inline-flex rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800">Back to account</Link>
        </section>
      </div>
    )
  }
  return <CustomerLayout user={user} onLoggedOut={onLoggedOut} />
}

export default CustomerRoute
