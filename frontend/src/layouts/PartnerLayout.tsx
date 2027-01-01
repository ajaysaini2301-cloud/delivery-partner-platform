import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { authApi, getApiError } from '../api'
import type { AuthUser } from '../api'
import { RiderIllustration, ScooterLogo } from '../components/customer/CustomerArt'
import { CustomerIcon } from '../components/customer/CustomerIcons'
import type { CustomerIconName } from '../components/customer/CustomerIcons'
import { SHARED_POLL_KEYS, SharedPollingProvider, useSharedPolling } from '../context/SharedPolling'
import { availabilityService, notificationService, partnerJobService } from '../services/deliveryService'
import type { PartnerOutletContext } from '../types/partner'
import {
  deliveryErrorMessage,
  geolocationMessage,
  requestCurrentPosition,
} from '../utils/deliveryPresentation'
import { parseLatitude, parseLongitude } from '../utils/deliveryValidation'
import {
  isActivePartnerWorkspace,
  partnerOnboardingPath,
} from '../utils/partnerAccess'
import { partnerErrorMessage } from '../utils/partnerPresentation'

interface PartnerLayoutProps {
  user: AuthUser
  onUserChange: (user: AuthUser) => void
  onLoggedOut: (message?: string, isError?: boolean) => void
}

type NavBadge = 'offers' | 'notifications'

interface NavItem {
  to: string
  label: string
  icon: CustomerIconName
  match: (pathname: string) => boolean
  badge?: NavBadge
}

const ACTIVE_NAV_ITEMS: NavItem[] = [
  {
    to: '/partner/dashboard',
    label: 'Dashboard',
    icon: 'home',
    match: (pathname) => pathname === '/partner/dashboard',
  },
  {
    to: '/partner/offers',
    label: 'Available Jobs',
    icon: 'orders',
    match: (pathname) => pathname === '/partner/offers' || pathname.startsWith('/partner/offers/'),
    badge: 'offers',
  },
  {
    to: '/partner/deliveries',
    label: 'My Deliveries',
    icon: 'truck',
    match: (pathname) =>
      pathname === '/partner/deliveries' || /^\/partner\/deliveries\/\d+/.test(pathname),
  },
  {
    to: '/partner/messages',
    label: 'Messages',
    icon: 'chat',
    match: (pathname) =>
      pathname === '/partner/messages' || pathname.startsWith('/partner/messages/'),
  },
  {
    to: '/partner/service',
    label: 'My Service',
    icon: 'wrench',
    match: (pathname) => pathname.startsWith('/partner/service'),
  },
  {
    to: '/partner/profile',
    label: 'Profile & KYC',
    icon: 'user',
    match: (pathname) => pathname.startsWith('/partner/profile') || pathname.startsWith('/partner/kyc'),
  },
  {
    to: '/partner/notifications',
    label: 'Notifications',
    icon: 'bell',
    match: (pathname) => pathname.startsWith('/partner/notifications'),
    badge: 'notifications',
  },
  {
    to: '/partner/settings',
    label: 'Settings',
    icon: 'settings',
    match: (pathname) => pathname.startsWith('/partner/settings'),
  },
]

const ONBOARDING_NAV_ITEMS: NavItem[] = [
  {
    to: '/partner/profile',
    label: 'Profile & KYC',
    icon: 'user',
    match: (pathname) => pathname.startsWith('/partner/profile') || pathname.startsWith('/partner/kyc'),
  },
  {
    to: '/partner/service',
    label: 'My Service',
    icon: 'wrench',
    match: (pathname) => pathname.startsWith('/partner/service'),
  },
  {
    to: '/partner/notifications',
    label: 'Notifications',
    icon: 'bell',
    match: (pathname) => pathname.startsWith('/partner/notifications'),
    badge: 'notifications',
  },
  {
    to: '/',
    label: 'Settings',
    icon: 'settings',
    match: () => false,
  },
]

const LOCATION_REFRESH_MS = 120_000

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'DP'
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('')
}

