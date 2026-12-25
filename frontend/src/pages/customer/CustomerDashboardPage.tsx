import type { ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import type { CustomerIconName } from '../../components/customer/CustomerIcons'
import { ErrorCard } from '../../components/partner/Feedback'
import DeliveryMap from '../../components/maps/DeliveryMap'
import { usePolling } from '../../hooks/usePolling'
import { customerService, deliveryService } from '../../services/deliveryService'
import type {
  DeliveryDetail,
  DeliveryOutletContext,
  DeliveryStatus,
  DeliverySummary,
} from '../../types/delivery'
import {
  deliveryErrorMessage,
  formatMoney,
  googleMapsDirectionsUrl,
  requestLocationLine,
  requestTitle,
} from '../../utils/deliveryPresentation'

interface DashboardData {
  total: number
  active: number
  completed: number
  cancelled: number
  recent: DeliverySummary[]
  activeSummary: DeliverySummary | null
  activeDetail: DeliveryDetail | null
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function firstNameOf(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0]
  return first || 'there'
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'DP'
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('')
}

function greetingForNow(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good Morning'
  if (hour < 17) return 'Good Afternoon'
  return 'Good Evening'
}

function todayLabel(): string {
  const now = new Date()
  return `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`
}

function formatOrderTime(value: string | null | undefined): string {
  if (!value) return 'Pending'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Pending'
  const hours24 = date.getHours()
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${hours12}:${minutes} ${suffix}`
}

function statusMeta(status: DeliveryStatus): { label: string; className: string } {
  switch (status) {
    case 'completed':
      return { label: 'Delivered', className: 'bg-emerald-50 text-emerald-700' }
    case 'cancelled':
      return { label: 'Cancelled', className: 'bg-rose-50 text-rose-600' }
    case 'failed':
      return { label: 'Failed', className: 'bg-rose-50 text-rose-600' }
    case 'expired':
      return { label: 'Expired', className: 'bg-slate-100 text-slate-500' }
    case 'open':
      return { label: 'Finding Partner', className: 'bg-amber-50 text-amber-700' }
    case 'reserved':
      return { label: 'Reserved', className: 'bg-amber-50 text-amber-700' }
    case 'confirmed':
      return { label: 'Confirmed', className: 'bg-orange-50 text-[#C2410C]' }
    case 'picked_up':
      return { label: 'On the Way', className: 'bg-violet-50 text-violet-700' }
    case 'in_progress':
      return { label: 'Work in Progress', className: 'bg-violet-50 text-violet-700' }
    case 'completion_submitted':
      return { label: 'Confirm Completion', className: 'bg-teal-50 text-teal-700' }
  }
}

function serviceSteps(item: { status: DeliveryStatus; created_at: string }): TimelineStep[] {
  const placed: TimelineStep = { label: 'Request Sent', sub: formatOrderTime(item.created_at), state: 'done' }
  const order: [DeliveryStatus, string, string][] = [
    ['open', 'Compare Partners', 'Review interested partners'],
    ['reserved', 'Agree on Terms', 'Price, dates and scope'],
    ['confirmed', 'Work Scheduled', 'Partner will start soon'],
    ['in_progress', 'Work in Progress', 'Partner is working'],
    ['completion_submitted', 'Confirm Completion', 'Check the work'],
  ]
  const index = order.findIndex(([status]) => status === item.status)
  if (index < 0) return [placed, { label: statusMeta(item.status).label, sub: 'Closed', state: 'done' }]
  return [
    placed,
    ...order.slice(Math.max(0, index - 1), index + 2).map(([status, label, sub]): TimelineStep => ({
      label,
      sub,
      state: status === item.status ? 'current' : order.findIndex(([s]) => s === status) < index ? 'done' : 'pending',
    })),
  ]
}

interface Point {
  latitude: number
  longitude: number
}

function validPoint(latitude: number | null | undefined, longitude: number | null | undefined): Point | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

async function loadDashboard(): Promise<DashboardData> {
  const [all, active, completed, cancelled, recent] = await Promise.all([
    customerService.listRequests('', 0, 1),
    customerService.listRequests('active', 0, 5),
    customerService.listRequests('completed', 0, 1),
    customerService.listRequests('cancelled', 0, 1),
    customerService.listRequests('', 0, 3),
  ])
  const activeSummary = active.items[0] ?? null
  let activeDetail: DeliveryDetail | null = null
  if (activeSummary) {
    try {
      activeDetail = await deliveryService.get(activeSummary.id)
    } catch {
      activeDetail = null
    }
  }
  return {
    total: all.total,
    active: active.total,
    completed: completed.total,
    cancelled: cancelled.total,
    recent: recent.items,
    activeSummary,
    activeDetail,
  }
}

interface StatCardProps {
  icon: CustomerIconName
  label: string
  value: ReactNode
  note?: ReactNode
}

function StatCard({ icon, label, value, note }: StatCardProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] 2xl:p-4">
      <div className="flex items-start gap-1.5 2xl:gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05] 2xl:h-11 2xl:w-11">
          <CustomerIcon name={icon} className="h-4 w-4 2xl:h-5 2xl:w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold leading-4 text-slate-800 2xl:text-[13px]">{label}</p>
          <p className="font-display mt-1 text-[21px] font-extrabold leading-none tracking-tight text-slate-900 2xl:text-[26px]">
            {value}
          </p>
          {note && <div className="mt-1.5 2xl:mt-2">{note}</div>}
        </div>
      </div>
    </div>
  )
}

interface TimelineStep {
  label: string
  sub: string
  state: 'done' | 'current' | 'pending'
  pendingIcon?: CustomerIconName
}

function buildSteps(detail: DeliveryDetail): TimelineStep[] {
  if (detail.engagement_mode === 'quote') return serviceSteps(detail)
  const confirmedAt = formatOrderTime(detail.confirmed_at ?? detail.created_at)
  switch (detail.status) {
    case 'open':
      return [
        { label: 'Order Placed', sub: formatOrderTime(detail.created_at), state: 'done' },
        { label: 'Finding a Partner', sub: 'Notifying nearby partners', state: 'current' },
        { label: 'Partner Accepts', sub: 'Pending', state: 'pending', pendingIcon: 'user' },
        { label: 'Pickup & Delivery', sub: 'Pending', state: 'pending', pendingIcon: 'truck' },
      ]
    case 'reserved':
      return [
        { label: 'Order Placed', sub: formatOrderTime(detail.created_at), state: 'done' },
        { label: 'Partner Accepted', sub: detail.counterpart?.name ?? 'Partner assigned', state: 'done' },
        {
          label: 'Agree on Price',
          sub: `${formatMoney(detail.current_price)} · ${detail.pricing_mode === 'fixed' ? 'Fixed price' : 'Negotiable'}`,
          state: 'current',
        },
        { label: 'Pickup & Delivery', sub: 'Pending confirmation', state: 'pending', pendingIcon: 'truck' },
      ]
    case 'confirmed':
      return [
        { label: 'Order Confirmed', sub: confirmedAt, state: 'done' },
        { label: 'Picked Up', sub: 'Waiting for pickup', state: 'current' },
        { label: 'On the Way', sub: 'Pending', state: 'pending', pendingIcon: 'truck' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    case 'picked_up':
      return [
        { label: 'Order Confirmed', sub: confirmedAt, state: 'done' },
        { label: 'Picked Up', sub: formatOrderTime(detail.picked_up_at), state: 'done' },
        { label: 'On the Way', sub: 'Out for delivery', state: 'current' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    default:
      return [
        { label: 'Order Placed', sub: formatOrderTime(detail.created_at), state: 'done' },
        { label: statusMeta(detail.status).label, sub: formatOrderTime(detail.updated_at), state: 'done' },
      ]
  }
}

function fallbackSteps(summary: DeliverySummary): TimelineStep[] {
  if (summary.engagement_mode === 'quote') return serviceSteps(summary)
  switch (summary.status) {
    case 'open':
      return [
        { label: 'Order Placed', sub: formatOrderTime(summary.created_at), state: 'done' },
        { label: 'Finding a Partner', sub: 'Notifying nearby partners', state: 'current' },
        { label: 'Partner Accepts', sub: 'Pending', state: 'pending', pendingIcon: 'user' },
        { label: 'Pickup & Delivery', sub: 'Pending', state: 'pending', pendingIcon: 'truck' },
      ]
    case 'reserved':
      return [
        { label: 'Order Placed', sub: formatOrderTime(summary.created_at), state: 'done' },
        { label: 'Partner Accepted', sub: 'Price agreement in progress', state: 'done' },
        { label: 'Agree on Price', sub: formatMoney(summary.current_price), state: 'current' },
        { label: 'Pickup & Delivery', sub: 'Pending confirmation', state: 'pending', pendingIcon: 'truck' },
      ]
    case 'confirmed':
      return [
        { label: 'Order Confirmed', sub: formatOrderTime(summary.created_at), state: 'done' },
        { label: 'Picked Up', sub: 'Waiting for pickup', state: 'current' },
        { label: 'On the Way', sub: 'Pending', state: 'pending', pendingIcon: 'truck' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    case 'picked_up':
      return [
        { label: 'Order Confirmed', sub: formatOrderTime(summary.created_at), state: 'done' },
        { label: 'Picked Up', sub: 'Completed', state: 'done' },
        { label: 'On the Way', sub: 'Out for delivery', state: 'current' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    default:
      return [
        { label: 'Order Placed', sub: formatOrderTime(summary.created_at), state: 'done' },
        { label: statusMeta(summary.status).label, sub: 'In progress', state: 'current' },
      ]
  }
}

function OrderTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol aria-label="Order progress">
      {steps.map((step, index) => {
        const last = index === steps.length - 1
        const icon: CustomerIconName | null =
          step.state === 'done' ? 'check' : step.state === 'pending' ? step.pendingIcon ?? null : null
        return (
          <li key={step.label} className="relative flex gap-2.5 pb-4 last:pb-0 2xl:gap-3 2xl:pb-5">
            {!last && (
              <span
                aria-hidden="true"
                className={`absolute left-[11px] top-6 h-[calc(100%-10px)] w-[2px] rounded-full 2xl:left-[13px] 2xl:top-7 2xl:h-[calc(100%-12px)] ${
                  step.state === 'done' ? 'bg-[#F25C05]/45' : 'bg-slate-200'
                }`}
              />
            )}
            <span
              className={`relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 2xl:h-[27px] 2xl:w-[27px] ${
                step.state === 'done'
                  ? 'border-[#F25C05] bg-[#F25C05] text-white'
                  : step.state === 'current'
                    ? 'border-[#F25C05] bg-white text-[#F25C05]'
                    : 'border-slate-200 bg-slate-100 text-slate-400'
              }`}
            >
              {step.state === 'current' ? (
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#F25C05] 2xl:h-2.5 2xl:w-2.5" />
              ) : icon ? (
                <CustomerIcon name={icon} className="h-3 w-3 2xl:h-3.5 2xl:w-3.5" />
              ) : null}
            </span>
            <div className="min-w-0 pt-0.5">
              <p
                className={`text-xs font-bold leading-4 2xl:text-[13px] 2xl:leading-5 ${
                  step.state === 'pending' ? 'text-slate-500' : 'text-slate-900'
                }`}
              >
                {step.label}
              </p>
              <p className="mt-0.5 text-[10px] leading-4 text-slate-500 2xl:text-[11px]">{step.sub}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function ActiveOrderCard({
  summary,
  detail,
  activeCount,
}: {
  summary: DeliverySummary | null
  detail: DeliveryDetail | null
  activeCount: number
}) {
  if (!summary) {
    return (
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] 2xl:p-6">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-extrabold tracking-tight text-slate-900 2xl:text-lg">Active Order</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[9.5px] font-bold text-slate-500 2xl:px-2.5 2xl:py-1 2xl:text-[11px]">
            No active order
          </span>
        </div>
        <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-6 text-center 2xl:mt-4 2xl:gap-3 2xl:px-5 2xl:py-9">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05] 2xl:h-12 2xl:w-12">
            <CustomerIcon name="truck" className="h-4 w-4 2xl:h-6 2xl:w-6" />
          </span>
          <div>
            <p className="text-xs font-bold text-slate-900 2xl:text-sm">Nothing on the road right now</p>
            <p className="mt-0.5 text-[10.5px] leading-4 text-slate-500 2xl:mt-1 2xl:text-xs 2xl:leading-5">
              Create a request and track your partner from here.
            </p>
          </div>
        </div>
      </section>
    )
  }

  const status = detail?.status ?? summary.status
  const steps = detail ? buildSteps(detail) : fallbackSteps(summary)
  const pickup = validPoint(detail?.pickup_latitude, detail?.pickup_longitude)
  const drop = validPoint(detail?.drop_latitude, detail?.drop_longitude)
  const partner = detail?.counterpart ?? null
  const pillLabel = status === 'open' ? 'Finding Partner' : status === 'reserved' ? 'Price Agreement' : 'In Progress'
  const isService = summary.engagement_mode === 'quote'
  const pickupAddress = isService ? summary.service_label : detail?.pickup_address ?? summary.pickup_address
  const dropAddress = isService ? summary.work_locality ?? '' : detail?.drop_address ?? summary.drop_address

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] 2xl:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-extrabold tracking-tight text-slate-900 2xl:text-lg">Active Order</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1E4] px-2 py-0.5 text-[9.5px] font-bold text-[#C2410C] 2xl:px-2.5 2xl:py-1 2xl:text-[11px]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#F25C05]" />
            {pillLabel}
          </span>
        </div>
        <Link
          to={`/customer/requests/${summary.id}`}
          className="text-[11px] font-bold text-slate-700 hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          Order #DP{summary.id}
        </Link>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,160px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,156px)_minmax(0,1fr)_minmax(0,136px)] 2xl:mt-5 2xl:grid-cols-[minmax(0,190px)_minmax(0,1fr)_170px] 2xl:gap-5">
        <OrderTimeline steps={steps} />

        <div className="min-w-0">
          {detail && pickup && drop ? (
            <div className="relative">
              <DeliveryMap pickup={pickup} drop={drop} className="h-48 w-full 2xl:h-56" />
              <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/95 px-3 py-1.5 text-[10.5px] font-bold text-slate-700 shadow 2xl:text-[11px]">
                Live route
              </span>
            </div>
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 text-center 2xl:h-56">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm 2xl:h-11 2xl:w-11">
                <CustomerIcon name="pin" className="h-4 w-4 2xl:h-5 2xl:w-5" />
              </span>
              <p className="text-xs font-bold text-slate-800 2xl:text-sm">
                {isService ? summary.title : detail ? 'Map coordinates unavailable' : 'Loading live route…'}
              </p>
              <p className="flex max-w-[260px] flex-wrap items-center justify-center gap-x-1 text-[10.5px] leading-4 text-slate-500 2xl:text-xs 2xl:leading-5">
                <span>{pickupAddress}</span>
                <CustomerIcon name="arrow-right" className="h-3 w-3 shrink-0 text-slate-400 2xl:h-3.5 2xl:w-3.5" />
                <span>{dropAddress}</span>
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 border-slate-100 md:col-span-2 md:flex-row md:items-center md:justify-between xl:col-span-1 xl:flex-col xl:items-stretch xl:justify-start xl:border-l xl:pl-4 2xl:pl-5">
          <div className="flex min-w-0 items-center gap-2.5 xl:flex-col xl:text-center 2xl:gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[13px] font-extrabold text-[#C2410C] ring-4 ring-white shadow-[0_4px_14px_rgba(242,92,5,0.15)] 2xl:h-14 2xl:w-14 2xl:text-lg">
              {partner ? (
                initialsOf(partner.name)
              ) : (
                <CustomerIcon name="user" className="h-5 w-5 2xl:h-6 2xl:w-6" />
              )}
            </span>
            <div className="min-w-0 xl:mt-0.5 2xl:mt-1">
              <p className="break-words text-[11.5px] font-extrabold leading-4 text-slate-900 2xl:text-sm 2xl:leading-5">
                {partner ? partner.name : 'Finding a partner'}
              </p>
              <p className="mt-0.5 text-[9.5px] leading-3.5 text-slate-500 2xl:text-xs 2xl:leading-4">
                {partner
                  ? isService
                    ? 'Connected partner'
                    : 'Assigned delivery partner'
                  : isService
                    ? 'Qualified partners are being invited'
                    : 'Nearby partners are being notified'}
              </p>
              {partner && (
                <p className="mt-1 inline-flex items-center justify-center gap-1 text-[9.5px] font-semibold text-slate-600 2xl:text-xs">
                  <CustomerIcon name="check" className="h-3 w-3 text-emerald-600 2xl:h-3.5 2xl:w-3.5" />
                  KYC verified partner
                </p>
              )}
            </div>
          </div>
          <div className="flex w-full gap-2 xl:mt-auto">
            <Link
              to={`/customer/requests/${summary.id}`}
              aria-label="Open delivery details and chat"
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#FFF4E8] px-2 text-[10px] font-bold text-[#C2410C] transition hover:bg-[#FFE8D2] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:rounded-xl 2xl:px-3 2xl:text-xs"
            >
              <CustomerIcon name="chat" className="h-3 w-3 2xl:h-4 2xl:w-4" />
              {partner ? 'Chat' : 'Details'}
            </Link>
            {pickup ? (
              <a
                href={googleMapsDirectionsUrl(pickup.latitude, pickup.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open pickup location in Google Maps"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#FFF4E8] text-[#C2410C] transition hover:bg-[#FFE8D2] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:w-10 2xl:rounded-xl"
              >
                <CustomerIcon name="navigation" className="h-3 w-3 2xl:h-4 2xl:w-4" />
              </a>
            ) : (
              <Link
                to={`/customer/requests/${summary.id}`}
                aria-label="View delivery details"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#FFF4E8] text-[#C2410C] transition hover:bg-[#FFE8D2] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:w-10 2xl:rounded-xl"
              >
                <CustomerIcon name="arrow-right" className="h-3 w-3 2xl:h-4 2xl:w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {activeCount > 1 && (
        <p className="mt-2.5 border-t border-slate-100 pt-2.5 text-[10px] text-slate-500 2xl:mt-4 2xl:pt-3 2xl:text-xs">
          You have {activeCount} active deliveries.{' '}
          <Link to="/customer/requests" className="font-bold text-[#F25C05] hover:underline">
            View all orders
          </Link>
        </p>
      )}
    </section>
  )
}

function RecentOrders({ items }: { items: DeliverySummary[] }) {
  return (
    <section
      aria-labelledby="recent_orders_title"
      className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] 2xl:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent_orders_title" className="text-sm font-extrabold tracking-tight text-slate-900 2xl:text-lg">
          Recent Orders
        </h2>
        <Link
          to="/customer/requests"
          className="text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          View All
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-6 text-center 2xl:mt-4 2xl:py-8">
          <p className="text-xs font-bold text-slate-800 2xl:text-sm">No orders yet</p>
          <p className="mt-1 text-[10px] leading-4 text-slate-500 2xl:text-xs 2xl:leading-5">
            Your recent deliveries will show up here.
          </p>
        </div>
      ) : (
        <ul className="mt-1.5 divide-y divide-slate-100 2xl:mt-2">
          {items.map((item) => {
            const meta = statusMeta(item.status)
            return (
              <li key={item.id}>
                <Link
                  to={`/customer/requests/${item.id}`}
                  className="group flex items-center gap-2.5 py-2.5 focus:outline-none 2xl:gap-3 2xl:py-3.5"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05] transition group-hover:bg-[#FFE4CC] 2xl:h-11 2xl:w-11">
                    <CustomerIcon name="box" className="h-4 w-4 2xl:h-5 2xl:w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 2xl:gap-x-2">
                      <span className="text-xs font-extrabold text-slate-900 2xl:text-sm">
                        #DP{item.id}
                      </span>
                      <span
                        className={`inline-flex rounded-full px-1.5 py-0.5 text-[9px] font-bold 2xl:px-2 2xl:text-[10px] ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </span>
                    <span
                      className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-slate-600 2xl:text-xs"
                      title={requestLocationLine(item)}
                    >
                      {item.engagement_mode === 'quote' ? (
                        <span className="truncate">
                          {requestTitle(item)} · {item.work_locality}
                        </span>
                      ) : (
                        <>
                          <span className="truncate">{item.pickup_address}</span>
                          <CustomerIcon name="arrow-right" className="h-2.5 w-2.5 shrink-0 text-slate-400 2xl:h-3 2xl:w-3" />
                          <span className="truncate">{item.drop_address}</span>
                        </>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[9.5px] text-slate-500 2xl:text-[11px]">
                      {formatMoney(item.agreed_price ?? item.current_price)} ·{' '}
                      {formatOrderTime(item.created_at)}
                    </span>
                  </span>
                  <CustomerIcon
                    name="chevron-right"
                    className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#F25C05] 2xl:h-5 2xl:w-5"
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-4 2xl:space-y-5" role="status" aria-label="Loading customer dashboard">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-64 rounded-lg bg-slate-200" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-200/70" />
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden h-9 w-36 rounded-xl bg-slate-200 sm:block 2xl:h-10 2xl:w-40" />
          <div className="h-9 w-40 rounded-xl bg-slate-200 2xl:h-10 2xl:w-44" />
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px] 2xl:gap-5 2xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="space-y-4 2xl:space-y-5">
          <div className="grid gap-2.5 sm:grid-cols-3 2xl:gap-3">
            {[0, 1, 2].map((key) => (
              <div
                key={key}
                className="h-[92px] rounded-2xl border border-slate-200/80 bg-white p-3 2xl:h-[106px] 2xl:p-4"
              >
                <div className="flex gap-2 2xl:gap-3">
                  <div className="h-9 w-9 rounded-full bg-slate-200 2xl:h-11 2xl:w-11" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-20 rounded bg-slate-200" />
                    <div className="h-6 w-12 rounded bg-slate-200" />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="h-[248px] rounded-2xl border border-slate-200/80 bg-white p-4 2xl:h-[280px] 2xl:p-5">
            <div className="h-5 w-32 rounded bg-slate-200" />
            <div className="mt-5 h-[170px] rounded-2xl bg-slate-100 2xl:mt-6 2xl:h-[200px]" />
          </div>
        </div>
        <div className="space-y-4 2xl:space-y-5">
          <div className="h-[280px] rounded-2xl bg-white 2xl:h-[320px]" />
        </div>
      </div>
    </div>
  )
}

function CustomerDashboardPage() {
  const { user } = useOutletContext<DeliveryOutletContext>()
  const { data, error, loading, reload } = usePolling(loadDashboard, 15000)

  if (loading && !data) return <DashboardSkeleton />

  if (error && !data) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900 2xl:text-2xl">Customer Dashboard</h1>
        <ErrorCard tone="customer" message={deliveryErrorMessage(error)} onRetry={reload} />
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="space-y-4 2xl:space-y-5">
      {error && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 2xl:px-4 2xl:py-2.5 2xl:text-xs"
        >
          Could not refresh right now — showing the last loaded data.
        </p>
      )}

      <header className="flex flex-wrap items-start justify-between gap-3 2xl:gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900 2xl:text-[28px]">
            {greetingForNow()}, {firstNameOf(user.full_name)}!
            <CustomerIcon
              name="wave"
              className="ml-1.5 inline-block h-5 w-5 align-[-2px] text-[#F25C05] 2xl:ml-2 2xl:h-7 2xl:w-7"
            />
          </h1>
          <p className="mt-0.5 text-[11.5px] leading-5 text-slate-600 2xl:mt-1 2xl:text-sm">
            Book deliveries, track in real-time and manage your orders easily.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/customer/requests/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 2xl:gap-2 2xl:px-5 2xl:py-3 2xl:text-sm"
          >
            Book a Delivery
            <CustomerIcon name="arrow-right" className="h-3.5 w-3.5 2xl:h-4 2xl:w-4" />
          </Link>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11.5px] font-semibold text-slate-700 shadow-sm 2xl:gap-2 2xl:px-3.5 2xl:py-2.5 2xl:text-sm">
            <CustomerIcon name="calendar" className="h-3.5 w-3.5 text-slate-500 2xl:h-4 2xl:w-4" />
            <time dateTime={new Date().toISOString().slice(0, 10)}>{todayLabel()}</time>
          </div>
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px] 2xl:gap-5 2xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="min-w-0 space-y-4 2xl:space-y-5">
          <div className="grid gap-2.5 sm:grid-cols-3 2xl:gap-3">
            <StatCard
              icon="orders"
              label="Total Orders"
              value={data.total}
              note={
                <span className="inline-flex items-center gap-1 text-[9.5px] font-bold leading-4 text-emerald-600 2xl:text-[11px]">
                  <CustomerIcon name="trend-up" className="h-3 w-3 shrink-0 2xl:h-3.5 2xl:w-3.5" />
                  {data.completed} delivered
                </span>
              }
            />
            <StatCard
              icon="truck"
              label="Active Orders"
              value={data.active}
              note={
                <span className="text-[9.5px] font-medium leading-4 text-slate-500 2xl:text-[11px]">
                  {data.active === 0 ? 'Nothing in progress' : 'In progress now'}
                </span>
              }
            />
            <StatCard
              icon="check"
              label="Completed"
              value={data.completed}
              note={
                <span className="text-[9.5px] font-medium leading-4 text-slate-500 2xl:text-[11px]">
                  {data.cancelled > 0 ? `${data.cancelled} cancelled` : 'Delivered successfully'}
                </span>
              }
            />
          </div>

          <ActiveOrderCard
            summary={data.activeSummary}
            detail={data.activeDetail}
            activeCount={data.active}
          />
        </div>

        <aside className="space-y-4 2xl:space-y-5">
          <RecentOrders items={data.recent} />
        </aside>
      </div>
    </div>
  )
}

export default CustomerDashboardPage
