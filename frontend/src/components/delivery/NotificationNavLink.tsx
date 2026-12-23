import { NavLink } from 'react-router-dom'
import { usePolling } from '../../hooks/usePolling'
import { notificationService } from '../../services/deliveryService'

function NotificationNavLink({ to }: { to: string }) {
  const { data } = usePolling(() => notificationService.list(true), 20000)
  const unread = data?.unread_count ?? 0
  return (
    <NavLink to={to} end
      className={({ isActive }) =>
        `shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
          isActive ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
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
