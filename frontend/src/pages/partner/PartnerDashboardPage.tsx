import { useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import type { CustomerIconName } from '../../components/customer/CustomerIcons'
import DeliveryMap from '../../components/maps/DeliveryMap'
import { ErrorCard } from '../../components/partner/Feedback'
import PartnerAvatar from '../../components/partner/PartnerAvatar'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { usePolling } from '../../hooks/usePolling'
import { partnerServiceApi } from '../../services/catalogService'
import { availabilityService, deliveryService, partnerJobService } from '../../services/deliveryService'
import { partnerService } from '../../services/partnerService'
import type { OwnServiceResponse } from '../../types/catalog'
import type {
  DeliveryDetail,
  DeliveryStatus,
  DeliverySummary,
  PartnerOffer,
} from '../../types/delivery'
import type { PartnerOutletContext, PartnerProfileResponse } from '../../types/partner'
import {
  deliveryErrorMessage,
  formatMoney,
  googleMapsDirectionsUrl,
  offerTitle,
  requestTitle,
} from '../../utils/deliveryPresentation'

interface PartnerDashboardData {
  activeTotal: number
  activeSummary: DeliverySummary | null
  activeDetail: DeliveryDetail | null
  completedTotal: number
  completedItems: DeliverySummary[]
  totalJobs: number
  profile: PartnerProfileResponse | null
  service: OwnServiceResponse | null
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

function formatOrderTime(value: string | null | undefined): string {
  if (!value) return 'Pending'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Pending'
  const hours24 = date.getHours()
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}, ${hours12}:${minutes} ${suffix}`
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
      return { label: 'Open', className: 'bg-amber-50 text-amber-700' }
    case 'reserved':
      return { label: 'Reserved', className: 'bg-amber-50 text-amber-700' }
    case 'confirmed':
      return { label: 'Confirmed', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'picked_up':
      return { label: 'In Progress', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'in_progress':
      return { label: 'In Progress', className: 'bg-[#FFF1E4] text-[#C2410C]' }
    case 'completion_submitted':
      return { label: 'Completion Review', className: 'bg-amber-50 text-amber-700' }
  }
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

async function loadDashboard(): Promise<PartnerDashboardData> {
  const [active, completed, all, profile, service] = await Promise.all([
    partnerJobService.listDeliveries('active', 0, 5),
    partnerJobService.listDeliveries('completed', 0, 50),
    partnerJobService.listDeliveries('', 0, 1),
    partnerService.getProfile().catch(() => null),
    partnerServiceApi.get().catch(() => null),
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
    activeTotal: active.total,
    activeSummary,
    activeDetail,
    completedTotal: completed.total,
    completedItems: completed.items,
    totalJobs: all.total,
    profile,
    service,
  }
}

interface TimelineStep {
  label: string
  sub: string
  state: 'done' | 'current' | 'pending'
  pendingIcon?: CustomerIconName
}

function buildPartnerSteps(detail: DeliveryDetail): TimelineStep[] {
  const created = formatOrderTime(detail.created_at)
  if (detail.engagement_mode === 'quote') {
    switch (detail.status) {
      case 'reserved':
        return [
          { label: 'Request Accepted', sub: created, state: 'done' },
          { label: 'Agree on Terms', sub: 'Review scope and price', state: 'current' },
          { label: 'Work in Progress', sub: 'Pending', state: 'pending', pendingIcon: 'wrench' },
          { label: 'Completion', sub: 'Pending', state: 'pending' },
        ]
      case 'confirmed':
        return [
          { label: 'Request Accepted', sub: created, state: 'done' },
          { label: 'Terms Confirmed', sub: formatOrderTime(detail.confirmed_at), state: 'done' },
          { label: 'Work in Progress', sub: 'Ready to start work', state: 'current' },
          { label: 'Completion', sub: 'Pending', state: 'pending' },
        ]
      case 'in_progress':
        return [
          { label: 'Terms Confirmed', sub: formatOrderTime(detail.confirmed_at), state: 'done' },
          { label: 'Work Started', sub: formatOrderTime(detail.started_at), state: 'done' },
          { label: 'Work in Progress', sub: 'Work is underway', state: 'current' },
          { label: 'Completion', sub: 'Pending', state: 'pending' },
        ]
      case 'completion_submitted':
        return [
          { label: 'Terms Confirmed', sub: formatOrderTime(detail.confirmed_at), state: 'done' },
          { label: 'Work Started', sub: formatOrderTime(detail.started_at), state: 'done' },
          { label: 'Completion Submitted', sub: formatOrderTime(detail.completion_submitted_at), state: 'done' },
          { label: 'Customer Confirmation', sub: 'Awaiting confirmation', state: 'current' },
        ]
      default:
        return [
          { label: 'Request Accepted', sub: created, state: 'done' },
          { label: statusMeta(detail.status).label, sub: formatOrderTime(detail.updated_at), state: 'done' },
        ]
    }
  }

  switch (detail.status) {
    case 'reserved':
      return [
        { label: 'Request Accepted', sub: created, state: 'done' },
        {
          label: 'Confirm Price',
          sub: `${formatMoney(detail.current_price)} · Agree with customer`,
          state: 'current',
        },
        { label: 'Pickup', sub: 'Pending', state: 'pending', pendingIcon: 'pin' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    case 'confirmed':
      return [
        { label: 'Order Confirmed', sub: formatOrderTime(detail.confirmed_at ?? detail.created_at), state: 'done' },
        { label: 'Pickup', sub: 'Ready for pickup', state: 'current' },
        { label: 'On the Way', sub: 'Pending', state: 'pending', pendingIcon: 'truck' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    case 'picked_up':
      return [
        { label: 'Order Confirmed', sub: formatOrderTime(detail.confirmed_at ?? detail.created_at), state: 'done' },
        { label: 'Picked Up', sub: formatOrderTime(detail.picked_up_at), state: 'done' },
        { label: 'On the Way', sub: 'Deliver to customer', state: 'current' },
        { label: 'Delivered', sub: 'Pending', state: 'pending' },
      ]
    case 'completed':
      return [
        { label: 'Order Confirmed', sub: formatOrderTime(detail.confirmed_at ?? detail.created_at), state: 'done' },
        { label: 'Picked Up', sub: formatOrderTime(detail.picked_up_at), state: 'done' },
        { label: 'Delivered', sub: formatOrderTime(detail.completed_at), state: 'done' },
      ]
    default:
      return [
        { label: 'Request Accepted', sub: created, state: 'done' },
        { label: statusMeta(detail.status).label, sub: formatOrderTime(detail.updated_at), state: 'current' },
      ]
  }
}

function fallbackPartnerSteps(summary: DeliverySummary): TimelineStep[] {
  return [
    { label: 'Request Accepted', sub: formatOrderTime(summary.created_at), state: 'done' },
    { label: statusMeta(summary.status).label, sub: 'In progress', state: 'current' },
  ]
}

function DeliveryTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol aria-label="Delivery progress">
      {steps.map((step, index) => {
        const last = index === steps.length - 1
        const icon: CustomerIconName | null =
          step.state === 'done' ? 'check' : step.state === 'pending' ? step.pendingIcon ?? null : null
        return (
          <li key={`${step.label}-${index}`} className="relative flex gap-3 pb-3 last:pb-0 2xl:gap-3.5 2xl:pb-4">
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
                    ? 'border-[#F25C05] bg-white text-[#C2410C] ring-4 ring-orange-100'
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
              <p className="mt-0.5 text-xs leading-4 text-slate-500 2xl:text-xs">{step.sub}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const CARD =
  'rounded-2xl border border-[#F1E8DF] bg-white shadow-[0_4px_20px_rgba(120,72,30,0.05)]'
const LINK_SMALL =
  'inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#C2410C] hover:text-[#9A3412] hover:underline'

type StatTone = 'orange' | 'amber' | 'emerald' | 'violet'

const STAT_TONES: Record<StatTone, { icon: string; card: string; value: string }> = {
  orange: { icon: 'bg-[#FFE8D2] text-[#C2410C]', card: 'bg-[#FFF8F1] border-orange-100', value: 'text-[#C2410C]' },
  amber: { icon: 'bg-amber-100 text-amber-600', card: 'bg-[#FFFBEB] border-amber-100', value: 'text-amber-600' },
  emerald: { icon: 'bg-emerald-100 text-emerald-600', card: 'bg-emerald-50/60 border-emerald-100', value: 'text-emerald-600' },
  violet: { icon: 'bg-violet-100 text-violet-600', card: 'bg-violet-50/60 border-violet-100', value: 'text-violet-600' },
}

function StatCard({
  icon,
  label,
  value,
  note,
  tone,
  to,
}: {
  icon: CustomerIconName
  label: string
  value: number
  note: string
  tone: StatTone
  to?: string
}) {
  const styles = STAT_TONES[tone]
  const body = (
    <>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl 2xl:h-11 2xl:w-11 ${styles.icon}`}>
        <CustomerIcon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-extrabold text-slate-900 2xl:text-sm">{label}</span>
        <span className="block truncate text-xs leading-4 text-slate-500 2xl:text-xs">{note}</span>
      </span>
      <span className={`font-display text-[28px] font-extrabold leading-none tracking-tight 2xl:text-[32px] ${styles.value}`}>
        {value}
      </span>
    </>
  )
  const className = `flex min-w-0 items-center gap-3 rounded-2xl border px-3.5 py-3 shadow-[0_4px_18px_rgba(120,72,30,0.04)] 2xl:px-4 ${styles.card}`
  return to ? (
    <Link to={to} className={`${className} transition hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  )
}

function LocationRow({ label, address, tone }: { label: string; address: string; tone: 'pickup' | 'drop' }) {
  const styles = tone === 'pickup' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-500'
  return (
    <div className="flex items-start gap-2">
      <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${styles}`}>
        <CustomerIcon name="pin" className="h-3 w-3" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
        <p className="line-clamp-2 break-words text-xs font-semibold leading-4 text-slate-700 2xl:text-xs">
          {address || '—'}
        </p>
      </div>
    </div>
  )
}

