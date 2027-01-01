import type { ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { RiderIllustration } from '../../components/customer/CustomerArt'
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
  requestTitle,
} from '../../utils/deliveryPresentation'

interface DashboardData {
  total: number
  active: number
  completed: number
  cancelled: number
  recent: DeliverySummary[]
  activeItems: DeliverySummary[]
  completedItems: DeliverySummary[]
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
      return { label: 'Completed', className: 'bg-emerald-50 text-emerald-700' }
    case 'cancelled':
      return { label: 'Cancelled', className: 'bg-rose-50 text-rose-600' }
    case 'failed':
      return { label: 'Failed', className: 'bg-rose-50 text-rose-600' }
    case 'expired':
      return { label: 'Expired', className: 'bg-stone-100 text-stone-500' }
    case 'open':
      return { label: 'Finding Partner', className: 'bg-amber-50 text-amber-700' }
    case 'reserved':
      return { label: 'Reserved', className: 'bg-amber-50 text-amber-700' }
    case 'confirmed':
      return { label: 'Confirmed', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'picked_up':
      return { label: 'On the Way', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'in_progress':
      return { label: 'Work in Progress', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'completion_submitted':
      return { label: 'Confirm Completion', className: 'bg-amber-50 text-amber-700' }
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
    customerService.listRequests('active', 0, 10),
    customerService.listRequests('completed', 0, 50),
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
    activeItems: active.items,
    completedItems: completed.items,
    activeSummary,
    activeDetail,
  }
}

type StatTone = 'orange' | 'amber' | 'emerald' | 'rose'

const STAT_TONES: Record<StatTone, string> = {
  orange: 'bg-[#FFF1E4] text-[#F25C05]',
  amber: 'bg-amber-50 text-amber-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  rose: 'bg-rose-50 text-rose-500',
}

interface StatCardProps {
  icon: CustomerIconName
  label: string
  value: ReactNode
  note: string
  tone: StatTone
}

function StatCard({ icon, label, value, note, tone }: StatCardProps) {
  return (
    <div className="flex items-start gap-3.5 rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_18px_rgba(120,72,30,0.05)] 2xl:gap-4 2xl:p-5">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl 2xl:h-12 2xl:w-12 ${STAT_TONES[tone]}`}>
        <CustomerIcon name={icon} className="h-5 w-5 2xl:h-6 2xl:w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-bold leading-4 text-slate-700 2xl:text-[13px]">{label}</p>
        <p className="font-display mt-1 text-[28px] font-extrabold leading-none tracking-tight text-slate-900 2xl:text-[32px]">
          {value}
        </p>
        <p className="mt-1.5 text-[10.5px] leading-4 text-slate-500 2xl:mt-2 2xl:text-xs">{note}</p>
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
          <li key={step.label} className="relative flex gap-3 pb-5 last:pb-0 2xl:gap-3.5 2xl:pb-6">
            {!last && (
              <span
                aria-hidden="true"
                className={`absolute left-[11px] top-6 h-[calc(100%-10px)] w-[2px] rounded-full 2xl:left-[13px] 2xl:top-7 2xl:h-[calc(100%-12px)] ${
                  step.state === 'done' ? 'bg-emerald-300' : 'bg-[#EEE5DC]'
                }`}
              />
            )}
            <span
              className={`relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 2xl:h-[27px] 2xl:w-[27px] ${
                step.state === 'done'
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : step.state === 'current'
                    ? 'border-[#F25C05] bg-white text-[#F25C05] ring-4 ring-orange-100'
                    : 'border-[#E7DDD3] bg-white text-stone-400'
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
                  step.state === 'pending'
                    ? 'text-slate-500'
                    : step.state === 'current'
                      ? 'text-[#C2410C]'
                      : 'text-slate-900'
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

function LocationRow({
  label,
  address,
  tone,
}: {
  label: string
  address: string
  tone: 'pickup' | 'drop'
}) {
  const styles =
    tone === 'pickup' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-500'
  return (
    <div className="flex items-start gap-2.5">
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${styles}`}>
        <CustomerIcon name="pin" className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
        <p className="mt-0.5 break-words text-[11.5px] font-semibold leading-4 text-slate-700 2xl:text-xs 2xl:leading-5">
          {address || '—'}
        </p>
      </div>
    </div>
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
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Active Order</h2>
        <span className="inline-flex items-center rounded-full bg-[#FFF1E4] px-2.5 py-1 text-[10.5px] font-bold text-[#C2410C] 2xl:text-[11.5px]">
          {activeCount > 0
            ? `You have ${activeCount} active order${activeCount === 1 ? '' : 's'}`
            : 'No active order'}
        </span>
      </div>
      <Link
        to="/customer/requests"
        className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
      >
        View All Orders
        <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
      </Link>
    </div>
  )

  if (!summary) {
    return (
      <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-6">
        {header}
        <div className="mt-4">
          <div className="relative">
            <DeliveryMap
              pickup={{}}
              className="h-[230px] w-full 2xl:h-[250px]"
              pickupLetter="S"
              pickupTitle="Service area"
              emptyHint="No active order — your live route map will appear here."
              ariaLabel="Customer map overview"
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-slate-700 shadow 2xl:text-[11px]">
              India overview
            </span>
          </div>
          <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-6 text-center 2xl:py-8">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm 2xl:h-14 2xl:w-14">
              <CustomerIcon name="truck" className="h-5 w-5 2xl:h-6 2xl:w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 2xl:text-base">No active orders right now</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500 2xl:text-sm 2xl:leading-6">
                Create a request and track your delivery or service partner from here.
              </p>
            </div>
            <Link
              to="/customer/requests/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              <CustomerIcon name="plus" className="h-4 w-4" />
              Book a Delivery
            </Link>
          </div>
        </div>
      </section>
    )
  }

  const status = detail?.status ?? summary.status
  const meta = statusMeta(status)
  const steps = detail ? buildSteps(detail) : fallbackSteps(summary)
  const pickup = validPoint(detail?.pickup_latitude, detail?.pickup_longitude)
  const drop = validPoint(detail?.drop_latitude, detail?.drop_longitude)
  const workPoint = validPoint(detail?.work_latitude, detail?.work_longitude)
  const partner = detail?.counterpart ?? null
  const partnerCard = detail?.partner_service ?? null
  const isService = summary.engagement_mode === 'quote' || detail?.location_model === 'work_site'
  const mapPickup = isService ? workPoint ?? pickup : pickup
  const mapDrop = isService ? null : drop
  const directionsPoint = mapPickup ?? mapDrop
  const pickupAddress = isService ? summary.service_label : detail?.pickup_address ?? summary.pickup_address
  const dropAddress = isService ? summary.work_locality ?? '' : detail?.drop_address ?? summary.drop_address
  const price = formatMoney(
    detail?.agreed_price ?? detail?.current_price ?? summary.agreed_price ?? summary.current_price,
  )
  const kycVerified = partner ? partnerCard?.kyc_verified ?? true : false
  const ratingAvg = partnerCard?.rating_avg
  const completedJobs = partnerCard?.completed_jobs ?? 0

  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-6">
      {header}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#F3ECE5] pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl 2xl:h-12 2xl:w-12 ${
              isService ? 'bg-amber-50 text-amber-600' : 'bg-[#FFF1E4] text-[#F25C05]'
            }`}
          >
            <CustomerIcon name={isService ? 'wrench' : 'box'} className="h-5 w-5 2xl:h-6 2xl:w-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">
                #DP{summary.id}
              </p>
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold 2xl:text-[11px] ${meta.className}`}>
                {meta.label}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-500 2xl:text-[13px]" title={requestTitle(summary)}>
              {requestTitle(summary)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <p className="font-display text-lg font-extrabold text-slate-900 2xl:text-xl">{price}</p>
          <Link
            to={`/customer/requests/${summary.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#EADFD4] bg-white px-3.5 text-xs font-bold text-slate-700 shadow-sm transition hover:border-orange-200 hover:bg-[#FFF8F1] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:text-[13px]"
          >
            Details
            <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,160px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,160px)_minmax(0,1fr)_minmax(0,190px)] 2xl:grid-cols-[minmax(0,180px)_minmax(0,1fr)_minmax(0,225px)]">
        <OrderTimeline steps={steps} />

        <div className="min-w-0">
          <div className="relative">
            <DeliveryMap
              pickup={mapPickup ?? {}}
              drop={mapDrop}
              className="h-[230px] w-full 2xl:h-[250px]"
              pickupLetter={isService ? 'W' : 'P'}
              pickupTitle={isService ? 'Work location' : 'Pickup point'}
              emptyHint={
                detail
                  ? 'Map coordinates are not available for this order yet.'
                  : 'Loading live route map…'
              }
              ariaLabel={isService ? 'Service work location map' : 'Delivery route map'}
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-slate-700 shadow 2xl:text-[11px]">
              {isService ? 'Work location' : 'Live route'}
            </span>
            {directionsPoint && (
              <a
                href={googleMapsDirectionsUrl(directionsPoint.latitude, directionsPoint.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[10.5px] font-bold text-[#C2410C] shadow-sm ring-1 ring-orange-100 transition hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:text-[11px]"
              >
                <CustomerIcon name="navigation" className="h-3.5 w-3.5" />
                Open in Maps
              </a>
            )}
          </div>
        </div>

        <aside className="rounded-2xl border border-[#F1E8DF] bg-[#FFFCF8] p-4 lg:col-span-2 xl:col-span-1">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-slate-400">
            {isService ? 'Service Partner' : 'Delivery Partner'}
          </p>

          {partner ? (
            <>
              <div className="mt-3 flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-sm font-extrabold text-[#C2410C] shadow-sm ring-4 ring-white 2xl:h-14 2xl:w-14 2xl:text-base">
                  {initialsOf(partner.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-slate-900 2xl:text-[15px]" title={partner.name}>
                    {partner.name}
                  </p>
                  {kycVerified && (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <CustomerIcon name="check" className="h-3 w-3" />
                      KYC Verified
                    </span>
                  )}
                  {typeof ratingAvg === 'number' && (
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                      <CustomerIcon name="star" className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {ratingAvg.toFixed(1)}
                      <span className="font-medium text-slate-400">
                        ({completedJobs} {completedJobs === 1 ? 'job' : 'jobs'})
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link
                  to={`/customer/requests/${summary.id}`}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#FFF4E8] px-3 text-[11.5px] font-bold text-[#C2410C] transition hover:bg-[#FFE8D2] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:text-xs"
                >
                  <CustomerIcon name="chat" className="h-3.5 w-3.5 2xl:h-4 2xl:w-4" />
                  Chat
                </Link>
                <Link
                  to={`/customer/requests/${summary.id}`}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#EADFD4] bg-white px-3 text-[11.5px] font-bold text-slate-700 shadow-sm transition hover:border-orange-200 hover:bg-[#FFF8F1] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-10 2xl:text-xs"
                >
                  Details
                  <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
                </Link>
              </div>
            </>
          ) : (
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-[#FFF9F4] p-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm">
                <CustomerIcon name="user" className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 2xl:text-[13px]">Finding a partner</p>
                <p className="mt-0.5 text-[10.5px] leading-4 text-slate-500 2xl:text-[11px]">
                  {isService
                    ? 'Qualified partners are being invited'
                    : 'Nearby partners are being notified'}
                </p>
              </div>
            </div>
          )}

          <div className="mt-4 space-y-3 border-t border-[#F3ECE5] pt-3.5 2xl:mt-5 2xl:pt-4">
            <LocationRow
              tone="pickup"
              label={isService ? 'Service' : 'Pickup'}
              address={pickupAddress}
            />
            <LocationRow
              tone="drop"
              label={isService ? 'Location' : 'Drop'}
              address={dropAddress}
            />
          </div>
        </aside>
      </div>
    </section>
  )
}

function RecentOrders({ items }: { items: DeliverySummary[] }) {
  return (
    <section
      aria-labelledby="recent_orders_title"
      className="flex h-full flex-col rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent_orders_title" className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">
          Recent Orders
        </h2>
        <Link
          to="/customer/requests"
          className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          View All
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-10 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm">
            <CustomerIcon name="box" className="h-5 w-5" />
          </span>
          <p className="mt-3 text-xs font-bold text-slate-800 2xl:text-sm">No orders yet</p>
          <p className="mt-1 max-w-[200px] text-[10.5px] leading-4 text-slate-500 2xl:text-xs 2xl:leading-5">
            Your recent deliveries and service requests will show up here.
          </p>
          <Link
            to="/customer/requests/new"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-3.5 py-2 text-[11px] font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
          >
            <CustomerIcon name="plus" className="h-3.5 w-3.5" />
            Book a Delivery
          </Link>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-[#F3ECE5]">
          {items.map((item) => {
            const meta = statusMeta(item.status)
            const isService = item.engagement_mode === 'quote'
            const locationLine =
              isService
                ? `${requestTitle(item)} · ${item.work_locality ?? ''}`
                : `${item.pickup_address} → ${item.drop_address}`
            return (
              <li key={item.id}>
                <Link
                  to={`/customer/requests/${item.id}`}
                  className="group flex items-center gap-3 py-3.5 focus:outline-none 2xl:gap-3.5 2xl:py-4"
                >
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl 2xl:h-11 2xl:w-11 ${
                      isService ? 'bg-amber-50 text-amber-600' : 'bg-[#FFF1E4] text-[#F25C05]'
                    }`}
                  >
                    <CustomerIcon name={isService ? 'wrench' : 'box'} className="h-4 w-4 2xl:h-5 2xl:w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="text-xs font-extrabold text-slate-900 2xl:text-sm">#DP{item.id}</span>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-bold 2xl:text-[10px] ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </span>
                    <span
                      className="mt-1 block truncate text-[11px] font-medium text-slate-500 2xl:text-xs"
                      title={locationLine}
                    >
                      {locationLine}
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-400 2xl:text-[11px]">
                      {formatOrderTime(item.created_at)}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-xs font-extrabold text-slate-900 2xl:text-sm">
                      {formatMoney(item.agreed_price ?? item.current_price)}
                    </span>
                    <CustomerIcon
                      name="chevron-right"
                      className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#F25C05] 2xl:h-5 2xl:w-5"
                    />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const ACTION_HINT: Partial<Record<DeliveryStatus, string>> = {
  completion_submitted: 'The partner says the work is done. Please check it and confirm.',
  reserved: 'A partner accepted. Review and agree on the price to continue.',
}

function NeedsAttention({ items }: { items: DeliverySummary[] }) {
  const actionable = items.filter((item) => ACTION_HINT[item.status])
  if (actionable.length === 0) return null
  return (
    <section
      aria-labelledby="needs_attention_title"
      className="rounded-2xl border border-amber-200 bg-amber-50 p-4 2xl:p-5"
    >
      <h2 id="needs_attention_title" className="text-sm font-extrabold text-amber-900 2xl:text-base">
        Needs your attention ({actionable.length})
      </h2>
      <ul className="mt-2 divide-y divide-amber-200/70">
        {actionable.map((item) => (
          <li key={item.id}>
            <Link
              to={`/customer/requests/${item.id}`}
              className="flex items-center justify-between gap-3 rounded-lg py-2.5 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-extrabold text-slate-900 2xl:text-sm">
                  #DP{item.id} · {requestTitle(item)}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-amber-900/80 2xl:text-xs">
                  {ACTION_HINT[item.status]}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#F25C05] px-3 py-1.5 text-[11px] font-bold text-white">
                Open
                <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function OtherActiveOrders({ items }: { items: DeliverySummary[] }) {
  if (items.length === 0) return null
  return (
    <section className="mt-5 rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5">
      <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Other Active Orders</h2>
      <ul className="mt-2 divide-y divide-[#F3ECE5]">
        {items.slice(0, 4).map((item) => {
          const meta = statusMeta(item.status)
          return (
            <li key={item.id}>
              <Link
                to={`/customer/requests/${item.id}`}
                className="flex items-center justify-between gap-3 rounded-lg py-3 hover:bg-[#FFFCF8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-slate-900 2xl:text-sm">#DP{item.id}</span>
                  <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500 2xl:text-xs">
                    {requestTitle(item)}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.className}`}>
                  {meta.label}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function totalSpent(items: DeliverySummary[]): number {
  return items.reduce((sum, item) => {
    const value = Number(item.agreed_price ?? item.current_price)
    return sum + (Number.isFinite(value) ? value : 0)
  }, 0)
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-label="Loading customer dashboard">
      <div className="h-[170px] rounded-3xl border border-[#F1E8DF] bg-white 2xl:h-[190px]" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="h-[104px] rounded-2xl border border-[#F1E8DF] bg-white p-4 2xl:h-[116px] 2xl:p-5">
            <div className="flex gap-3.5">
              <div className="h-11 w-11 rounded-xl bg-[#EDE5DD] 2xl:h-12 2xl:w-12" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-20 rounded bg-[#EDE5DD]" />
                <div className="h-7 w-14 rounded bg-[#EDE5DD]" />
                <div className="h-2.5 w-28 rounded bg-[#F3ECE5]" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="h-[430px] rounded-2xl border border-[#F1E8DF] bg-white p-5 2xl:p-6">
          <div className="h-6 w-44 rounded bg-[#EDE5DD]" />
          <div className="mt-5 h-16 rounded-xl bg-[#F5EFE9]" />
          <div className="mt-5 grid gap-5 lg:grid-cols-[160px_minmax(0,1fr)]">
            <div className="space-y-4">
              {[0, 1, 2, 3].map((key) => (
                <div key={key} className="h-9 rounded-lg bg-[#F5EFE9]" />
              ))}
            </div>
            <div className="h-[230px] rounded-2xl bg-[#F5EFE9]" />
          </div>
        </div>
        <div className="h-[430px] rounded-2xl border border-[#F1E8DF] bg-white p-5 2xl:p-6">
          <div className="h-6 w-36 rounded bg-[#EDE5DD]" />
          <div className="mt-6 space-y-5">
            {[0, 1, 2].map((key) => (
              <div key={key} className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#EDE5DD]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-24 rounded bg-[#EDE5DD]" />
                  <div className="h-2.5 w-36 rounded bg-[#F3ECE5]" />
                </div>
              </div>
            ))}
          </div>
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
    <div className="space-y-5">
      {error && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 2xl:px-4 2xl:py-2.5 2xl:text-xs"
        >
          Could not refresh right now — showing the last loaded data.
        </p>
      )}

      <section
        aria-labelledby="dashboard_greeting"
        className="relative overflow-hidden rounded-3xl border border-orange-100/80 bg-[#FFF8F1] shadow-[0_4px_24px_rgba(242,92,5,0.06)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-[#FFE4CC]/70 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-1/3 h-24 w-24 rounded-full bg-white/80 blur-2xl"
        />
        <div className="relative flex flex-col gap-5 px-5 py-5 sm:px-7 sm:py-6 lg:flex-row lg:items-center lg:justify-between lg:gap-4 2xl:px-9 2xl:py-7">
          <div className="min-w-0 max-w-[560px]">
            <h1
              id="dashboard_greeting"
              className="text-[24px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[28px] 2xl:text-[34px]"
            >
              {greetingForNow()}, <span className="text-[#F25C05]">{firstNameOf(user.full_name)}!</span>
              <CustomerIcon
                name="wave"
                className="ml-1.5 inline-block h-5 w-5 align-[-3px] text-[#F25C05] 2xl:ml-2 2xl:h-7 2xl:w-7"
              />
            </h1>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm 2xl:mt-2 2xl:text-[15px] 2xl:leading-6">
              Everything you need to manage deliveries and local services, all in one place.
            </p>
            <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-orange-100 bg-white/80 px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-sm 2xl:mt-4 2xl:px-3.5 2xl:py-2 2xl:text-xs">
              <CustomerIcon name="calendar" className="h-3.5 w-3.5 text-[#F25C05] 2xl:h-4 2xl:w-4" />
              <time dateTime={new Date().toISOString().slice(0, 10)}>{todayLabel()}</time>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-4 lg:justify-end 2xl:gap-6">
            <RiderIllustration className="hidden h-auto w-[210px] shrink-0 xl:block 2xl:w-[270px]" />
            <Link
              to="/customer/requests/new"
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-[#F25C05] px-4 text-xs font-bold text-white shadow-[0_10px_24px_rgba(242,92,5,0.25)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 2xl:h-12 2xl:px-5 2xl:text-sm"
            >
              <CustomerIcon name="plus" className="h-4 w-4 2xl:h-5 2xl:w-5" />
              Book a Delivery
            </Link>
          </div>
        </div>
      </section>

      <NeedsAttention items={data.activeItems} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-4">
        <StatCard
          icon="orders"
          label="Total Orders"
          value={data.total}
          note={
            data.cancelled > 0
              ? `Deliveries & services · ${data.cancelled} cancelled`
              : 'All requests (delivery & services)'
          }
          tone="orange"
        />
        <StatCard
          icon="truck"
          label="Active Orders"
          value={data.active}
          note={data.active === 0 ? 'Nothing in progress' : 'Currently in progress'}
          tone="amber"
        />
        <StatCard
          icon="check"
          label="Completed"
          value={data.completed}
          note="Successfully finished"
          tone="emerald"
        />
        <StatCard
          icon="wallet"
          label="Total Spent"
          value={`Rs ${Math.round(totalSpent(data.completedItems)).toLocaleString('en-IN')}`}
          note={
            data.completed > data.completedItems.length
              ? `Latest ${data.completedItems.length} completed orders`
              : 'Across completed orders'
          }
          tone="rose"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <ActiveOrderCard
            summary={data.activeSummary}
            detail={data.activeDetail}
            activeCount={data.active}
          />
        </div>
        <aside className="min-w-0">
          <RecentOrders items={data.recent} />
          <OtherActiveOrders items={data.activeItems.slice(1)} />
        </aside>
      </div>
    </div>
  )
}

export default CustomerDashboardPage
