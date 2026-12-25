import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { authApi, getApiError } from '../api'
import type { AuthUser } from '../api'
import { ScooterLogo } from '../components/customer/CustomerArt'
import { CustomerIcon } from '../components/customer/CustomerIcons'
import type { CustomerIconName } from '../components/customer/CustomerIcons'
import {
  SHARED_POLL_KEYS,
  SharedPollingProvider,
  useSharedPolling,
} from '../context/SharedPolling'
import { notificationService } from '../services/deliveryService'
import type { DeliveryOutletContext } from '../types/delivery'
import { deliveryErrorMessage } from '../utils/deliveryPresentation'

interface CustomerLayoutProps {
  user: AuthUser
  onLoggedOut: (message?: string, isError?: boolean) => void
}

interface NavItem {
  to: string
  label: string
  icon: CustomerIconName
  match: (pathname: string) => boolean
}

const NAV_ITEMS: NavItem[] = [
  { to: '/customer/dashboard', label: 'Dashboard', icon: 'home', match: (pathname) => pathname === '/customer/dashboard' },
  { to: '/customer/requests/new', label: 'New Request', icon: 'book', match: (pathname) => pathname.startsWith('/customer/requests/new') },
  {
    to: '/customer/requests',
    label: 'My Orders',
    icon: 'orders',
    match: (pathname) => pathname === '/customer/requests' || /^\/customer\/requests\/\d+/.test(pathname),
  },
  {
    to: '/customer/notifications',
    label: 'Notifications',
    icon: 'bell',
    match: (pathname) => pathname.startsWith('/customer/notifications'),
  },
]

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('')
}

function CustomerLayoutContent({ user, onLoggedOut }: CustomerLayoutProps) {
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  const { data: notificationData } = useSharedPolling(
    SHARED_POLL_KEYS.notifications,
    () => notificationService.list(),
    20000,
  )
  const unread = notificationData?.unread_count ?? 0

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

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
  const initials = initialsOf(user.full_name)

  return (
    <div className="flex min-h-screen bg-[#F6F7FA] text-slate-900">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        aria-label="Customer navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[224px] shrink-0 flex-col overflow-hidden text-white shadow-[8px_0_30px_rgba(236,89,0,0.14)] transition-transform duration-200 lg:translate-x-0 2xl:w-[272px] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ background: 'linear-gradient(180deg, #F76B0C 0%, #F05800 58%, #E95200 100%)' }}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-4 2xl:gap-3 2xl:px-6 2xl:pb-4 2xl:pt-7">
          <Link
            to="/customer/dashboard"
            className="flex min-w-0 items-center gap-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-white/70 2xl:gap-3"
          >
            <ScooterLogo className="h-9 w-9 shrink-0 2xl:h-11 2xl:w-11" />
            <span className="font-display text-[14px] font-extrabold leading-[1.15] tracking-tight 2xl:text-[17px]">
              Delivery Partner
              <br />
              Platform
            </span>
          </Link>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/15 text-white hover:bg-white/25 focus:outline-none focus:ring-2 focus:ring-white/70 lg:hidden 2xl:h-9 2xl:w-9 2xl:rounded-xl"
          >
            <CustomerIcon name="close" className="h-3.5 w-3.5 2xl:h-5 2xl:w-5" />
          </button>
        </div>

        <nav
          aria-label="Customer sections"
          className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-1.5 pt-1.5 2xl:space-y-1.5 2xl:px-4 2xl:pb-4 2xl:pt-3"
        >
          {NAV_ITEMS.map((item) => {
            const active = item.match(location.pathname)
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold transition focus:outline-none focus:ring-2 focus:ring-white/70 2xl:gap-3 2xl:rounded-xl 2xl:px-3.5 2xl:py-3 2xl:text-[14px] ${
                  active
                    ? 'bg-white text-[#E85D04] shadow-[0_8px_20px_rgba(122,40,0,0.18)]'
                    : 'text-white/95 hover:bg-white/12'
                }`}
              >
                <CustomerIcon name={item.icon} className="h-4 w-4 shrink-0 2xl:h-[20px] 2xl:w-[20px]" />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="px-2.5 pb-3 2xl:px-4 2xl:pb-5">
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] font-semibold text-white/95 transition hover:bg-white/12 focus:outline-none focus:ring-2 focus:ring-white/70 disabled:opacity-60 2xl:gap-3 2xl:rounded-xl 2xl:px-3.5 2xl:py-2.5 2xl:text-[14px]"
          >
            <CustomerIcon name="logout" className="h-4 w-4 shrink-0 2xl:h-5 2xl:w-5" />
            {loggingOut ? 'Logging out…' : 'Logout'}
          </button>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-[224px] 2xl:pl-[272px]">
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
          <div className="flex h-[60px] items-center justify-between gap-3 px-4 sm:px-6 2xl:h-[74px] 2xl:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(true)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 lg:hidden"
              >
                <CustomerIcon name="menu" className="h-5 w-5" />
              </button>

              <span className="truncate text-xs font-extrabold text-slate-900 sm:text-sm 2xl:text-base">
                Customer Dashboard
              </span>
            </div>

            <div className="flex items-center gap-1 sm:gap-2 2xl:gap-2.5">
              <Link
                to="/customer/notifications"
                aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
                className="relative grid h-9 w-9 place-items-center rounded-full text-slate-700 transition hover:bg-[#FFF4E8] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:w-10"
              >
                <CustomerIcon name="bell" className="h-[18px] w-[18px] 2xl:h-[22px] 2xl:w-[22px]" />
                {unread > 0 && (
                  <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#F25C05] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-white 2xl:right-0.5 2xl:top-0.5 2xl:h-[18px] 2xl:min-w-[18px] 2xl:text-[10px]">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </Link>
              <span aria-hidden="true" className="mx-0.5 hidden h-7 w-px bg-slate-200 sm:block 2xl:mx-1 2xl:h-8" />
              <Link
                to="/"
                title="Account settings and role switch"
                className="flex items-center gap-2 rounded-xl px-1 py-1 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:gap-2.5 2xl:px-1.5"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[11px] font-extrabold text-[#C2410C] ring-2 ring-orange-100 2xl:h-10 2xl:w-10 2xl:text-sm">
                  {initials}
                </span>
                <span className="hidden min-w-0 text-left sm:block">
                  <span className="block max-w-[130px] truncate text-xs font-bold text-slate-900 2xl:text-sm">
                    {user.full_name}
                  </span>
                  <span className="block text-[10px] text-slate-500 2xl:text-xs">Customer</span>
                </span>
                <CustomerIcon name="chevron-down" className="hidden h-3.5 w-3.5 shrink-0 text-slate-500 sm:block 2xl:h-4 2xl:w-4" />
              </Link>
            </div>
          </div>
        </header>

        {logoutError && (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="mx-auto max-w-[1400px] px-2">{logoutError}</div>
          </div>
        )}
        {wrongRole && (
          <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="mx-auto max-w-[1400px] px-2">
              Your active role is {user.active_role ?? 'not set'}.{' '}
              <Link to="/" className="font-bold underline">
                Switch to Customer
              </Link>{' '}
              on your account page to create and manage requests.
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-4 sm:px-6 sm:py-5 2xl:px-8 2xl:py-7">
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  )
}

function CustomerLayout(props: CustomerLayoutProps) {
  return (
    <SharedPollingProvider>
      <CustomerLayoutContent {...props} />
    </SharedPollingProvider>
  )
}

export default CustomerLayout