function CurrentDeliveryCard({
  summary,
  detail,
  idlePoint,
  idleSource,
}: {
  summary: DeliverySummary | null
  detail: DeliveryDetail | null
  idlePoint: Point | null
  idleSource: 'live' | 'service' | null
}) {
  if (!summary) {
    const idleBadge = idleSource === 'live' ? 'Live location' : idleSource === 'service' ? 'Service base' : 'India overview'
    return (
      <section className={`${CARD} flex min-h-0 flex-col p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">Current Delivery</h2>
            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-500">
              No active delivery
            </span>
          </div>
          <Link to="/partner/offers" className={LINK_SMALL}>
            Find Available Jobs
            <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-3 flex min-h-0 flex-1 flex-wrap items-center justify-center gap-x-8 gap-y-4 2xl:gap-x-12">
          <div className="flex w-full max-w-[320px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-5 py-5 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#C2410C] shadow-sm">
              <CustomerIcon name="truck" className="h-5 w-5" />
            </span>
            <p className="text-sm font-bold text-slate-900">No active deliveries</p>
            <p className="text-xs leading-5 text-slate-500">
              New jobs appear here once you accept a request. Stay online to receive matching work.
            </p>
            <Link
              to="/partner/offers"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-3.5 py-2 text-xs font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              <CustomerIcon name="orders" className="h-4 w-4" />
              View Available Jobs
            </Link>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-2">
            {/* Round map: the zoom buttons and attribution would be clipped by the circle, so they are hidden here
                and the OpenStreetMap credit is shown as a caption below. */}
            <div className="aspect-square h-[clamp(150px,28vh,250px)] overflow-hidden rounded-full border-4 border-white shadow-[0_8px_24px_rgba(120,72,30,0.18)] ring-2 ring-orange-200 [&_.leaflet-control-attribution]:hidden [&_.leaflet-control-zoom]:hidden">
              <DeliveryMap
                pickup={idlePoint ?? {}}
                className="h-full w-full rounded-none! border-0!"
                pickupLetter={idleSource === 'service' ? 'B' : 'L'}
                pickupTitle={idleSource === 'service' ? 'Service base location' : 'Your live location'}
                emptyHint={null}
                ariaLabel="Partner location map"
              />
            </div>
            <span className="rounded-full bg-[#FFF1E4] px-2.5 py-1 text-xs font-bold text-[#C2410C]">{idleBadge}</span>
            <span className="text-xs text-slate-400">Map © OpenStreetMap contributors</span>
          </div>
        </div>
      </section>
    )
  }

  const status = detail?.status ?? summary.status
  const meta = statusMeta(status)
  const steps = detail ? buildPartnerSteps(detail) : fallbackPartnerSteps(summary)
  const isService = summary.engagement_mode === 'quote'
  const pickup = validPoint(
    detail?.pickup_latitude ?? detail?.work_latitude,
    detail?.pickup_longitude ?? detail?.work_longitude,
  )
  const drop = validPoint(detail?.drop_latitude, detail?.drop_longitude)
  const pickupAddress = isService
    ? detail?.work_address ?? detail?.work_locality ?? summary.work_locality ?? ''
    : detail?.pickup_address ?? summary.pickup_address
  const dropAddress = isService
    ? summary.work_locality ?? detail?.work_locality ?? ''
    : detail?.drop_address ?? summary.drop_address
  const mapDestination = drop ?? pickup
  const price = formatMoney(detail?.agreed_price ?? detail?.current_price ?? summary.agreed_price ?? summary.current_price)

  return (
    <section className={`${CARD} flex min-h-0 flex-col p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
              isService ? 'bg-amber-50 text-amber-600' : 'bg-[#FFF1E4] text-[#C2410C]'
            }`}
          >
            <CustomerIcon name={isService ? 'wrench' : 'box'} className="h-4 w-4" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">Current Delivery</h2>
          <span className="text-sm font-bold text-slate-500">#DP{summary.id}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${meta.className}`}>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
            {meta.label}
          </span>
        </div>
        <Link to={`/partner/deliveries/${summary.id}`} className={`${LINK_SMALL} rounded-lg border border-[#F25C05]/30 px-2.5 py-1.5`}>
          View Details
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl bg-[#FFFCF8] px-3 py-2">
        <p className="truncate text-sm font-extrabold text-slate-900" title={requestTitle(summary)}>
          {requestTitle(summary)}
        </p>
        <p className="font-display shrink-0 text-sm font-extrabold text-slate-900">{price}</p>
      </div>

      <div className="mt-3 grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,165px)_minmax(0,1fr)_minmax(0,190px)] 2xl:grid-cols-[minmax(0,185px)_minmax(0,1fr)_minmax(0,220px)]">
        <div className="min-h-0 lg:overflow-y-auto lg:pr-1">
          <DeliveryTimeline steps={steps} />
        </div>

        <div className="relative h-[200px] lg:h-full lg:min-h-[150px]">
          <DeliveryMap
            pickup={pickup ?? {}}
            drop={drop}
            className="h-full w-full"
            pickupLetter={isService ? 'W' : 'P'}
            pickupTitle={isService ? 'Work location' : 'Pickup point'}
            emptyHint={detail ? 'Map coordinates are not available for this order yet.' : 'Loading route map…'}
            ariaLabel={isService ? 'Service work location map' : 'Delivery route map'}
          />
          <span className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-slate-700 shadow">
            {pickup ? (isService ? 'Work location' : 'Live route') : 'Map overview'}
          </span>
        </div>

        <aside className="flex min-h-0 flex-col justify-between gap-3 overflow-y-auto rounded-xl border border-[#F1E8DF] bg-[#FFFCF8] p-3">
          <div className="space-y-2.5">
            <LocationRow tone="pickup" label={isService ? 'Service Address' : 'Pickup'} address={pickupAddress} />
            <LocationRow tone="drop" label={isService ? 'Location' : 'Drop'} address={dropAddress} />
            <div className="flex items-start gap-2">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#F5EFE9] text-stone-500">
                <CustomerIcon name="clock" className="h-3 w-3" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Last Updated</p>
                <p className="text-xs font-semibold text-slate-700 2xl:text-xs">
                  {formatOrderTime(detail?.updated_at ?? summary.updated_at)}
                </p>
              </div>
            </div>
          </div>
          {mapDestination && (
            <a
              href={googleMapsDirectionsUrl(mapDestination.latitude, mapDestination.longitude)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#F25C05]/40 bg-white text-xs font-bold text-[#C2410C] hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
            >
              <CustomerIcon name="navigation" className="h-4 w-4" />
              Open in Maps
            </a>
          )}
        </aside>
      </div>
    </section>
  )
}

const SERVICE_STATUS: Record<string, { label: string; className: string }> = {
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-700' },
  pending: { label: 'Pending review', className: 'bg-amber-50 text-amber-700' },
  rejected: { label: 'Rejected', className: 'bg-rose-50 text-rose-600' },
  suspended: { label: 'Suspended', className: 'bg-rose-50 text-rose-600' },
}

function ServiceStatusCard({ service }: { service: OwnServiceResponse | null }) {
  const current = service?.service ?? null
  const rating = service?.reviews.rating_avg ?? null
  const ratingCount = service?.reviews.rating_count ?? 0
  const status = current ? SERVICE_STATUS[current.approval_status] ?? SERVICE_STATUS.pending : null

  return (
    <section className={`${CARD} flex min-h-0 flex-col p-4`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-600">
            <CustomerIcon name="wrench" className="h-4 w-4" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">My Service</h2>
        </div>
        <Link
          to={current ? '/partner/service' : '/partner/service/new'}
          className={`${LINK_SMALL} rounded-lg border border-[#F25C05]/30 px-2.5 py-1.5`}
        >
          {current ? 'Manage' : 'Create'}
        </Link>
      </div>

      {!current || !status ? (
        <p className="mt-3 rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-3 py-4 text-xs leading-5 text-slate-600">
          You have not created a service yet. Customers can only find you once your service is approved.
        </p>
      ) : (
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-slate-900" title={current.service_name}>
                {current.service_name}
              </p>
              <p className="text-xs font-medium text-slate-500">{current.service_mode_label}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${status.className}`}>
              {status.label}
            </span>
          </div>
          <dl className="mt-3 divide-y divide-[#F3ECE5] border-t border-[#F3ECE5] text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-slate-500">Price</dt>
              <dd className="font-extrabold text-slate-900">
                {current.price_amount
                  ? `Rs ${current.price_amount}${current.price_unit ? ` ${current.price_unit.replace('per_', '/ ')}` : ''}`
                  : 'Negotiable'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-slate-500">Rating</dt>
              <dd className="inline-flex items-center gap-1 font-extrabold text-slate-900">
                <CustomerIcon name="star" className="h-3.5 w-3.5 text-amber-500" />
                {rating !== null ? `${rating.toFixed(1)} (${ratingCount})` : 'No reviews yet'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-slate-500">Service area</dt>
              <dd className="font-extrabold text-slate-900">{current.service_radius_km} km</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-slate-500">Accepting work</dt>
              <dd className={`font-extrabold ${current.accepting_work ? 'text-emerald-700' : 'text-amber-700'}`}>
                {current.accepting_work ? 'Yes' : 'Paused'}
              </dd>
            </div>
          </dl>
          {current.approval_status !== 'approved' && (
            <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-4 text-amber-800">
              {current.approval_status === 'pending'
                ? 'Waiting for admin approval. You will not appear in customer search until approved.'
                : current.review_reason
                  ? `Not visible to customers: ${current.review_reason}`
                  : 'Not visible to customers. Open Manage to see why.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function AvailableJobsCard({
  offers,
  loading,
  error,
  reloadOffers,
}: {
  offers: PartnerOffer[]
  loading: boolean
  error: string
  reloadOffers: () => void
}) {
  const navigate = useNavigate()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  async function accept(offer: PartnerOffer) {
    if (busyId !== null) return
    setBusyId(offer.offer_id)
    setActionError('')
    setNotice('')
    try {
      const result = await partnerJobService.accept(offer.offer_id)
      if ('status' in result) {
        navigate(`/partner/deliveries/${result.id}`)
        return
      }
      setNotice('Accepted. The customer will confirm one of the partners who accepted.')
      reloadOffers()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reloadOffers()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className={`${CARD} flex min-h-0 flex-col p-4`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#FFF1E4] text-[#C2410C]">
            <CustomerIcon name="orders" className="h-4 w-4" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">New Available Jobs</h2>
        </div>
        <Link to="/partner/offers" className={LINK_SMALL}>
          View All
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {actionError && (
        <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
          {actionError}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
          {notice}
        </p>
      )}

      <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
        {loading && offers.length === 0 ? (
          <div className="mt-2 space-y-3">
            {[0, 1].map((key) => (
              <div key={key} className="flex animate-pulse items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-[#EDE5DD]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-20 rounded bg-[#EDE5DD]" />
                  <div className="h-2.5 w-32 rounded bg-[#F3ECE5]" />
                </div>
              </div>
            ))}
          </div>
        ) : error && offers.length === 0 ? (
          <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <p>{deliveryErrorMessage(error)}</p>
            <button type="button" onClick={reloadOffers} className="mt-1 font-bold underline">
              Try again
            </button>
          </div>
        ) : offers.length === 0 ? (
          <div className="mt-2 flex h-full min-h-[90px] flex-col items-center justify-center rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 text-center">
            <p className="text-xs font-bold text-slate-800">No new jobs right now</p>
            <p className="mt-1 text-xs leading-4 text-slate-500">Stay online with an approved service to receive requests.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F3ECE5]">
            {offers.slice(0, 5).map((offer) => {
              const isService = offer.engagement_mode === 'quote'
              const waiting = offer.offer_status === 'interested' || offer.offer_status === 'standby'
              const subtitleParts = [offerTitle(offer)]
              if (offer.distance_km !== null) subtitleParts.push(`${offer.distance_km} km`)
              else if (offer.work_locality) subtitleParts.push(offer.work_locality)
              const subtitle = subtitleParts.join(' · ')
              const priceLabel = isService
                ? offer.budget
                  ? formatMoney(offer.budget)
                  : 'Open budget'
                : formatMoney(offer.price)
              const actionClass =
                'inline-flex h-7 items-center rounded-lg px-3 text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30'
              return (
                <li key={offer.offer_id} className="flex items-center gap-2.5 py-2">
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                      isService ? 'bg-amber-50 text-amber-600' : 'bg-[#FFF1E4] text-[#C2410C]'
                    }`}
                  >
                    <CustomerIcon name={isService ? 'wrench' : 'box'} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-slate-900">#DP{offer.request_id}</p>
                    <p className="truncate text-xs font-medium text-slate-500" title={subtitle}>
                      {subtitle}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <p className="text-xs font-extrabold text-slate-900">{priceLabel}</p>
                    {isService || waiting ? (
                      <Link
                        to={`/partner/offers/${offer.offer_id}`}
                        className={`${actionClass} ${
                          isService
                            ? 'bg-[#F25C05] text-white hover:bg-[#DC5200]'
                            : 'border border-[#EADFD4] bg-white text-slate-700 hover:bg-[#FFF8F1]'
                        }`}
                      >
                        {isService ? 'Respond' : 'Open'}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void accept(offer)}
                        className={`${actionClass} bg-[#F25C05] text-white hover:bg-[#DC5200] disabled:opacity-60`}
                      >
                        {busyId === offer.offer_id ? 'Working…' : 'Accept'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

function RecentJobsCard({ items }: { items: DeliverySummary[] }) {
  const recent = items.slice(0, 5)
  return (
    <section className={`${CARD} flex min-h-0 flex-col p-4`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
            <CustomerIcon name="check" className="h-4 w-4" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">Recent Completed Jobs</h2>
        </div>
        <Link to="/partner/deliveries" className={LINK_SMALL}>
          View All
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
        {recent.length === 0 ? (
          <p className="mt-2 flex h-full min-h-[90px] items-center justify-center rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 text-center text-xs text-slate-500">
            Completed jobs will show up here with their earnings.
          </p>
        ) : (
          <ul className="divide-y divide-[#F3ECE5]">
            {recent.map((job) => (
              <li key={job.id}>
                <Link
                  to={`/partner/deliveries/${job.id}`}
                  className="flex items-center gap-2.5 rounded-lg py-2 hover:bg-[#FFFCF8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                    <CustomerIcon name="check" className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-extrabold text-slate-900">#DP{job.id}</span>
                    <span className="block truncate text-xs font-medium text-slate-500">
                      {requestTitle(job)} · {formatOrderTime(job.updated_at)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-extrabold text-slate-900">
                    {formatMoney(job.agreed_price ?? job.current_price)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function jobAmount(job: DeliverySummary): number {
  const value = Number(job.agreed_price ?? job.current_price)
  return Number.isFinite(value) ? value : 0
}

function rupees(value: number): string {
  return `Rs ${Math.round(value).toLocaleString('en-IN')}`
}

function EarningsCard({
  items,
  completedTotal,
  totalJobs,
}: {
  items: DeliverySummary[]
  completedTotal: number
  totalJobs: number
}) {
  const [days, setDays] = useState<7 | 30>(30)
  const DAY = 24 * 60 * 60 * 1000
  const now = Date.now()
  const inPeriod = items.filter((job) => now - new Date(job.updated_at).getTime() <= days * DAY)
  const amount = inPeriod.reduce((sum, job) => sum + jobAmount(job), 0)
  const average = inPeriod.length > 0 ? amount / inPeriod.length : 0
  const percent = totalJobs > 0 ? Math.round((completedTotal / totalJobs) * 100) : 0
  const partial = completedTotal > items.length
  const RADIUS = 26
  const CIRC = 2 * Math.PI * RADIUS

  return (
    <section className={`${CARD} flex min-h-0 flex-col p-4`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
            <CustomerIcon name="wallet" className="h-4 w-4" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 2xl:text-lg">Earnings &amp; Performance</h2>
        </div>
        <div role="group" aria-label="Earnings period" className="flex shrink-0 overflow-hidden rounded-lg border border-[#EADFD4] text-xs font-bold">
          {([7, 30] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => setDays(value)}
              className={`px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
                days === value ? 'bg-[#F25C05] text-white' : 'bg-white text-slate-600 hover:bg-[#FFF8F1]'
              }`}
            >
              {value} days
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-[1fr_1fr_auto] items-center gap-3">
        <div>
          <p className="font-display text-xl font-extrabold leading-none text-slate-900 2xl:text-2xl">{rupees(amount)}</p>
          <p className="mt-1 text-xs font-semibold text-slate-500">Earnings</p>
        </div>
        <div className="border-l border-[#F3ECE5] pl-3">
          <p className="font-display text-xl font-extrabold leading-none text-slate-900 2xl:text-2xl">
            {inPeriod.length ? rupees(average) : '-'}
          </p>
          <p className="mt-1 text-xs font-semibold text-slate-500">Average per job</p>
        </div>
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 64 64" className="h-14 w-14 -rotate-90 2xl:h-16 2xl:w-16" role="img" aria-label={`${percent}% of jobs completed`}>
            <circle cx="32" cy="32" r={RADIUS} fill="none" stroke="#F4EEE8" strokeWidth="7" />
            <circle
              cx="32"
              cy="32"
              r={RADIUS}
              fill="none"
              stroke="#F25C05"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${(percent / 100) * CIRC} ${CIRC}`}
            />
          </svg>
          <div>
            <p className="font-display text-base font-extrabold leading-none text-slate-900">{percent}%</p>
            <p className="mt-1 text-xs font-semibold leading-3.5 text-slate-500">
              {completedTotal} of {totalJobs}
              <br />
              jobs completed
            </p>
          </div>
        </div>
      </div>

      <p className="mt-2 rounded-lg bg-[#FFFCF8] px-2.5 py-1.5 text-xs leading-4 text-slate-500">
        Based on agreed prices of your {partial ? `latest ${items.length}` : items.length} completed
        {items.length === 1 ? ' job' : ' jobs'}. Payments and commission are not enabled yet.
      </p>
    </section>
  )
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Loading partner dashboard">
      <div className="h-[96px] rounded-2xl border border-[#F1E8DF] bg-white" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="h-[68px] rounded-2xl border border-[#F1E8DF] bg-white" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="h-[340px] rounded-2xl border border-[#F1E8DF] bg-white" />
        <div className="h-[340px] rounded-2xl border border-[#F1E8DF] bg-white" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-[200px] rounded-2xl border border-[#F1E8DF] bg-white" />
        ))}
      </div>
    </div>
  )
}

/** The Go Online / Go Offline flow (geolocation, manual location fallback) lives in the header switch; reuse it. */
function clickHeaderAvailabilityToggle() {
  document.querySelector<HTMLButtonElement>('button[aria-label="Toggle online availability"]')?.click()
}

function PartnerDashboardPage() {
  const { user } = useOutletContext<PartnerOutletContext>()
  const { data, error, loading, reload } = usePolling(loadDashboard, 15000)
  const { data: availability } = useSharedPolling(
    SHARED_POLL_KEYS.partnerAvailability,
    availabilityService.get,
    15000,
  )
  const offers = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    10000,
  )

  if (loading && !data) return <DashboardSkeleton />

  if (error && !data) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900 2xl:text-2xl">Partner Dashboard</h1>
        <ErrorCard tone="customer" message={deliveryErrorMessage(error)} onRetry={reload} />
      </div>
    )
  }

  if (!data) return null

  const online = availability?.stored_status === 'online'
  const busy = availability?.status === 'busy'
  const manualBusy = availability?.stored_work_status === 'busy'
  const automaticBusy = busy && !manualBusy

  const subtitle = busy
    ? manualBusy
      ? "You've marked yourself as busy."
      : "You're currently working on a delivery."
    : online
      ? "You're online and ready to receive new requests."
      : "You're offline. Turn on availability to receive new requests."

  async function toggleManualBusy() {
    if (!availability) return
    const next = manualBusy ? 'available' : 'busy'
    try {
      await availabilityService.updateWorkStatus(next)
      void reload()
    } catch (failure) {
      console.error('Failed to toggle manual busy:', failure)
    }
  }

  const cityState = [data.profile?.profile?.city, data.profile?.profile?.state].filter(Boolean).join(', ')
  const radius = data.service?.service?.service_radius_km
  const radiusLabel =
    typeof radius === 'number' ? `Within ${radius} km` : online ? 'Location active' : 'Location inactive'
  const pendingOffers = offers.data?.total ?? 0
  const offerItems = offers.data?.items ?? []
  const liveLocation = availability?.location ?? null
  const liveLocationPoint =
    online && liveLocation?.is_fresh ? validPoint(liveLocation.latitude, liveLocation.longitude) : null
  const serviceBasePoint = validPoint(data.service?.service?.base_latitude, data.service?.service?.base_longitude)
  const idlePoint = liveLocationPoint ?? serviceBasePoint
  const idleSource: 'live' | 'service' | null = liveLocationPoint ? 'live' : serviceBasePoint ? 'service' : null
  const serviceApproved = data.service?.service?.approval_status === 'approved'

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-104px)] lg:min-h-[660px] 2xl:h-[calc(100vh-134px)] 2xl:gap-4">
      {error && (
        <p role="status" className="shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          Could not refresh right now — showing the last loaded data.
        </p>
      )}

      {!serviceApproved && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          <p className="min-w-0 flex-1 leading-5">
            {!data.service?.service
              ? 'Create your service so customers can find and book you.'
              : data.service.service.approval_status === 'pending'
                ? 'Your service is pending admin approval. Customers will see you once it is approved.'
                : 'Your service is not visible to customers right now. Review it and resubmit.'}
          </p>
          <Link
            to={data.service?.service ? '/partner/service' : '/partner/service/new'}
            className="inline-flex shrink-0 items-center rounded-lg bg-[#F25C05] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#DC5200]"
          >
            {data.service?.service ? 'Open service' : 'Create service'}
          </Link>
        </div>
      )}

      <section
        aria-labelledby="partner_dashboard_greeting"
        className="relative shrink-0 overflow-hidden rounded-2xl border border-orange-100/80 bg-[#FFF8F1] shadow-[0_4px_24px_rgba(242,92,5,0.06)]"
      >
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-[#FFE4CC]/70 blur-2xl" />
        <div className="relative flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 2xl:px-7 2xl:py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="relative shrink-0">
              <PartnerAvatar
                name={user.full_name}
                hasPhoto={data.profile?.profile ? data.profile.profile.has_profile_photo : false}
                className="h-14 w-14 bg-[#FFE4CC] text-base font-extrabold text-[#C2410C] ring-4 ring-white 2xl:h-16 2xl:w-16 2xl:text-lg"
              >
                {initialsOf(user.full_name)}
              </PartnerAvatar>
              {data.profile?.profile && (
                <span
                  title="Approved partner"
                  className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-white"
                >
                  <CustomerIcon name="check" className="h-3 w-3" />
                </span>
              )}
            </span>
            <div className="min-w-0">
              <h1
                id="partner_dashboard_greeting"
                className="truncate text-xl font-extrabold leading-tight tracking-tight text-slate-900 2xl:text-[28px]"
              >
                {greetingForNow()}, <span className="text-[#C2410C]">{firstNameOf(user.full_name)}!</span>
              </h1>
              <p className="truncate text-xs text-slate-600 2xl:text-sm">{subtitle}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-semibold text-slate-700 2xl:text-xs">
                <span className="inline-flex items-center gap-1">
                  <CustomerIcon name="pin" className="h-3.5 w-3.5 text-[#C2410C]" />
                  {cityState || 'Location not set'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CustomerIcon name="navigation" className="h-3.5 w-3.5 text-[#C2410C]" />
                  {radiusLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {online && (
              <button
                type="button"
                onClick={toggleManualBusy}
                disabled={automaticBusy}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-4 ${
                  manualBusy
                    ? 'border-amber-200 bg-amber-50 text-amber-800 focus:ring-amber-100'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 focus:ring-emerald-100'
                } ${automaticBusy ? 'cursor-not-allowed opacity-70' : 'hover:scale-[1.02]'}`}
              >
                <span className={`h-2 w-2 rounded-full ${manualBusy ? 'bg-amber-500' : 'animate-pulse bg-emerald-500'}`} />
                {manualBusy ? 'Mark as Ready' : automaticBusy ? 'Job in progress' : 'Switch to Busy'}
              </button>
            )}
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${
                busy
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : online
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-600'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${busy ? 'bg-amber-500' : online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {busy ? 'Working' : online ? 'Online' : 'Offline'}
            </span>
            <button
              type="button"
              onClick={clickHeaderAvailabilityToggle}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-4 py-2 text-xs font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              {online ? 'Go Offline' : 'Go Online'}
            </button>
          </div>
        </div>
      </section>

      <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon="orders"
          label="Pending Offers"
          value={pendingOffers}
          note={pendingOffers === 0 ? 'No new requests right now' : 'New requests waiting for reply'}
          tone="orange"
          to="/partner/offers"
        />
        <StatCard
          icon="truck"
          label="Active Deliveries"
          value={data.activeTotal}
          note={data.activeTotal === 0 ? 'Nothing in progress' : 'Currently in progress'}
          tone="emerald"
        />
        <StatCard icon="check" label="Completed" value={data.completedTotal} note="Successfully delivered" tone="amber" />
        <StatCard icon="box" label="Total Jobs" value={data.totalJobs} note="All assigned jobs" tone="violet" />
      </div>

      <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_320px] 2xl:gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <CurrentDeliveryCard
          summary={data.activeSummary}
          detail={data.activeDetail}
          idlePoint={idlePoint}
          idleSource={idleSource}
        />
        <ServiceStatusCard service={data.service} />
      </div>

      <div className="grid gap-3 lg:h-[178px] lg:shrink-0 lg:grid-cols-3 xl:h-[195px] 2xl:h-[235px] 2xl:gap-4">
        <AvailableJobsCard
          offers={offerItems}
          loading={offers.loading}
          error={offers.error}
          reloadOffers={offers.reload}
        />
        <RecentJobsCard items={data.completedItems} />
        <EarningsCard items={data.completedItems} completedTotal={data.completedTotal} totalJobs={data.totalJobs} />
      </div>
    </div>
  )
}

export default PartnerDashboardPage