function pageTitleFor(pathname: string, activeWorkspace: boolean): string {
  if (pathname.startsWith('/partner/dashboard')) return 'Partner Dashboard'
  if (pathname.startsWith('/partner/offers')) return 'Available Jobs'
  if (pathname.startsWith('/partner/deliveries')) return 'My Deliveries'
  if (pathname === '/partner/messages' || pathname.startsWith('/partner/messages/')) return 'Messages'
  if (pathname.startsWith('/partner/service')) return 'My Service'
  if (pathname.startsWith('/partner/profile') || pathname.startsWith('/partner/kyc')) return 'Profile & KYC'
  if (pathname.startsWith('/partner/notifications')) return 'Notifications'
  if (pathname.startsWith('/partner/settings')) return 'Settings'
  return activeWorkspace ? 'Partner Workspace' : 'Partner Onboarding'
}

function workspaceStatusLabel(user: AuthUser): string {
  if (user.active_role === 'partner' && user.partner_approval_status === 'approved') {
    return 'Delivery Partner'
  }
  if (user.partner_approval_status === 'approved') {
    return 'Approved - switch to Partner role'
  }
  if (user.partner_approval_status === 'rejected') {
    return 'Application rejected'
  }
  if (user.partner_approval_status === 'pending') {
    return 'Approval pending'
  }
  return user.active_role === 'partner' ? 'Approval required' : 'Profile not started'
}

