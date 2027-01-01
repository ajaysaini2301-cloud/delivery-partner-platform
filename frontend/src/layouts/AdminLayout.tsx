import { useCallback, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { getApiError } from '../api'
import { adminService } from '../services/adminService'
import type { AdminAccount, AdminOutletContext } from '../types/admin'
import { adminErrorMessage } from '../utils/adminPresentation'

interface AdminLayoutProps {
  admin: AdminAccount
}

function AdminLayout({ admin }: AdminLayoutProps) {
  const navigate = useNavigate()
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  const goToLogin = useCallback(
    (notice: string) => {
      navigate('/admin/login', { replace: true, state: { notice } })
    },
    [navigate],
  )

  const handleSessionExpired = useCallback(() => {
    const from = `${window.location.pathname}${window.location.search}`
    navigate('/admin/login', {
      replace: true,
      state: {
        from,
        notice: 'Your Admin session has expired. Please log in again.',
      },
    })
  }, [navigate])

  async function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    setLogoutError('')
    try {
      await adminService.logout()
      goToLogin('You have been logged out.')
    } catch (error) {
      const apiError = getApiError(error)
      if (apiError.status === 401) {
        goToLogin('Your Admin session has expired. Please log in again.')
        return
      }
      setLogoutError(adminErrorMessage(apiError.message))
    } finally {
      setLoggingOut(false)
    }
  }

  const outletContext = useMemo<AdminOutletContext>(
    () => ({ admin, onSessionExpired: handleSessionExpired }),
    [admin, handleSessionExpired],
  )

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link
            to="/admin/dashboard"
            className="flex items-center gap-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <span
              aria-hidden="true"
              className="grid h-10 w-10 place-items-center rounded-xl bg-slate-900 text-sm font-bold text-white"
            >
              A
            </span>
            <span>
              <span className="block text-sm font-semibold text-slate-900">Admin console</span>
              <span className="block text-xs text-slate-500">Delivery Partner Platform</span>
            </span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-1 text-right">
              <p className="max-w-[14rem] truncate text-sm font-semibold text-slate-800">
                {admin.full_name}
              </p>
              <p className="max-w-[14rem] truncate text-xs text-slate-500">{admin.email}</p>
            </div>
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
        </div>

        <nav aria-label="Admin console sections" className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex gap-1 overflow-x-auto pb-3">
            <NavLink
              to="/admin/dashboard"
              className={({ isActive }) =>
                `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              Dashboard
            </NavLink>
            <NavLink
              to="/admin/applications"
              className={({ isActive }) =>
                `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              Partner applications
            </NavLink>
            <NavLink
              to="/admin/services"
              className={({ isActive }) =>
                `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              Partner services
            </NavLink>
            <NavLink
              to="/admin/reports"
              className={({ isActive }) =>
                `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              Problem reports
            </NavLink>
          </div>
        </nav>
      </header>

      {logoutError && (
        <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="mx-auto max-w-6xl sm:px-2">{logoutError}</div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet context={outletContext} />
      </main>

      <footer className="mx-auto w-full max-w-6xl px-4 pb-8 text-xs leading-5 text-slate-500 sm:px-6">
        Admin access is limited to authorized staff. Private KYC files are served only through
        authenticated Admin API requests and are never stored in browser storage.
      </footer>
    </div>
  )
}

export default AdminLayout
