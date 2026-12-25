import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import ChatPanel from '../../components/delivery/ChatPanel'
import DeliveryStatusBadge from '../../components/delivery/DeliveryStatusBadge'
import DeliveryMap from '../../components/maps/DeliveryMap'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import {
  customerService,
  deliveryService,
  partnerJobService,
} from '../../services/deliveryService'
import type { DeliveryDetail, NearbyPartner } from '../../types/delivery'
import {
  EVENT_LABELS,
  TERMINAL_STATUSES,
  deliveryErrorMessage,
  describeTiming,
  formatDateTime,
  formatMoney,
  googleMapsDirectionsUrl,
} from '../../utils/deliveryPresentation'
import {
  MAX_RADIUS_KM,
  MIN_RADIUS_KM,
  parseRadiusKm,
} from '../../utils/deliveryValidation'

type DetailTone = 'customer' | 'partner'

const TONES: Record<
  DetailTone,
  {
    primary: string
    secondary: string
    danger: string
    input: string
    card: string
    link: string
    eyebrow: string
    iconChip: string
    softPanel: string
    notice: string
    checkbox: string
    heading: string
  }
> = {
  customer: {
    primary:
      'rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60',
    secondary:
      'rounded-xl border border-orange-200 bg-white px-4 py-2.5 text-sm font-bold text-[#9A3412] transition hover:bg-[#FFF7ED] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60',
    danger:
      'rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-60',
    input:
      'rounded-xl border border-orange-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15',
    card: 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)]',
    link: 'text-sm font-bold text-[#C2410C] hover:underline',
    eyebrow: 'text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]',
    iconChip: 'bg-[#FFF1E4] text-[#F25C05]',
    softPanel: 'border-orange-100 bg-[#FFF9F4]',
    notice: 'rounded-xl border border-orange-100 bg-[#FFF8F1] px-4 py-3 text-sm text-[#9A3412]',
    checkbox: 'accent-[#F25C05]',
    heading: 'text-base font-extrabold text-slate-900',
  },
  partner: {
    primary:
      'rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60',
    secondary:
      'rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60',
    danger:
      'rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-60',
    input:
      'rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200',
    card: 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm',
    link: 'text-sm font-semibold text-indigo-700 hover:underline',
    eyebrow: 'text-xs font-medium text-slate-500',
    iconChip: 'bg-indigo-50 text-indigo-700',
    softPanel: 'border-slate-200 bg-slate-50',
    notice: 'rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-800',
    checkbox: 'accent-indigo-700',
    heading: 'font-semibold text-slate-900',
  },
}