function PendingOffersBadge({ active }: { active: boolean }) {
  const { data } = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    10000,
  )
  const count = data?.total ?? 0
  if (count === 0) return null
  return (
    <span
      className={`ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
        active ? 'bg-[#FFF1E4] text-[#C2410C]' : 'bg-white/25 text-white'
      }`}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

function AvailabilityToggle() {
  const { data, reload } = useSharedPolling(
    SHARED_POLL_KEYS.partnerAvailability,
    availabilityService.get,
    15000,
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [needsManual, setNeedsManual] = useState(false)
  const [manual, setManual] = useState({ latitude: '', longitude: '' })
  const [scheduleClock, setScheduleClock] = useState(0)
  const autoAttemptRef = useRef('')
  const online = data?.stored_status === 'online'

  useEffect(() => {
    const timer = window.setInterval(() => setScheduleClock((value) => value + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!online) return undefined
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      requestCurrentPosition()
        .then((position) => availabilityService.updateLocation(position.latitude, position.longitude))
        .then(() => reload())
        .catch(() => undefined)
    }, LOCATION_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [online, reload])

  useEffect(() => {
    const schedule = data?.schedule
    if (!schedule?.enabled || schedule.working_days.length === 0) return
    const now = new Date()
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
    const day = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[part('weekday')]
    const currentTime = `${part('hour')}:${part('minute')}`
    const onShift = schedule.working_days.includes(day) && currentTime >= schedule.start_time && currentTime < schedule.end_time
    const attemptKey = `${now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}:${onShift ? 'start' : 'end'}`

    if (onShift && !online && autoAttemptRef.current !== attemptKey) {
      autoAttemptRef.current = attemptKey
      requestCurrentPosition()
        .then((position) => availabilityService.goOnline(position.latitude, position.longitude))
        .then(() => reload())
        .catch(() => undefined)
    } else if (onShift && online) {
      autoAttemptRef.current = attemptKey
    } else if (!onShift && online && data.status !== 'busy' && autoAttemptRef.current !== attemptKey) {
      autoAttemptRef.current = attemptKey
      availabilityService.goOffline().then(() => reload()).catch(() => undefined)
    }
  }, [data, online, reload, scheduleClock])

  async function goOnline(latitude: number, longitude: number) {
    setBusy(true)
    setActionError('')
    try {
      await availabilityService.goOnline(latitude, longitude)
      setNeedsManual(false)
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setBusy(false)
    }
  }

  async function toggle() {
    if (busy || !data) return
    setActionError('')
    if (online) {
      setBusy(true)
      try {
        await availabilityService.goOffline()
        reload()
      } catch (failure) {
        setActionError(deliveryErrorMessage(getApiError(failure).message))
      } finally {
        setBusy(false)
      }
      return
    }
    try {
      const position = await requestCurrentPosition()
      await goOnline(position.latitude, position.longitude)
    } catch (failure) {
      setNeedsManual(true)
      setActionError(geolocationMessage(failure instanceof Error ? failure.message : ''))
    }
  }

  const manualLatitude = parseLatitude(manual.latitude)
  const manualLongitude = parseLongitude(manual.longitude)
  const manualLatitudeValue = manualLatitude.value
  const manualLongitudeValue = manualLongitude.value
  const manualValid = manualLatitudeValue !== null && manualLongitudeValue !== null

  if (!data) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-[#EFE5DA] bg-[#FAF7F3] px-2.5 py-1.5 text-[11px] font-bold text-stone-400">
        <span className="h-2 w-2 rounded-full bg-stone-300" />
        Checking…
      </span>
    )
  }

  const label = data.status === 'busy' ? 'Working' : online ? 'Online' : 'Offline'
  const pillTone =
    data.status === 'busy'
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : online
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
        : 'border-[#E7DDD3] bg-[#FAF7F3] text-stone-600'
  const dotTone =
    data.status === 'busy' ? 'bg-amber-500' : online ? 'bg-emerald-500' : 'bg-stone-400'

  return (
    <div className="relative">
      <button
        type="button"
        role="switch"
        aria-checked={online}
        aria-label="Toggle online availability"
        disabled={busy}
        onClick={() => void toggle()}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-60 sm:gap-2 2xl:text-xs ${pillTone}`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotTone}`} />
        <span className="hidden sm:inline">{busy ? 'Working…' : label}</span>
        <span
          aria-hidden="true"
          className={`relative h-5 w-9 shrink-0 rounded-full transition ${online ? 'bg-emerald-500' : 'bg-slate-300'}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
              online ? 'translate-x-[18px]' : 'translate-x-0.5'
            }`}
          />
        </span>
      </button>

      {(actionError || needsManual) && (
        <div className="absolute right-0 top-11 z-50 w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[#F1E8DF] bg-white p-4 text-left shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-extrabold text-slate-900">Availability</p>
            <button
              type="button"
              aria-label="Dismiss availability message"
              onClick={() => {
                setActionError('')
                setNeedsManual(false)
              }}
              className="grid h-6 w-6 place-items-center rounded-lg text-stone-400 hover:bg-[#FFF4E8] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
            >
              <CustomerIcon name="close" className="h-3.5 w-3.5" />
            </button>
          </div>
          {actionError && (
            <p role="alert" className="mt-2 text-[11px] leading-5 text-rose-700">
              {actionError}
            </p>
          )}
          {needsManual && !online && (
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (manualLatitudeValue === null || manualLongitudeValue === null) return
                void goOnline(manualLatitudeValue, manualLongitudeValue)
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10.5px] font-semibold text-slate-600">
                  Latitude
                  <input
                    value={manual.latitude}
                    onChange={(event) => setManual({ ...manual, latitude: event.target.value })}
                    inputMode="decimal"
                    aria-invalid={manual.latitude.trim() !== '' && manualLatitudeValue === null}
                    className={`mt-1 block w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                      manual.latitude.trim() !== '' && manualLatitudeValue === null
                        ? 'border-rose-400'
                        : 'border-[#E7DDD3]'
                    }`}
                  />
                </label>
                <label className="text-[10.5px] font-semibold text-slate-600">
                  Longitude
                  <input
                    value={manual.longitude}
                    onChange={(event) => setManual({ ...manual, longitude: event.target.value })}
                    inputMode="decimal"
                    aria-invalid={manual.longitude.trim() !== '' && manualLongitudeValue === null}
                    className={`mt-1 block w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                      manual.longitude.trim() !== '' && manualLongitudeValue === null
                        ? 'border-rose-400'
                        : 'border-[#E7DDD3]'
                    }`}
                  />
                </label>
              </div>
              {(manualLatitude.error || manualLongitude.error) && (
                <p className="text-[10.5px] leading-4 text-rose-700">
                  {manualLatitude.error ?? manualLongitude.error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy || !manualValid}
                className="inline-flex h-9 w-full items-center justify-center rounded-xl bg-[#F25C05] px-3 text-xs font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:opacity-60"
              >
                {busy ? 'Going online…' : 'Go online with these coordinates'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}

function PartnerLayoutContent({ user, onUserChange, onLoggedOut }: PartnerLayoutProps) {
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
      setLogoutError(partnerErrorMessage(apiError.message))
    } finally {
      setLoggingOut(false)
    }
  }

  const activeWorkspace = isActivePartnerWorkspace(user)
  const homePath = activeWorkspace ? '/partner/dashboard' : partnerOnboardingPath(user)
  const navItems = activeWorkspace ? ACTIVE_NAV_ITEMS : ONBOARDING_NAV_ITEMS
  const outletContext: PartnerOutletContext = { user, onUserChange, onLoggedOut }
  const initials = initialsOf(user.full_name)
  const title = pageTitleFor(location.pathname, activeWorkspace)

  return (
    <div className="flex min-h-screen bg-[#FAF7F3] text-slate-900">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        aria-label="Partner navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[228px] shrink-0 flex-col overflow-hidden text-white shadow-[8px_0_30px_rgba(236,89,0,0.14)] transition-transform duration-200 lg:translate-x-0 2xl:w-[272px] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ background: 'linear-gradient(180deg, #F76B0C 0%, #F05800 58%, #E95200 100%)' }}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-4 2xl:gap-3 2xl:px-6 2xl:pb-4 2xl:pt-7">
          <Link
            to={homePath}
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
          aria-label="Partner sections"
          className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-1.5 pt-1.5 2xl:space-y-1.5 2xl:px-4 2xl:pb-4 2xl:pt-3"
        >
          {navItems.map((item) => {
            const active = item.match(location.pathname)
            return (
              <Link
                key={`${item.to}-${item.label}`}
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
                {item.badge === 'offers' && activeWorkspace && <PendingOffersBadge active={active} />}
                {item.badge === 'notifications' && unread > 0 && (
                  <span
                    className={`ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-[#FFF1E4] text-[#C2410C]' : 'bg-white/25 text-white'
                    }`}
                  >
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="px-2.5 pb-3 2xl:px-4 2xl:pb-5">
          <RiderIllustration className="mx-auto mb-3 hidden h-auto w-[170px] xl:block 2xl:mb-4 2xl:w-[200px]" />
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

      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-[228px] 2xl:pl-[272px]">
        <header className="sticky top-0 z-30 border-b border-[#F1E8DF] bg-white/95 backdrop-blur">
          <div className="flex h-[60px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 2xl:h-[74px] 2xl:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(true)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#EFE5DA] bg-white text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 lg:hidden"
              >
                <CustomerIcon name="menu" className="h-5 w-5" />
              </button>
              <span className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base 2xl:text-lg">
                {title}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2 2xl:gap-2.5">
              {activeWorkspace && <AvailabilityToggle />}
              <Link
                to="/partner/notifications"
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
              <span aria-hidden="true" className="mx-0.5 hidden h-7 w-px bg-[#EFE5DA] sm:block 2xl:mx-1 2xl:h-8" />
              <Link
                to="/partner/profile"
                title="Open partner profile"
                className="flex items-center gap-2 rounded-xl px-1 py-1 transition hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:gap-2.5 2xl:px-1.5"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[11px] font-extrabold text-[#C2410C] ring-2 ring-orange-100 2xl:h-10 2xl:w-10 2xl:text-sm">
                  {initials}
                </span>
                <span className="hidden min-w-0 text-left md:block">
                  <span className="block max-w-[130px] truncate text-xs font-bold text-slate-900 2xl:text-sm">
                    {user.full_name}
                  </span>
                  <span className="block max-w-[150px] truncate text-[10px] text-slate-500 2xl:text-xs">
                    {workspaceStatusLabel(user)}
                  </span>
                </span>
                <CustomerIcon name="chevron-down" className="hidden h-3.5 w-3.5 shrink-0 text-slate-500 md:block 2xl:h-4 2xl:w-4" />
              </Link>
            </div>
          </div>
        </header>

        {logoutError && (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="mx-auto max-w-[1400px] px-2">{logoutError}</div>
          </div>
        )}
        {!activeWorkspace && (
          <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="mx-auto max-w-[1400px] px-2">
              {workspaceStatusLabel(user)} — complete onboarding to unlock the partner dashboard.
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 2xl:px-8 2xl:py-7">
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  )
}

function PartnerLayout(props: PartnerLayoutProps) {
  return (
    <SharedPollingProvider>
      <PartnerLayoutContent {...props} />
    </SharedPollingProvider>
  )
}

export default PartnerLayout
