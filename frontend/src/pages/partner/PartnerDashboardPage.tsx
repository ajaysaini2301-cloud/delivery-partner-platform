import { useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import { RiderIllustration } from '../../components/customer/CustomerArt'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import type { CustomerIconName } from '../../components/customer/CustomerIcons'
import DeliveryMap from '../../components/maps/DeliveryMap'
import { ErrorCard } from '../../components/partner/Feedback'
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

type StatTone = 'orange' | 'amber' | 'emerald' | 'rose'

const STAT_TONES: Record<StatTone, string> = {
  orange: 'bg-[#FFF1E4] text-[#F25C05]',
  amber: 'bg-amber-50 text-amber-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  rose: 'bg-rose-50 text-rose-500',
}

function StatCard({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: CustomerIconName
  label: string
  value: number
  note: string
  tone: StatTone
}) {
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
          <li key={`${step.label}-${index}`} className="relative flex gap-3 pb-5 last:pb-0 2xl:gap-3.5 2xl:pb-6">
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
    const idleBadge =
      idleSource === 'live'
        ? 'Live location'
        : idleSource === 'service'
          ? 'Service base'
          : 'India overview'
    const idleHint =
      idleSource === 'live'
        ? 'Showing your live location while no delivery is active.'
        : idleSource === 'service'
          ? 'Showing your service base location while no delivery is active.'
          : 'No active delivery — your live location or service base will appear here.'
    return (
      <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Current Delivery</h2>
            <span className="inline-flex items-center rounded-full bg-stone-100 px-2.5 py-1 text-[10.5px] font-bold text-stone-500 2xl:text-[11.5px]">
              No active delivery
            </span>
          </div>
          <Link
            to="/partner/offers"
            className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
          >
            Find Available Jobs
            <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4">
          <div className="relative">
            <DeliveryMap
              pickup={idlePoint ?? {}}
              className="h-[235px] w-full 2xl:h-[255px]"
              pickupLetter={idleSource === 'service' ? 'B' : 'L'}
              pickupTitle={idleSource === 'service' ? 'Service base location' : 'Your live location'}
              emptyHint={idleHint}
              ariaLabel="Partner location map"
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-slate-700 shadow 2xl:text-[11px]">
              {idleBadge}
            </span>
            {idlePoint && (
              <a
                href={googleMapsDirectionsUrl(idlePoint.latitude, idlePoint.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[10.5px] font-bold text-[#C2410C] shadow-sm ring-1 ring-orange-100 transition hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:text-[11px]"
              >
                <CustomerIcon name="navigation" className="h-3.5 w-3.5" />
                Open in Maps
              </a>
            )}
          </div>
          <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-6 text-center 2xl:py-8">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm 2xl:h-14 2xl:w-14">
              <CustomerIcon name="truck" className="h-5 w-5 2xl:h-6 2xl:w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 2xl:text-base">No active deliveries right now</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500 2xl:text-sm 2xl:leading-6">
                New jobs will appear here once you accept a request. Stay online to receive matching work.
              </p>
            </div>
            <Link
              to="/partner/offers"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F25C05] px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
            >
              <CustomerIcon name="orders" className="h-4 w-4" />
              View Available Jobs
            </Link>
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
  const price = formatMoney(
    detail?.agreed_price ?? detail?.current_price ?? summary.agreed_price ?? summary.current_price,
  )

  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Current Delivery</h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold 2xl:text-[11.5px] ${meta.className}`}
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
            {meta.label}
          </span>
        </div>
        <Link
          to={`/partner/deliveries/${summary.id}`}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          View Details
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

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
            <p className="font-display text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">
              #DP{summary.id}
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-500 2xl:text-[13px]" title={requestTitle(summary)}>
              {requestTitle(summary)}
            </p>
          </div>
        </div>
        <p className="font-display text-lg font-extrabold text-slate-900 2xl:text-xl">{price}</p>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,150px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,155px)_minmax(0,1fr)_minmax(0,190px)] 2xl:grid-cols-[minmax(0,170px)_minmax(0,1fr)_minmax(0,215px)]">
        <DeliveryTimeline steps={steps} />

        <div className="min-w-0">
          <div className="relative">
            <DeliveryMap
              pickup={pickup ?? {}}
              drop={drop}
              className="h-[235px] w-full 2xl:h-[255px]"
              pickupLetter={isService ? 'W' : 'P'}
              pickupTitle={isService ? 'Work location' : 'Pickup point'}
              emptyHint={
                detail
                  ? 'Map coordinates are not available for this order yet.'
                  : 'Loading route map…'
              }
              ariaLabel={isService ? 'Service work location map' : 'Delivery route map'}
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-slate-700 shadow 2xl:text-[11px]">
              {pickup ? (isService ? 'Work location' : 'Live route') : 'Map overview'}
            </span>
          </div>
        </div>

        <aside className="rounded-2xl border border-[#F1E8DF] bg-[#FFFCF8] p-4 lg:col-span-2 xl:col-span-1">
          <div className="space-y-3">
            <LocationRow
              tone="pickup"
              label={isService ? 'Service Address' : 'Pickup'}
              address={pickupAddress}
            />
            <LocationRow
              tone="drop"
              label={isService ? 'Location' : 'Drop'}
              address={dropAddress}
            />
          </div>

          <div className="mt-4 flex items-center gap-2.5 border-t border-[#F3ECE5] pt-3.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#F5EFE9] text-stone-500">
              <CustomerIcon name="clock" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Last Updated</p>
              <p className="mt-0.5 text-[11.5px] font-semibold text-slate-700 2xl:text-xs">
                {formatOrderTime(detail?.updated_at ?? summary.updated_at)}
              </p>
            </div>
          </div>

          {mapDestination && (
            <a
              href={googleMapsDirectionsUrl(mapDestination.latitude, mapDestination.longitude)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#F25C05]/40 bg-white text-xs font-bold text-[#C2410C] transition hover:bg-[#FFF4E8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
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
    <section className="flex h-full flex-col rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">New Available Jobs</h2>
        <Link
          to="/partner/offers"
          className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          View All
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {actionError && (
        <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-4 text-rose-700">
          {actionError}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-4 text-emerald-800">
          {notice}
        </p>
      )}

      {loading && offers.length === 0 ? (
        <div className="mt-4 space-y-4">
          {[0, 1, 2].map((key) => (
            <div key={key} className="flex animate-pulse items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#EDE5DD]" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-20 rounded bg-[#EDE5DD]" />
                <div className="h-2.5 w-32 rounded bg-[#F3ECE5]" />
              </div>
              <div className="h-8 w-16 rounded-lg bg-[#EDE5DD]" />
            </div>
          ))}
        </div>
      ) : error && offers.length === 0 ? (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-3 text-[11px] leading-4 text-rose-700">
          <p>{deliveryErrorMessage(error)}</p>
          <button
            type="button"
            onClick={reloadOffers}
            className="mt-2 font-bold underline focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            Try again
          </button>
        </div>
      ) : offers.length === 0 ? (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-10 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#F25C05] shadow-sm">
            <CustomerIcon name="orders" className="h-5 w-5" />
          </span>
          <p className="mt-3 text-xs font-bold text-slate-800 2xl:text-sm">No new jobs right now</p>
          <p className="mt-1 max-w-[220px] text-[10.5px] leading-4 text-slate-500 2xl:text-xs 2xl:leading-5">
            Stay online with an active service to receive matching requests.
          </p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-[#F3ECE5]">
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
            return (
              <li key={offer.offer_id} className="flex items-center gap-3 py-3.5 2xl:py-4">
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl 2xl:h-11 2xl:w-11 ${
                    isService ? 'bg-amber-50 text-amber-600' : 'bg-[#FFF1E4] text-[#F25C05]'
                  }`}
                >
                  <CustomerIcon name={isService ? 'wrench' : 'box'} className="h-4 w-4 2xl:h-5 2xl:w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold text-slate-900 2xl:text-sm">#DP{offer.request_id}</p>
                  <p
                    className="mt-0.5 truncate text-[11px] font-medium text-slate-500 2xl:text-xs"
                    title={subtitle}
                  >
                    {subtitle}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="text-xs font-extrabold text-slate-900 2xl:text-sm">{priceLabel}</p>
                  {isService ? (
                    <Link
                      to={`/partner/offers/${offer.offer_id}`}
                      className="inline-flex h-8 items-center rounded-lg bg-[#F25C05] px-3 text-[10.5px] font-bold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-9 2xl:text-[11px]"
                    >
                      Respond
                    </Link>
                  ) : waiting ? (
                    <Link
                      to={`/partner/offers/${offer.offer_id}`}
                      className="inline-flex h-8 items-center rounded-lg border border-[#EADFD4] bg-white px-3 text-[10.5px] font-bold text-slate-700 shadow-sm transition hover:border-orange-200 hover:bg-[#FFF8F1] hover:text-[#C2410C] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 2xl:h-9 2xl:text-[11px]"
                    >
                      Open
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void accept(offer)}
                      className="inline-flex h-8 items-center rounded-lg bg-[#F25C05] px-3 text-[10.5px] font-bold text-white shadow-sm transition hover:bg-[#DC5200] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-60 2xl:h-9 2xl:text-[11px]"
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
    </section>
  )
}

function JobsOverviewCard({ completed, total }: { completed: number; total: number }) {
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0
  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Jobs Overview</h2>
        <span className="font-display text-sm font-extrabold text-slate-900 2xl:text-base">{percent}%</span>
      </div>

      <div className="mt-4 flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FFF1E4] text-[#F25C05]">
          <CustomerIcon name="check" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900">Completion progress</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {total > 0 ? `${completed} of ${total} jobs completed` : 'Complete jobs to see your progress'}
          </p>
        </div>
      </div>

      <div
        className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#F4EEE8]"
        role="progressbar"
        aria-label="Jobs completed"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className="h-full rounded-full bg-linear-to-r from-[#F25C05] to-[#FF8A3D] transition-[width] duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-slate-500">
        <span>Completed</span>
        <span>
          {completed} / {total}
        </span>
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

function EarningsCard({ items, completedTotal }: { items: DeliverySummary[]; completedTotal: number }) {
  const now = Date.now()
  const DAY = 24 * 60 * 60 * 1000
  let week = 0
  let month = 0
  let total = 0
  for (const job of items) {
    const amount = jobAmount(job)
    const age = now - new Date(job.updated_at).getTime()
    total += amount
    if (age <= 30 * DAY) month += amount
    if (age <= 7 * DAY) week += amount
  }
  const average = items.length > 0 ? total / items.length : 0
  const partial = completedTotal > items.length

  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <CustomerIcon name="wallet" className="h-4 w-4" />
        </span>
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Earnings</h2>
      </div>
      <p className="font-display mt-4 text-[30px] font-extrabold leading-none tracking-tight text-slate-900">
        {rupees(month)}
      </p>
      <p className="mt-1 text-[11px] font-medium text-slate-500">Last 30 days</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#F3ECE5] pt-4 text-xs">
        <div>
          <dt className="font-semibold text-slate-500">Last 7 days</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-slate-900">{rupees(week)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-slate-500">Average per job</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-slate-900">{items.length ? rupees(average) : '-'}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[10.5px] leading-4 text-slate-400">
        Based on agreed prices of your {partial ? `latest ${items.length}` : items.length} completed
        {items.length === 1 ? ' job' : ' jobs'}. Platform payments and commission are not enabled yet.
      </p>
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

  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">My Service</h2>
        <Link
          to={current ? '/partner/service' : '/partner/service/new'}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          {current ? 'Manage' : 'Create'}
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      {!current ? (
        <p className="mt-3 rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-3 py-4 text-xs leading-5 text-slate-600">
          You have not created a service yet. Customers can only find you once your service is approved.
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-slate-900" title={current.service_name}>
                {current.service_name}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">{current.service_mode_label}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-bold ${
                (SERVICE_STATUS[current.approval_status] ?? SERVICE_STATUS.pending).className
              }`}
            >
              {(SERVICE_STATUS[current.approval_status] ?? SERVICE_STATUS.pending).label}
            </span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#F3ECE5] pt-4 text-xs">
            <div>
              <dt className="font-semibold text-slate-500">Price</dt>
              <dd className="mt-0.5 font-extrabold text-slate-900">
                {current.price_amount
                  ? `Rs ${current.price_amount}${current.price_unit ? ` ${current.price_unit.replace('per_', '/ ')}` : ''}`
                  : 'Negotiable'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Rating</dt>
              <dd className="mt-0.5 inline-flex items-center gap-1 font-extrabold text-slate-900">
                <CustomerIcon name="star" className="h-3.5 w-3.5 text-amber-500" />
                {rating !== null ? `${rating.toFixed(1)} (${ratingCount})` : 'No reviews yet'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Service area</dt>
              <dd className="mt-0.5 font-extrabold text-slate-900">{current.service_radius_km} km</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Accepting work</dt>
              <dd className={`mt-0.5 font-extrabold ${current.accepting_work ? 'text-emerald-700' : 'text-amber-700'}`}>
                {current.accepting_work ? 'Yes' : 'Paused'}
              </dd>
            </div>
          </dl>
          {current.approval_status !== 'approved' && (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] leading-4 text-amber-800">
              {current.approval_status === 'pending'
                ? 'Your service is waiting for admin approval. You will not appear in customer search until it is approved.'
                : current.review_reason
                  ? `Not visible to customers: ${current.review_reason}`
                  : 'Your service is not visible to customers. Open Manage to see why.'}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function RecentJobsCard({ items }: { items: DeliverySummary[] }) {
  const recent = items.slice(0, 5)
  return (
    <section className="rounded-2xl border border-[#F1E8DF] bg-white p-4 shadow-[0_4px_20px_rgba(120,72,30,0.05)] 2xl:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900 2xl:text-xl">Recent Completed Jobs</h2>
        <Link
          to="/partner/deliveries"
          className="inline-flex items-center gap-1 text-xs font-bold text-[#F25C05] hover:text-[#C2410C] hover:underline 2xl:text-sm"
        >
          View All
          <CustomerIcon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>
      {recent.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-8 text-center text-xs text-slate-500">
          Completed jobs will show up here with their earnings.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-[#F3ECE5]">
          {recent.map((job) => (
            <li key={job.id}>
              <Link
                to={`/partner/deliveries/${job.id}`}
                className="flex items-center gap-3 rounded-lg py-3 transition hover:bg-[#FFFCF8] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                  <CustomerIcon name="check" className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-extrabold text-slate-900 2xl:text-sm">#DP{job.id}</span>
                  <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500 2xl:text-xs">
                    {requestTitle(job)} · {formatOrderTime(job.updated_at)}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-extrabold text-slate-900 2xl:text-sm">
                  {formatMoney(job.agreed_price ?? job.current_price)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-label="Loading partner dashboard">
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
        <div className="h-[440px] rounded-2xl border border-[#F1E8DF] bg-white p-5 2xl:p-6">
          <div className="h-6 w-44 rounded bg-[#EDE5DD]" />
          <div className="mt-5 h-16 rounded-xl bg-[#F5EFE9]" />
          <div className="mt-5 grid gap-5 lg:grid-cols-[150px_minmax(0,1fr)]">
            <div className="space-y-4">
              {[0, 1, 2, 3].map((key) => (
                <div key={key} className="h-9 rounded-lg bg-[#F5EFE9]" />
              ))}
            </div>
            <div className="h-[235px] rounded-2xl bg-[#F5EFE9]" />
          </div>
        </div>
        <div className="space-y-5">
          <div className="h-[280px] rounded-2xl border border-[#F1E8DF] bg-white p-5 2xl:p-6">
            <div className="h-6 w-40 rounded bg-[#EDE5DD]" />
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
          <div className="h-[140px] rounded-2xl border border-[#F1E8DF] bg-white p-5 2xl:p-6">
            <div className="h-5 w-32 rounded bg-[#EDE5DD]" />
            <div className="mt-5 h-2.5 w-full rounded-full bg-[#EDE5DD]" />
          </div>
        </div>
      </div>
    </div>
  )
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

  const cityState = [data.profile?.profile?.city, data.profile?.profile?.state]
    .filter(Boolean)
    .join(', ')
  const radius = data.service?.service?.service_radius_km
  const radiusLabel =
    typeof radius === 'number'
      ? `Within ${radius} km`
      : online
        ? 'Location active'
        : 'Location inactive'
  const pendingOffers = offers.data?.total ?? 0
  const offerItems = offers.data?.items ?? []
  const liveLocation = availability?.location ?? null
  const liveLocationPoint =
    online && liveLocation?.is_fresh
      ? validPoint(liveLocation.latitude, liveLocation.longitude)
      : null
  const serviceBasePoint = validPoint(
    data.service?.service?.base_latitude,
    data.service?.service?.base_longitude,
  )
  const idlePoint = liveLocationPoint ?? serviceBasePoint
  const idleSource: 'live' | 'service' | null = liveLocationPoint
    ? 'live'
    : serviceBasePoint
      ? 'service'
      : null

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
        aria-labelledby="partner_dashboard_greeting"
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
        <div className="relative flex flex-col gap-4 px-5 py-5 sm:px-7 sm:py-6 lg:flex-row lg:items-center lg:justify-between 2xl:px-9 2xl:py-7">
          <div className="min-w-0">
            <h1
              id="partner_dashboard_greeting"
              className="text-[24px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[28px] 2xl:text-[34px]"
            >
              {greetingForNow()}, <span className="text-[#F25C05]">{firstNameOf(user.full_name)}!</span>
              <CustomerIcon
                name="wave"
                className="ml-1.5 inline-block h-5 w-5 align-[-3px] text-[#F25C05] 2xl:ml-2 2xl:h-7 2xl:w-7"
              />
            </h1>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm 2xl:mt-2 2xl:text-[15px] 2xl:leading-6">
              {subtitle}
            </p>

            {online && (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={toggleManualBusy}
                  disabled={automaticBusy}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition focus:outline-none focus:ring-4 ${
                    manualBusy
                      ? 'border-amber-200 bg-amber-50 text-amber-800 focus:ring-amber-100'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 focus:ring-emerald-100'
                  } ${automaticBusy ? 'cursor-not-allowed opacity-70' : 'hover:scale-[1.02] active:scale-[0.98]'}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${manualBusy ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`}
                  />
                  {manualBusy ? 'Mark as Ready' : 'Available for work'}
                  {automaticBusy && <span className="ml-1 font-normal opacity-70">(Job in progress)</span>}
                </button>
                {!manualBusy && !automaticBusy && (
                  <button
                    type="button"
                    onClick={toggleManualBusy}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 hover:underline focus:outline-none"
                  >
                    Switch to Busy
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2.5 text-[11px] font-semibold text-slate-700 2xl:mt-5 2xl:gap-3.5 2xl:text-xs">
              <span className="inline-flex items-center gap-1.5">
                <CustomerIcon name="pin" className="h-4 w-4 text-[#F25C05]" />
                {cityState || 'Location not set'}
              </span>
              <span aria-hidden="true" className="h-4 w-px bg-orange-200" />
              <span className="inline-flex items-center gap-1.5">
                <CustomerIcon name="navigation" className="h-4 w-4 text-[#F25C05]" />
                {radiusLabel}
              </span>
            </div>
          </div>

          <RiderIllustration className="hidden h-auto w-[230px] shrink-0 xl:block 2xl:w-[290px]" />
        </div>
      </section>

      {(!data.service?.service || data.service.service.approval_status !== 'approved') && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 2xl:text-sm"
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
            className="inline-flex shrink-0 items-center rounded-lg bg-[#F25C05] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
          >
            {data.service?.service ? 'Open service' : 'Create service'}
          </Link>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-4">
        <StatCard
          icon="orders"
          label="Pending Offers"
          value={pendingOffers}
          note={pendingOffers === 0 ? 'No new requests right now' : 'New requests waiting for reply'}
          tone="orange"
        />
        <StatCard
          icon="truck"
          label="Active Deliveries"
          value={data.activeTotal}
          note={data.activeTotal === 0 ? 'Nothing in progress' : 'Currently in progress'}
          tone="amber"
        />
        <StatCard
          icon="check"
          label="Completed"
          value={data.completedTotal}
          note="Successfully delivered"
          tone="emerald"
        />
        <StatCard
          icon="box"
          label="Total Jobs"
          value={data.totalJobs}
          note="All assigned jobs"
          tone="amber"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <CurrentDeliveryCard
            summary={data.activeSummary}
            detail={data.activeDetail}
            idlePoint={idlePoint}
            idleSource={idleSource}
          />
          <div className="mt-5">
            <RecentJobsCard items={data.completedItems} />
          </div>
        </div>
        <aside className="min-w-0 space-y-5">
          <AvailableJobsCard
            offers={offerItems}
            loading={offers.loading}
            error={offers.error}
            reloadOffers={offers.reload}
          />
          <ServiceStatusCard service={data.service} />
          <EarningsCard items={data.completedItems} completedTotal={data.completedTotal} />
          <JobsOverviewCard completed={data.completedTotal} total={data.totalJobs} />
        </aside>
      </div>
    </div>
  )
}

export default PartnerDashboardPage
