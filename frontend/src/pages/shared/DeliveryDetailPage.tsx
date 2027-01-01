import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import ChatPanel from '../../components/delivery/ChatPanel'
import { Card, Countdown, Field, TONES, UpdatedIndicator } from '../../components/delivery/detailUi'
import type { DetailTone } from '../../components/delivery/detailUi'
import DeliveryStatusBadge from '../../components/delivery/DeliveryStatusBadge'
import { PartnerProfileCard } from '../../components/delivery/PartnerPublicProfile'
import QuoteRequestDetail from '../../components/delivery/QuoteRequestDetail'
import RequestAttachmentGallery from '../../components/delivery/RequestAttachmentGallery'
import { ReportProblemPanel, ReviewPanel } from '../../components/delivery/RequestFeedback'
import ResponsesPanel from '../../components/delivery/ResponsesPanel'
import SendToPartners from '../../components/delivery/SendToPartners'
import ServicePartnerPicker from '../../components/delivery/ServicePartnerPicker'
import DeliveryMap from '../../components/maps/DeliveryMap'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import {
  customerService,
  deliveryService,
  partnerJobService,
} from '../../services/deliveryService'
import type { DeliveryDetail } from '../../types/delivery'
import {
  EVENT_LABELS,
  TERMINAL_STATUSES,
  deliveryErrorMessage,
  describeTiming,
  formatDateTime,
  formatMoney,
  googleMapsDirectionsUrl,
} from '../../utils/deliveryPresentation'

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
        <ol className="mt-4 space-y-1 border-t border-[#F3ECE5] pt-3 text-xs text-slate-600">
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
            className="mt-5 flex flex-wrap items-end gap-2 border-t border-[#F3ECE5] pt-4"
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
          <div className="rounded-xl bg-[#FAF7F3] px-3.5 py-3">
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
          <p className="rounded-xl border border-dashed border-[#EFE5DA] bg-[#FAF7F3] px-4 py-4 text-sm leading-6 text-slate-600">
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
                className="inline-flex items-center gap-2 rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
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
                className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#C2410C] hover:bg-[#FFF8F1] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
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
  const [chosenThread, setChosenThread] = useState<number | undefined>(undefined)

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
  if (data.engagement_mode === 'quote') {
    return <QuoteRequestDetail data={data} reload={reload} lastUpdated={lastUpdated} refreshing={refreshing} />
  }

  const deliveryId = data.id
  const confirmActionName =
    confirmAction === 'release' ? 'release_partner' : confirmAction === 'withdraw' ? 'withdraw' : 'cancel'
  const reasonRequired =
    confirmAction !== null && data.action_requirements?.[confirmActionName] === 'reason_required'
  const can = (name: string) => data.allowed_actions.includes(name)
  const isCustomer = data.viewer_role === 'customer'
  const tone: DetailTone = isCustomer ? 'customer' : 'partner'
  const ui = TONES[tone]
  const listPath = isCustomer ? '/customer/requests' : '/partner/deliveries'
  const chatActive = can('send_message')
  const showChat = Boolean(data.counterpart)
  const actionProps = { delivery: data, run, busy, tone }
  const showDestructive = can('release_partner') || can('withdraw') || can('cancel')
  const showMoreOptions = showDestructive
  // Before a Partner is connected, the Customer can message Partners who accepted (requests sent to several Partners).
  const threadPartners = (data.offers ?? []).filter((o) => o.status === 'interested' || o.status === 'standby')
  const preSelectionThread =
    isCustomer && !data.counterpart ? chosenThread ?? threadPartners[0]?.partner_id : undefined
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
    setCancelReason('')
    setConfirmAction(action)
  }

  function closeConfirm() {
    if (busy) return
    setConfirmAction(null)
    setConfirmError('')
  }

  async function performConfirmedAction() {
    if (busy || !confirmAction) return
    if (reasonRequired && !cancelReason.trim()) {
      setConfirmError(deliveryErrorMessage('reason_required'))
      return
    }
    const action = confirmAction
    setBusy(true)
    setConfirmError('')
    setSuccessMessage('')
    try {
      if (action === 'release') await customerService.releasePartner(deliveryId, cancelReason.trim())
      else if (action === 'withdraw') await partnerJobService.withdraw(deliveryId, cancelReason.trim())
      else await customerService.cancel(deliveryId, cancelReason.trim())
      reload()
      setCancelReason('')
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
        <RequestAttachmentGallery requestId={data.id} attachments={data.attachments ?? []} />
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Pickup" value={data.pickup_address} />
          <Field label="Drop-off" value={data.drop_address} />
          {data.service_name && <Field label="Selected service" value={data.service_name} />}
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
        <p className={ui.notice}>
          <Countdown expiresAt={data.expires_at} prefix="Request open for " expiredLabel="Expired" />
        </p>
      )}

      {isCustomer && data.counterpart && (
        <PartnerProfileCard
          partnerId={data.counterpart.id}
          name={data.counterpart.name}
          card={data.partner_service ?? null}
          tone={tone}
        />
      )}

      {isCustomer && data.service_key ? (
        data.status === 'open' && (
          <ServicePartnerPicker
            delivery={data}
            tone={tone}
            busy={busy}
            onSelect={(partner) =>
              run(
                () => customerService.selectServicePartner(deliveryId, partner.partner_id),
                `Request sent to ${partner.display_name}. Waiting for their reply.`,
              )
            }
          />
        )
      ) : (
        <>
          {isCustomer && (
            <ResponsesPanel
              delivery={data}
              tone={tone}
              busy={busy}
              activeThread={preSelectionThread}
              onSelect={(offer) =>
                void run(() => customerService.selectPartner(deliveryId, offer.id), `${offer.partner_name} confirmed. Agree on the price next.`)
              }
              onRemove={(offer) =>
                void run(() => customerService.removeOffer(deliveryId, offer.id), `${offer.partner_name} removed from this request.`)
              }
              onMessage={(partnerId) => setChosenThread(partnerId)}
            />
          )}
          {isCustomer && data.status === 'open' && <SendToPartners delivery={data} tone={tone} onSent={reload} />}
        </>
      )}

      <PriceActions {...actionProps} />
      <ExecutionActions {...actionProps} />
      <DeliveryLocationsCard delivery={data} tone={tone} />
      <ReviewPanel delivery={data} tone={tone} run={run} busy={busy} />

      {showMoreOptions && (
        <details className={ui.card}>
          <summary className="cursor-pointer list-none rounded-lg text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30">
            More options <span aria-hidden="true">▾</span>
          </summary>
          <div className="mt-4 space-y-5">
            {showDestructive && (
              <div className="flex flex-wrap gap-3">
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
      {preSelectionThread !== undefined && (
        <ChatPanel
          key={preSelectionThread}
          requestId={data.id}
          partnerId={preSelectionThread}
          canSend
          tone={tone}
          title="Messages with a partner who accepted"
          hint="Clarify details before confirming a partner. Contact details are not shared."
          closedLabel="Messaging is closed for this conversation."
        />
      )}
      <ReportProblemPanel delivery={data} tone={tone} />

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
            confirmAction === 'cancel' || reasonRequired
              ? {
                  label: reasonRequired ? 'Reason (required, shared on the timeline)' : 'Reason (optional)',
                  value: cancelReason,
                  onChange: setCancelReason,
                  placeholder: 'Explain briefly why.',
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
