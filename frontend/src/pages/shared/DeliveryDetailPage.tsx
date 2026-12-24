import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getApiError } from '../../api'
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

const buttonPrimary =
  'rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60'
const buttonSecondary =
  'rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60'
const buttonDanger =
  'rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-60'
const inputClass =
  'rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200'

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{value}</dd>
    </div>
  )
}

interface ActionsProps {
  delivery: DeliveryDetail
  run: (action: () => Promise<unknown>) => Promise<void>
  busy: boolean
}

function PriceActions({ delivery, run, busy }: ActionsProps) {
  const [amount, setAmount] = useState('')
  const can = (name: string) => delivery.allowed_actions.includes(name)
  if (delivery.status !== 'reserved') return null
  const waiting = !can('confirm_price') && !can('propose_price')

  function propose(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await deliveryService.proposePrice(delivery.id, amount.trim())
      setAmount('')
    })
  }

  return (
    <Card title="Agree on the delivery charge">
      <p className="text-sm text-slate-600">
        Current offer: <strong>{formatMoney(delivery.current_price)}</strong> (proposed by{' '}
        {delivery.last_proposed_by === delivery.viewer_role ? 'you' : 'the other party'}).
        {delivery.pricing_mode === 'fixed' && ' This is a fixed price: accept it or withdraw.'}
        {delivery.pricing_mode === 'negotiable' &&
          ` Round ${delivery.negotiation_rounds} of ${delivery.max_negotiation_rounds} counter-offers used.`}
      </p>
      {delivery.reservation_expires_at && (
        <p className="mt-1 text-xs text-slate-500">
          The reservation lapses at {formatDateTime(delivery.reservation_expires_at)} if not confirmed.
        </p>
      )}
      {waiting && <p className="mt-3 text-sm text-slate-500">Waiting for the other party to respond…</p>}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {can('confirm_price') && (
          <button type="button" disabled={busy} className={buttonPrimary}
            onClick={() => void run(() => deliveryService.confirm(delivery.id))}>
            Accept {formatMoney(delivery.current_price)} and confirm
          </button>
        )}
        {can('propose_price') && (
          <form onSubmit={propose} className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-slate-600">
              Counter-offer (Rs)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
                placeholder="e.g. 150" className={`${inputClass} mt-1 block w-32`} />
            </label>
            <button type="submit" disabled={busy || !amount.trim()} className={buttonSecondary}>Send counter-offer</button>
          </form>
        )}
      </div>
      {delivery.price_history.length > 0 && (
        <ol className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {delivery.price_history.map((item) => (
            <li key={item.id}>
              {item.proposer_role === delivery.viewer_role ? 'You' : 'Other party'} proposed {formatMoney(item.amount)} ·{' '}
              {formatDateTime(item.created_at)}
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

function ExecutionActions({ delivery, run, busy }: ActionsProps) {
  const [code, setCode] = useState('')
  const [reason, setReason] = useState('')
  const can = (name: string) => delivery.allowed_actions.includes(name)
  const isCustomer = delivery.viewer_role === 'customer'

  if (isCustomer && delivery.pickup_code && ['confirmed', 'picked_up'].includes(delivery.status)) {
    return (
      <Card title="Handover codes">
        <p className="text-sm text-slate-600">
          Give each code to the partner in person only at that step. Never share them in chat.
        </p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Pickup code (give when the partner collects the item)"
            value={<span className="font-mono text-lg tracking-widest">{delivery.pickup_code}</span>} />
          <Field label="Delivery code (give when you receive the item)"
            value={<span className="font-mono text-lg tracking-widest">{delivery.delivery_code}</span>} />
        </dl>
      </Card>
    )
  }
  if (!isCustomer && (can('verify_pickup') || can('complete'))) {
    const pickup = can('verify_pickup')
    return (
      <Card title={pickup ? 'Pickup verification' : 'Delivery verification'}>
        <p className="text-sm text-slate-600">
          {pickup
            ? 'Ask the customer for the 6-digit pickup code when you collect the item.'
            : 'Ask the customer for the 6-digit delivery code when you hand over the item.'}
        </p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            await (pickup ? partnerJobService.pickup(delivery.id, code) : partnerJobService.complete(delivery.id, code))
            setCode('')
          })
        }}>
          <label className="text-xs font-medium text-slate-600">
            6-digit code
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="off" className={`${inputClass} mt-1 block w-36 font-mono tracking-widest`} />
          </label>
          <button type="submit" disabled={busy || code.length !== 6} className={buttonPrimary}>
            {pickup ? 'Confirm pickup' : 'Complete delivery'}
          </button>
        </form>
        {can('report_failure') && (
          <form className="mt-5 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4" onSubmit={(event) => {
            event.preventDefault()
            void run(async () => { await partnerJobService.fail(delivery.id, reason.trim()) })
          }}>
            <label className="min-w-[14rem] flex-1 text-xs font-medium text-slate-600">
              Could not deliver? Say why
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500}
                className={`${inputClass} mt-1 block w-full`} />
            </label>
            <button type="submit" disabled={busy || reason.trim().length < 3} className={buttonDanger}>Report failed delivery</button>
          </form>
        )}
      </Card>
    )
  }
  return null
}

function InvitePartners({ delivery, run, busy }: ActionsProps) {
  const [nearby, setNearby] = useState<NearbyPartner[] | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [loadError, setLoadError] = useState('')
  const [radius, setRadius] = useState(10)

  async function loadNearby() {
    setLoadError('')
    try {
      if (delivery.pickup_latitude === undefined || delivery.pickup_longitude === undefined) return
      const result = await customerService.nearbyPartners(delivery.pickup_latitude, delivery.pickup_longitude, radius)
      const alreadyOffered = new Set((delivery.offers ?? []).map((offer) => offer.partner_id))
      setNearby(result.partners.filter((partner) => !alreadyOffered.has(partner.partner_id)))
      setSelected([])
    } catch (failure) {
      setLoadError(deliveryErrorMessage(getApiError(failure).message))
    }
  }

  return (
    <Card title="Find more partners">
      <p className="text-sm text-slate-600">
        Nobody has accepted yet. Invite specific online partners or broadcast to the nearest available ones.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium text-slate-600">
          Radius (km)
          <input type="number" min={1} max={50} value={radius} onChange={(e) => setRadius(Number(e.target.value))}
            className={`${inputClass} mt-1 block w-24`} />
        </label>
        <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void loadNearby()}>Show nearby partners</button>
        <button type="button" className={buttonPrimary} disabled={busy}
          onClick={() => void run(() => customerService.broadcast(delivery.id, radius))}>Broadcast to nearest</button>
      </div>
      {loadError && <p role="alert" className="mt-2 text-xs text-rose-700">{loadError}</p>}
      {nearby && nearby.length === 0 && <p className="mt-3 text-sm text-slate-500">No other partners are online nearby.</p>}
      {nearby && nearby.length > 0 && (
        <div className="mt-3">
          <ul className="space-y-1">
            {nearby.map((partner) => (
              <li key={partner.partner_id}>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={selected.includes(partner.partner_id)}
                    onChange={(e) => setSelected((cur) => e.target.checked
                      ? [...cur, partner.partner_id].slice(0, 5) : cur.filter((id) => id !== partner.partner_id))} />
                  {partner.display_name} · {partner.distance_km} km away
                </label>
              </li>
            ))}
          </ul>
          <button type="button" className={`${buttonPrimary} mt-3`} disabled={busy || selected.length === 0}
            onClick={() => void run(() => customerService.addOffers(delivery.id, selected))}>
            Invite {selected.length} selected
          </button>
        </div>
      )}
    </Card>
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

function DeliveryLocationsCard({ delivery }: { delivery: DeliveryDetail }) {
  const pickup = validLocationPoint(delivery.pickup_latitude, delivery.pickup_longitude)
  const drop = validLocationPoint(delivery.drop_latitude, delivery.drop_longitude)
  const isPartner = delivery.viewer_role === 'partner'

  return (
    <Card title="Pickup and drop-off map">
      <div className="space-y-4">
        <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
          <div className="rounded-xl bg-[#FFF7ED] px-3 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#C2410C]">Pickup</p>
            <p className="mt-0.5 break-words text-slate-800">{delivery.pickup_address}</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-3 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Drop-off</p>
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
            Map coordinates are not available for this delivery. Use the addresses above to coordinate pickup and drop-off.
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
  const requestId = Number(params.requestId)
  const valid = Number.isInteger(requestId) && requestId > 0
  const { data, error, loading, reload } = usePolling(
    () => (valid ? deliveryService.get(requestId) : Promise.reject(new Error('request_not_found'))),
    8000,
    [requestId],
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [cancelReason, setCancelReason] = useState('')

  async function run(action: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await action()
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reload()
    } finally {
      setBusy(false)
    }
  }

  if (loading && !data) return <LoadingCard label="Loading delivery…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
  if (!data) return null

  const can = (name: string) => data.allowed_actions.includes(name)
  const isCustomer = data.viewer_role === 'customer'
  const listPath = isCustomer ? '/customer/requests' : '/partner/deliveries'
  const chatActive = can('send_message')
  const showChat = Boolean(data.counterpart)
  const actionProps = { delivery: data, run, busy }

  return (
    <div className="space-y-5">
      <Link to={listPath} className="text-sm font-semibold text-indigo-700 hover:underline">← Back to deliveries</Link>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Delivery #{data.id}</p>
            <h1 className="mt-1 text-xl font-semibold text-slate-900">{data.product_description}</h1>
          </div>
          <DeliveryStatusBadge status={data.status} />
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Pickup" value={data.pickup_address} />
          <Field label="Drop-off" value={data.drop_address} />
          <Field label="When" value={describeTiming(data.timing)} />
          <Field label="Pricing" value={`${data.pricing_mode === 'fixed' ? 'Fixed' : 'Negotiable'} · started at ${formatMoney(data.initial_price)}`} />
          <Field label={data.agreed_price ? 'Agreed delivery charge' : 'Current offer'} value={formatMoney(data.agreed_price ?? data.current_price)} />
          <Field label={isCustomer ? 'Partner' : 'Customer'} value={data.counterpart?.name ?? 'Not assigned yet'} />
          {data.product_notes && <Field label="Notes" value={data.product_notes} />}
          {data.cancel_reason && <Field label="Cancellation reason" value={data.cancel_reason} />}
          {data.failure_reason && <Field label="Failure reason" value={data.failure_reason} />}
        </dl>
        {data.status === 'open' && (
          <p className="mt-4 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-800">
            {isCustomer ? 'Waiting for a partner to accept.' : 'Open request.'} Expires {formatDateTime(data.expires_at)}.
          </p>
        )}
      </section>

      <DeliveryLocationsCard delivery={data} />

      {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}

      {isCustomer && data.status === 'open' && data.offers && data.offers.length > 0 && (
        <Card title="Offers sent">
          <ul className="space-y-1 text-sm text-slate-700">
            {data.offers.map((offer) => (
              <li key={offer.id}>
                {offer.partner_name}{offer.distance_km !== null ? ` · ${offer.distance_km} km` : ''} — {offer.status}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {isCustomer && can('add_offers') && <InvitePartners {...actionProps} />}
      <PriceActions {...actionProps} />
      <ExecutionActions {...actionProps} />

      {showChat && <ChatPanel requestId={data.id} canSend={chatActive} />}

      <div className="flex flex-wrap gap-3">
        {can('release_partner') && (
          <button type="button" disabled={busy} className={buttonSecondary}
            onClick={() => window.confirm('Release this partner and reopen the request?') && void run(() => customerService.releasePartner(data.id))}>
            Release partner
          </button>
        )}
        {can('withdraw') && (
          <button type="button" disabled={busy} className={buttonSecondary}
            onClick={() => window.confirm('Withdraw from this delivery?') && void run(() => partnerJobService.withdraw(data.id))}>
            Withdraw from delivery
          </button>
        )}
      </div>

      {can('cancel') && (
        <Card title="Cancel this request">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[14rem] flex-1 text-xs font-medium text-slate-600">
              Reason (optional)
              <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={500}
                className={`${inputClass} mt-1 block w-full`} />
            </label>
            <button type="button" disabled={busy} className={buttonDanger}
              onClick={() => window.confirm('Cancel this delivery request?') && void run(() => customerService.cancel(data.id, cancelReason.trim()))}>
              Cancel request
            </button>
          </div>
        </Card>
      )}

      <Card title="Timeline">
        <ol className="space-y-2 text-sm text-slate-700">
          {data.events.map((event) => (
            <li key={event.id} className="flex flex-wrap gap-x-3">
              <span className="font-medium">{EVENT_LABELS[event.event_type] ?? event.event_type}</span>
              {typeof event.details.amount === 'string' && <span>{formatMoney(event.details.amount)}</span>}
              {typeof event.details.reason === 'string' && <span className="text-slate-500">“{event.details.reason}”</span>}
              <span className="text-xs text-slate-500">{formatDateTime(event.created_at)}</span>
            </li>
          ))}
        </ol>
        {TERMINAL_STATUSES.includes(data.status) && (
          <p className="mt-3 text-xs text-slate-500">This delivery is closed. Create a new request for a different item.</p>
        )}
      </Card>
    </div>
  )
}

export default DeliveryDetailPage
