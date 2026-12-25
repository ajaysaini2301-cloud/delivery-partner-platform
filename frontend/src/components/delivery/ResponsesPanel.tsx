import type { DeliveryDetail, DeliveryOfferSummary, PartnerCard } from '../../types/delivery'
import { OFFER_STATUS_LABELS, describePrice, formatMoney } from '../../utils/deliveryPresentation'
import { CustomerIcon } from '../customer/CustomerIcons'
import { Card, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

export function PartnerSummary({ card }: { card: PartnerCard | null }) {
  if (!card) return null
  return (
    <div className="mt-2 space-y-1 text-xs text-slate-600">
      {card.service_name && (
        <p>
          <span className="font-semibold text-slate-800">{card.service_name}</span> · {describePrice(card.price_amount, card.price_unit)}
        </p>
      )}
      {card.service_description && <p className="line-clamp-2">{card.service_description}</p>}
      <p>
        {card.experience_years !== null ? `${card.experience_years} yrs experience (self-declared)` : 'Experience not stated'} ·{' '}
        {card.rating_count > 0 ? `${card.rating_avg} ★ (${card.rating_count} reviews)` : 'No reviews yet'} · {card.completed_jobs} completed
        on the platform
        {card.working_hours && ` · ${card.working_hours}`}
        {card.capabilities.vehicle_type && ` · ${card.capabilities.vehicle_type.replace('_', '-')}`}
      </p>
    </div>
  )
}

function ResponseCard({
  offer,
  tone,
  canSelect,
  busy,
  activeThread,
  onSelect,
  onMessage,
}: {
  offer: DeliveryOfferSummary
  tone: DetailTone
  canSelect: boolean
  busy: boolean
  activeThread?: number
  onSelect: () => void
  onMessage?: () => void
}) {
  const ui = TONES[tone]
  const messaging = Boolean(onMessage) && (offer.status === 'interested' || offer.status === 'standby')
  return (
    <li className="rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-slate-900">
            {offer.partner_name}
            {offer.partner?.kyc_verified && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CustomerIcon name="check" className="h-3 w-3" /> KYC verified
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {OFFER_STATUS_LABELS[offer.status] ?? offer.status}
            {offer.distance_km !== null && ` · ${offer.distance_km} km away`}
          </p>
        </div>
        {offer.quote_amount && <p className="text-lg font-extrabold text-slate-900">{formatMoney(offer.quote_amount)}</p>}
      </div>
      <PartnerSummary card={offer.partner} />
      {offer.message && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">“{offer.message}”</p>}
      {(messaging || (canSelect && offer.status === 'interested')) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canSelect && offer.status === 'interested' && (
            <button type="button" disabled={busy} className={ui.primary} onClick={onSelect}>
              Confirm {offer.partner_name}
            </button>
          )}
          {messaging && onMessage && (
            <button type="button" className={ui.secondary} aria-pressed={activeThread === offer.partner_id} onClick={onMessage}>
              {activeThread === offer.partner_id ? 'Viewing messages' : 'Message'}
            </button>
          )}
        </div>
      )}
    </li>
  )
}

/** Partners who replied to the request: accepted (waiting for confirmation), on standby, or invited. */
function ResponsesPanel({
  delivery,
  tone,
  busy,
  activeThread,
  onSelect,
  onMessage,
}: {
  delivery: DeliveryDetail
  tone: DetailTone
  busy: boolean
  activeThread?: number
  onSelect: (offer: DeliveryOfferSummary) => void
  onMessage?: (partnerId: number) => void
}) {
  const offers = delivery.offers ?? []
  const shown = offers.filter((o) => ['interested', 'standby', 'pending', 'declined'].includes(o.status))
  if (shown.length === 0 || !['open', 'reserved'].includes(delivery.status)) return null
  const accepted = offers.filter((o) => o.status === 'interested').length
  const waiting = offers.filter((o) => o.status === 'pending').length
  const canSelect = delivery.allowed_actions.includes('select_partner')
  return (
    <Card tone={tone} title={`Partner replies (${accepted} accepted · ${waiting} waiting)`}>
      {canSelect && (
        <p className="mb-3 text-sm text-slate-600">
          Compare the partners who accepted and confirm one. Confirming starts the price agreement; others wait on standby.
        </p>
      )}
      <ul className="space-y-3">
        {shown.map((offer) => (
          <ResponseCard
            key={offer.id}
            offer={offer}
            tone={tone}
            canSelect={canSelect}
            busy={busy}
            activeThread={activeThread}
            onSelect={() => onSelect(offer)}
            onMessage={onMessage ? () => onMessage(offer.partner_id) : undefined}
          />
        ))}
      </ul>
    </Card>
  )
}

export default ResponsesPanel
