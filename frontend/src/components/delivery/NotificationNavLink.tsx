import { NavLink } from 'react-router-dom'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { notificationService } from '../../services/deliveryService'

function NotificationNavLink({ to }: { to: string }) {
  const { data } = useSharedPolling(
    SHARED_POLL_KEYS.notifications,
    () => notificationService.list(),
    20000,
  )
  const unread = data?.unread_count ?? 0
  return (
    <NavLink to={to} end
      className={({ isActive }) =>
        `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
          isActive ? 'bg-[#FFF1E4] text-[#C2410C]' : 'text-slate-600 hover:bg-[#FFF8F1] hover:text-slate-900'}`}>
      Notifications
      {unread > 0 && (
        <span className="ml-1.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white" aria-label={`${unread} unread`}>
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </NavLink>
  )
}

export default NotificationNavLink