function Card({
  title,
  children,
  tone = 'partner',
}: {
  title: string
  children: ReactNode
  tone?: DetailTone
}) {
  const ui = TONES[tone]
  return (
    <section className={ui.card}>
      <h2 className={ui.heading}>{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{value}</dd>
    </div>
  )
}

function countdownLabel(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

function Countdown({
  expiresAt,
  prefix,
  expiredLabel,
}: {
  expiresAt: string
  prefix: string
  expiredLabel: string
}) {
  const [now, setNow] = useState(() => Date.now())
  const target = new Date(expiresAt).getTime()

  useEffect(() => {
    if (Number.isNaN(target) || target <= Date.now()) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [target])

  if (Number.isNaN(target)) return <>{formatDateTime(expiresAt)}</>
  const diff = target - now
  if (diff <= 0) {
    return (
      <>
        {expiredLabel} · {formatDateTime(expiresAt)}
      </>
    )
  }
  return (
    <>
      {prefix}
      <span className="font-semibold tabular-nums">{countdownLabel(diff)}</span> ·{' '}
      {formatDateTime(expiresAt)}
    </>
  )
}

function UpdatedIndicator({
  lastUpdated,
  refreshing,
  onRefresh,
}: {
  lastUpdated: number | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [])

  let label = 'Loading…'
  if (refreshing) {
    label = 'Refreshing…'
  } else if (lastUpdated !== null) {
    const seconds = Math.max(0, Math.round((now - lastUpdated) / 1000))
    if (seconds < 10) label = 'Updated just now'
    else if (seconds < 60) label = `Updated ${seconds}s ago`
    else label = `Updated ${Math.floor(seconds / 60)}m ago`
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <span role="status" className="tabular-nums">
        {label}
      </span>
      <span aria-hidden="true">·</span>
      <span>Auto-refreshes every few seconds</span>
      <button
        type="button"
        disabled={refreshing}
        onClick={onRefresh}
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  )
}

interface ActionsProps {
  delivery: DeliveryDetail
  run: (action: () => Promise<unknown>, successMessage?: string) => Promise<boolean>
  busy: boolean
  tone: DetailTone
}

function PriceActions({ delivery, run, busy, tone }: ActionsProps) {
  const [amount, setAmount] = useState('')
  const ui = TONES[tone]
  const can = (name: string) => delivery.allowed_actions.includes(name)
  if (delivery.status !== 'reserved') return null
  const waiting = !can('confirm_price') && !can('propose_price')

  function propose(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await deliveryService.proposePrice(delivery.id, amount.trim())
      setAmount('')
    }, 'Counter-offer sent.')
  }

  return (
    <Card tone={tone} title="Agree on the delivery charge">
      <p className="text-sm text-slate-600">
        Current offer: <strong>{formatMoney(delivery.current_price)}</strong> (proposed by{' '}
        {delivery.last_proposed_by === delivery.viewer_role ? 'you' : 'the other party'}).
        {delivery.pricing_mode === 'fixed' && ' This is a fixed price: accept it or withdraw.'}
        {delivery.pricing_mode === 'negotiable' &&
          ` Round ${delivery.negotiation_rounds} of ${delivery.max_negotiation_rounds} counter-offers used.`}
      </p>
      {delivery.reservation_expires_at && (
        <p className="mt-1 text-xs text-slate-500">
          <Countdown
            expiresAt={delivery.reservation_expires_at}
            prefix="Reservation lapses in "
            expiredLabel="Reservation lapsed"
          />
        </p>
      )}
      {waiting && <p className="mt-3 text-sm text-slate-500">Waiting for the other party to respond…</p>}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {can('confirm_price') && (
          <button
            type="button"
            disabled={busy}
            className={ui.primary}
            onClick={() => void run(() => deliveryService.confirm(delivery.id), 'Price accepted and delivery confirmed.')}
          >
            Accept {formatMoney(delivery.current_price)} and confirm
          </button>
        )}
        {can('propose_price') && (
          <form onSubmit={propose} className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-slate-600">
              Counter-offer (Rs)
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="e.g. 150"
                className={`${ui.input} mt-1 block w-32`}
              />
            </label>
            <button type="submit" disabled={busy || !amount.trim()} className={ui.secondary}>
              Send counter-offer
            </button>
          </form>
        )}
      </div>
      {delivery.price_history.length > 0 && (
        <ol className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {delivery.price_history.map((item) => (
            <li key={item.id}>
              {item.proposer_role === delivery.viewer_role ? 'You' : 'Other party'} proposed{' '}
              {formatMoney(item.amount)} · {formatDateTime(item.created_at)}
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

function ExecutionActions({ delivery, run, busy, tone }: ActionsProps) {
  const [code, setCode] = useState('')
  const [reason, setReason] = useState('')
  const ui = TONES[tone]
  const can = (name: string) => delivery.allowed_actions.includes(name)
  const isCustomer = delivery.viewer_role === 'customer'

  if (isCustomer && delivery.pickup_code && ['confirmed', 'picked_up'].includes(delivery.status)) {
    return (
      <Card tone={tone} title="Handover codes">
        <p className="text-sm text-slate-600">
          Give each code to the partner in person only at that step. Never share them in chat.
        </p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className={`rounded-xl border p-3.5 ${ui.softPanel}`}>
            <dt className="text-xs font-semibold text-slate-600">
              Pickup code (give when the partner collects the item)
            </dt>
            <dd className="mt-1 font-mono text-xl tracking-widest text-slate-900">
              {delivery.pickup_code}
            </dd>
          </div>
          <div className={`rounded-xl border p-3.5 ${ui.softPanel}`}>
            <dt className="text-xs font-semibold text-slate-600">
              Delivery code (give when you receive the item)
            </dt>
            <dd className="mt-1 font-mono text-xl tracking-widest text-slate-900">
              {delivery.delivery_code}
            </dd>
          </div>
        </dl>
      </Card>
    )
  }
  if (!isCustomer && (can('verify_pickup') || can('complete'))) {
    const pickup = can('verify_pickup')
    return (
      <Card tone={tone} title={pickup ? 'Pickup verification' : 'Delivery verification'}>
        <p className="text-sm text-slate-600">
          {pickup
            ? 'Ask the customer for the 6-digit pickup code when you collect the item.'
            : 'Ask the customer for the 6-digit delivery code when you hand over the item.'}
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              await (pickup
                ? partnerJobService.pickup(delivery.id, code)
                : partnerJobService.complete(delivery.id, code))
              setCode('')
            }, pickup ? 'Pickup verified.' : 'Delivery completed.')
          }}
        >
          <label className="text-xs font-medium text-slate-600">
            6-digit code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="off"
              className={`${ui.input} mt-1 block w-36 font-mono tracking-widest`}
            />
          </label>
          <button type="submit" disabled={busy || code.length !== 6} className={ui.primary}>
            {pickup ? 'Confirm pickup' : 'Complete delivery'}
          </button>
        </form>
        {can('report_failure') && (
          <form
            className="mt-5 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                await partnerJobService.fail(delivery.id, reason.trim())
              }, 'Failed delivery reported.')
            }}
          >
            <label className="min-w-[14rem] flex-1 text-xs font-medium text-slate-600">
              Could not deliver? Say why
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                className={`${ui.input} mt-1 block w-full`}
              />
            </label>
            <button type="submit" disabled={busy || reason.trim().length < 3} className={ui.danger}>
              Report failed delivery
            </button>
          </form>
        )}
      </Card>
    )
  }
  return null
}

