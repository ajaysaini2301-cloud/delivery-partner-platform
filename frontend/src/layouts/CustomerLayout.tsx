import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { authApi, getApiError } from '../api'
import type { AuthUser } from '../api'
import NotificationNavLink from '../components/delivery/NotificationNavLink'
import type { DeliveryOutletContext } from '../types/delivery'
import { deliveryErrorMessage } from '../utils/deliveryPresentation'

interface CustomerLayoutProps {
  user: AuthUser
  onLoggedOut: (message?: string, isError?: boolean) => void
}

const NAV_ITEMS = [
  { to: '/customer/requests', label: 'My requests', end: true },
  { to: '/customer/requests/new', label: 'New request', end: true },
] as const

function CustomerLayout({ user, onLoggedOut }: CustomerLayoutProps) {
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  async function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    setLogoutError('')
    try {
      await authApi.logout()
      onLoggedOut('You have been logged out.')
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        onLoggedOut('Your session has expired. Please log in again.', true)
        return
      }
      setLogoutError(deliveryErrorMessage(apiError.message))
    } finally {
      setLoggingOut(false)
    }
  }

  const outletContext: DeliveryOutletContext = { user, onLoggedOut }
  const wrongRole = user.active_role !== 'customer'

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/customer/requests" className="flex items-center gap-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-950 text-sm font-bold text-white">DP</span>
            <span>
              <span className="block text-sm font-semibold text-slate-900">Customer workspace</span>
              <span className="block text-xs text-slate-500">Delivery Partner Platform</span>
            </span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-1 max-w-[12rem] truncate text-sm font-semibold text-slate-800">{user.full_name}</p>
            <Link to="/" className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500">Account</Link>
            <button type="button" disabled={loggingOut} onClick={() => void handleLogout()}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60">
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
        </div>
        <nav aria-label="Customer workspace sections" className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex gap-1 overflow-x-auto pb-3">
            {NAV_ITEMS.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end}
                className={({ isActive }) =>
                  `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                    isActive ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
                {item.label}
              </NavLink>
            ))}
            <NotificationNavLink to="/customer/notifications" />
          </div>
        </nav>
      </header>
      {logoutError && <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><div className="mx-auto max-w-6xl sm:px-2">{logoutError}</div></div>}
      {wrongRole && (
        <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="mx-auto max-w-6xl sm:px-2">
            Your active role is {user.active_role ?? 'not set'}. <Link to="/" className="font-semibold underline">Switch to Customer</Link> on your account page to create and manage requests.
          </div>
        </div>
      )}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet context={outletContext} />
      </main>
    </div>
  )
}

export default CustomerLayout
