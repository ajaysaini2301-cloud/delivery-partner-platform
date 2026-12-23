import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { getApiError } from '../api'
import AdminLayout from '../layouts/AdminLayout'
import { adminService } from '../services/adminService'
import type { AdminAccount } from '../types/admin'
import { adminErrorMessage } from '../utils/adminPresentation'

type SessionState =
  | { kind: 'checking' }
  | { kind: 'ready'; admin: AdminAccount }
  | { kind: 'anonymous' }
  | { kind: 'denied' }
  | { kind: 'error'; message: string }

function SessionLoader() {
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

function AdminAccessDenied() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200/60">
        <p className="text-sm font-semibold text-indigo-700">Admin console</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          Admin access unavailable
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          This Admin account is inactive or unavailable. Ask the system owner to check the Admin
          provisioning before signing in again.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link
            to="/admin/login"
            className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          >
            Admin sign in
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            Main site
          </Link>
        </div>
      </section>
    </div>
  )
}

function AdminRoute() {
  const location = useLocation()
  const [state, setState] = useState<SessionState>({ kind: 'checking' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setState({ kind: 'checking' })
    adminService
      .me()
      .then(({ admin }) => {
        if (!cancelled) setState({ kind: 'ready', admin })
      })
      .catch((error) => {
        if (cancelled) return
        const apiError = getApiError(error)
        if (apiError.status === 401) setState({ kind: 'anonymous' })
        else if (apiError.status === 403) setState({ kind: 'denied' })
        else setState({ kind: 'error', message: adminErrorMessage(apiError.message) })
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  if (state.kind === 'checking') return <SessionLoader />
  if (state.kind === 'anonymous') {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }
  if (state.kind === 'denied') return <AdminAccessDenied />
  if (state.kind === 'error') {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200/60">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Could not check Admin session
          </h1>
          <p role="alert" className="mt-3 text-sm leading-6 text-slate-600">
            {state.message}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => setReloadKey((current) => current + 1)}
              className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200"
            >
              Try again
            </button>
            <Link
              to="/admin/login"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              Admin sign in
            </Link>
          </div>
        </section>
      </div>
    )
  }
  return <AdminLayout admin={state.admin} />
}

export default AdminRoute