function InvitePartners({ delivery, run, busy, tone }: ActionsProps) {
  const [nearby, setNearby] = useState<NearbyPartner[] | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [loadError, setLoadError] = useState('')
  const [radius, setRadius] = useState('10')
  const ui = TONES[tone]
  const radiusCheck = parseRadiusKm(radius)
  const canInvite = delivery.allowed_actions.includes('add_offers')
  const offers = delivery.offers ?? []

  async function loadNearby() {
    if (radiusCheck.value === null) return
    setLoadError('')
    try {
      if (delivery.pickup_latitude === undefined || delivery.pickup_longitude === undefined) return
      const result = await customerService.nearbyPartners(
        delivery.pickup_latitude,
        delivery.pickup_longitude,
        radiusCheck.value,
      )
      const alreadyOffered = new Set(offers.map((offer) => offer.partner_id))
      setNearby(result.partners.filter((partner) => !alreadyOffered.has(partner.partner_id)))
      setSelected([])
    } catch (failure) {
      setLoadError(deliveryErrorMessage(getApiError(failure).message))
    }
  }

  function broadcast() {
    const radiusValue = radiusCheck.value
    if (radiusValue === null) return
    void run(
      () => customerService.broadcast(delivery.id, radiusValue),
      'Request broadcast to nearby partners.',
    )
  }

  if (!canInvite && offers.length === 0) return null

  return (
    <section aria-labelledby="find-partner-title">
      <h3 id="find-partner-title" className="text-sm font-semibold text-slate-900">
        Find more partners
      </h3>

      {offers.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Offers sent ({offers.length})
          </p>
          <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
            {offers.map((offer) => (
              <li key={offer.id} className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-900">{offer.partner_name}</span>
                {offer.distance_km !== null && (
                  <span className="text-xs text-slate-500">· {offer.distance_km} km</span>
                )}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  {offer.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canInvite && (
        <>
          <p className="mt-3 text-sm text-slate-600">
            Nobody has accepted yet. Invite specific online partners or broadcast to the nearest available
            ones.
          </p>
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <div>
              <label className="text-xs font-semibold text-slate-600">
                Radius (km)
                <input
                  type="number"
                  min={MIN_RADIUS_KM}
                  max={MAX_RADIUS_KM}
                  step={0.1}
                  value={radius}
                  onChange={(e) => setRadius(e.target.value)}
                  aria-invalid={radiusCheck.value === null}
                  className={`${ui.input} mt-1 block w-24`}
                />
              </label>
              {radiusCheck.error && (
                <p role="alert" className="mt-1 text-xs text-rose-700">
                  {radiusCheck.error}
                </p>
              )}
            </div>
            <button
              type="button"
              className={ui.secondary}
              disabled={busy || radiusCheck.value === null}
              onClick={() => void loadNearby()}
            >
              Show nearby partners
            </button>
            <button
              type="button"
              className={ui.primary}
              disabled={busy || radiusCheck.value === null}
              onClick={broadcast}
            >
              Broadcast to nearest
            </button>
          </div>
          {loadError && (
            <p role="alert" className="mt-2 text-xs text-rose-700">
              {loadError}
            </p>
          )}
          {nearby && nearby.length === 0 && (
            <p className="mt-3 text-sm text-slate-500">No other partners are online nearby.</p>
          )}
          {nearby && nearby.length > 0 && (
            <div className="mt-3">
              <ul className="space-y-1">
                {nearby.map((partner) => (
                  <li key={partner.partner_id}>
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={selected.includes(partner.partner_id)}
                        className={ui.checkbox}
                        onChange={(e) =>
                          setSelected((cur) =>
                            e.target.checked
                              ? [...cur, partner.partner_id].slice(0, 5)
                              : cur.filter((id) => id !== partner.partner_id),
                          )
                        }
                      />
                      {partner.display_name} · {partner.distance_km} km away
                    </label>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className={`${ui.primary} mt-3`}
                disabled={busy || selected.length === 0}
                onClick={() =>
                  void run(
                    () => customerService.addOffers(delivery.id, selected),
                    'Invites sent to selected partners.',
                  )
                }
              >
                Invite {selected.length} selected
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function validLocationPoint(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): { latitude: number; longitude: number } | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

function DeliveryLocationsCard({
  delivery,
  tone,
}: {
  delivery: DeliveryDetail
  tone: DetailTone
}) {
  const pickup = validLocationPoint(delivery.pickup_latitude, delivery.pickup_longitude)
  const drop = validLocationPoint(delivery.drop_latitude, delivery.drop_longitude)
  const isPartner = delivery.viewer_role === 'partner'

  return (
    <Card tone={tone} title="Pickup and drop-off map">
      <div className="space-y-4">
        <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
          <div className="rounded-xl bg-[#FFF7ED] px-3.5 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#C2410C]">Pickup</p>
            <p className="mt-0.5 break-words text-slate-800">{delivery.pickup_address}</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-3.5 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Drop-off</p>
            <p className="mt-0.5 break-words text-slate-800">{delivery.drop_address}</p>
          </div>
        </div>

        {pickup || drop ? (
          <DeliveryMap
            pickup={pickup ?? { latitude: null, longitude: null }}
            drop={drop}
            className="h-72 sm:h-80"
          />
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 bg-[#F9FAFB] px-4 py-4 text-sm leading-6 text-slate-600">
            Map coordinates are not available for this delivery. Use the addresses above to coordinate
            pickup and drop-off.
          </p>
        )}

        {isPartner && (pickup || drop) && (
          <div className="flex flex-wrap gap-3">
            {pickup && (
              <a
                href={googleMapsDirectionsUrl(pickup.latitude, pickup.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#EA580C] focus:outline-none focus:ring-4 focus:ring-orange-200"
              >
                Navigate to pickup
                <span aria-hidden="true">↗</span>
              </a>
            )}
            {drop && (
              <a
                href={googleMapsDirectionsUrl(drop.latitude, drop.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-[#F97316] bg-white px-4 py-2.5 text-sm font-semibold text-[#C2410C] hover:bg-[#FFF7ED] focus:outline-none focus:ring-4 focus:ring-orange-200"
              >
                Navigate to drop-off
                <span aria-hidden="true">↗</span>
              </a>
            )}
          </div>
        )}

        {isPartner && pickup && !drop && (
          <p className="text-xs leading-5 text-slate-500">
            Drop-off map coordinates are not available for this delivery. Use the drop-off address above.
          </p>
        )}
      </div>
    </Card>
  )
}

function DeliveryDetailPage() {
  const params = useParams()
  const location = useLocation()
  const routeIsCustomer = location.pathname.startsWith('/customer')
  const requestId = Number(params.requestId)
  const valid = Number.isInteger(requestId) && requestId > 0
  const { data, error, loading, refreshing, lastUpdated, reload } = usePolling(
    () => (valid ? deliveryService.get(requestId) : Promise.reject(new Error('request_not_found'))),
    8000,
    [requestId],
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [confirmAction, setConfirmAction] = useState<'release' | 'withdraw' | 'cancel' | null>(null)
  const [confirmError, setConfirmError] = useState('')

  async function run(action: () => Promise<unknown>, successText = 'Action completed.') {
    if (busy) return false
    setBusy(true)
    setActionError('')
    setSuccessMessage('')
    try {
      await action()
      reload()
      setSuccessMessage(successText)
      return true
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reload()
      return false
    } finally {
      setBusy(false)
    }
  }

  const loadingTone: DetailTone = routeIsCustomer ? 'customer' : 'partner'
  if (loading && !data) return <LoadingCard tone={loadingTone} label="Loading delivery…" />
  if (error && !data) {
    return (
      <ErrorCard
        tone={loadingTone}
        message={deliveryErrorMessage(error)}
        onRetry={reload}
      />
    )
  }
  if (!data) return null

  const deliveryId = data.id
  const can = (name: string) => data.allowed_actions.includes(name)
  const isCustomer = data.viewer_role === 'customer'
  const tone: DetailTone = isCustomer ? 'customer' : 'partner'
  const ui = TONES[tone]
  const listPath = isCustomer ? '/customer/requests' : '/partner/deliveries'
  const chatActive = can('send_message')
  const showChat = Boolean(data.counterpart)
  const actionProps = { delivery: data, run, busy, tone }
  const showInviteSection =
    isCustomer &&
    data.status === 'open' &&
    (can('add_offers') || (data.offers?.length ?? 0) > 0)
  const showDestructive = can('release_partner') || can('withdraw') || can('cancel')
  const showMoreOptions = showInviteSection || showDestructive
  const confirmCopy =
    confirmAction === 'release'
      ? {
          title: 'Release this partner?',
          description: 'The request will reopen so other nearby partners can accept it.',
          confirmLabel: 'Release partner',
        }
      : confirmAction === 'withdraw'
        ? {
            title: 'Withdraw from this delivery?',
            description: 'This releases the request back to the customer. You will no longer be assigned to it.',
            confirmLabel: 'Withdraw',
          }
        : confirmAction === 'cancel'
          ? {
              title: 'Cancel this delivery request?',
              description: 'This closes the request. If a partner was assigned, they will be released.',
              confirmLabel: 'Cancel request',
            }
          : null

  function openConfirm(action: 'release' | 'withdraw' | 'cancel') {
    setActionError('')
    setSuccessMessage('')
    setConfirmError('')
    if (action === 'cancel') setCancelReason('')
    setConfirmAction(action)
  }

  function closeConfirm() {
    if (busy) return
    setConfirmAction(null)
    setConfirmError('')
  }

  async function performConfirmedAction() {
    if (busy || !confirmAction) return
    const action = confirmAction
    setBusy(true)
    setConfirmError('')
    setSuccessMessage('')
    try {
      if (action === 'release') await customerService.releasePartner(deliveryId)
      else if (action === 'withdraw') await partnerJobService.withdraw(deliveryId)
      else await customerService.cancel(deliveryId, cancelReason.trim())
      reload()
      if (action === 'cancel') setCancelReason('')
      setConfirmAction(null)
      setSuccessMessage(
        action === 'release'
          ? 'Partner released. The request is open again.'
          : action === 'withdraw'
            ? 'You withdrew from this delivery.'
            : 'Request cancelled.',
      )
    } catch (failure) {
      setConfirmError(deliveryErrorMessage(getApiError(failure).message))
      reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={listPath} className={ui.link}>
          ← {isCustomer ? 'Back to My Orders' : 'Back to deliveries'}
        </Link>
        <UpdatedIndicator lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={reload} />
      </div>

      <section className={ui.card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${ui.iconChip}`}>
              <CustomerIcon name="box" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className={ui.eyebrow}>
                {isCustomer ? `Order #DP${data.id}` : `Delivery #${data.id}`}
              </p>
              <h1 className="mt-1 break-words text-xl font-extrabold tracking-tight text-slate-900">
                {data.product_description}
              </h1>
            </div>
          </div>
          <DeliveryStatusBadge status={data.status} />
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Pickup" value={data.pickup_address} />
          <Field label="Drop-off" value={data.drop_address} />
          <Field label="When" value={describeTiming(data.timing)} />
          <Field
            label="Pricing"
            value={`${data.pricing_mode === 'fixed' ? 'Fixed' : 'Negotiable'} · started at ${formatMoney(data.initial_price)}`}
          />
          <Field
            label={data.agreed_price ? 'Agreed delivery charge' : 'Current offer'}
            value={
              <span className="font-bold text-slate-900">
                {formatMoney(data.agreed_price ?? data.current_price)}
              </span>
            }
          />
          <Field
            label={isCustomer ? 'Partner' : 'Customer'}
            value={data.counterpart?.name ?? 'Not assigned yet'}
          />
          {data.product_notes && <Field label="Notes" value={data.product_notes} />}
          {data.cancel_reason && <Field label="Cancellation reason" value={data.cancel_reason} />}
          {data.failure_reason && <Field label="Failure reason" value={data.failure_reason} />}
        </dl>
      </section>

      {error && (
        <ErrorCard tone={tone} message={deliveryErrorMessage(error)} onRetry={reload} />
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {actionError}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {successMessage}
        </div>
      )}

      {data.status === 'open' && (
        <Card tone={tone} title={isCustomer ? 'Waiting for a partner' : 'Open request'}>
          <p className="text-sm text-slate-600">
            {isCustomer
              ? 'Your request is open to nearby online partners. You can invite more partners or change scope from More options.'
              : 'This request is still open.'}
          </p>
          <p className={`mt-3 ${ui.notice}`}>
            <Countdown
              expiresAt={data.expires_at}
              prefix="Expires in "
              expiredLabel="Expired"
            />
          </p>
        </Card>
      )}

      <PriceActions {...actionProps} />
      <ExecutionActions {...actionProps} />
      <DeliveryLocationsCard delivery={data} tone={tone} />

      {showMoreOptions && (
        <details className={ui.card}>
          <summary className="cursor-pointer list-none rounded-lg text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500">
            More options <span aria-hidden="true">▾</span>
          </summary>
          <div className="mt-4 space-y-5">
            {showInviteSection && <InvitePartners {...actionProps} />}
            {showDestructive && (
              <div
                className={`flex flex-wrap gap-3 ${
                  showInviteSection ? 'border-t border-slate-100 pt-4' : ''
                }`}
              >
                {can('release_partner') && (
                  <button
                    type="button"
                    disabled={busy}
                    className={ui.secondary}
                    onClick={() => openConfirm('release')}
                  >
                    Release partner
                  </button>
                )}
                {can('withdraw') && (
                  <button
                    type="button"
                    disabled={busy}
                    className={ui.secondary}
                    onClick={() => openConfirm('withdraw')}
                  >
                    Withdraw from delivery
                  </button>
                )}
                {can('cancel') && (
                  <button
                    type="button"
                    disabled={busy}
                    className={ui.danger}
                    onClick={() => openConfirm('cancel')}
                  >
                    Cancel request
                  </button>
                )}
              </div>
            )}
          </div>
        </details>
      )}

      {showChat && <ChatPanel requestId={data.id} canSend={chatActive} tone={tone} />}

      {confirmCopy && (
        <ConfirmDialog
          open
          title={confirmCopy.title}
          description={confirmCopy.description}
          confirmLabel={confirmCopy.confirmLabel}
          busy={busy}
          error={confirmError}
          confirmClassName={confirmAction === 'cancel' ? ui.danger : ui.primary}
          reason={
            confirmAction === 'cancel'
              ? {
                  label: 'Reason (optional)',
                  value: cancelReason,
                  onChange: setCancelReason,
                  placeholder: 'Tell us why this request is being cancelled.',
                  maxLength: 500,
                }
              : undefined
          }
          onConfirm={() => void performConfirmedAction()}
          onClose={closeConfirm}
        />
      )}

      <Card tone={tone} title="Timeline">
        <ol className="space-y-2.5 text-sm text-slate-700">
          {data.events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-semibold text-slate-900">
                {EVENT_LABELS[event.event_type] ?? event.event_type}
              </span>
              {typeof event.details.amount === 'string' && (
                <span>{formatMoney(event.details.amount)}</span>
              )}
              {typeof event.details.reason === 'string' && (
                <span className="text-slate-500">“{event.details.reason}”</span>
              )}
              <span className="text-xs text-slate-500">{formatDateTime(event.created_at)}</span>
            </li>
          ))}
        </ol>
        {TERMINAL_STATUSES.includes(data.status) && (
          <p className="mt-3 text-xs text-slate-500">
            This delivery is closed. Create a new request for a different item.
          </p>
        )}
      </Card>
    </div>
  )
}

export default DeliveryDetailPage
