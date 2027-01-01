import { useState } from 'react'
import type { DeliveryDetail, DeliveryOfferSummary } from '../../types/delivery'
import { OFFER_STATUS_LABELS, formatMoney } from '../../utils/deliveryPresentation'
import {
  PartnerAvatar,
  PartnerProfileDetails,
  PartnerProfileSummary,
  PartnerVerificationBadges,
} from './PartnerPublicProfile'
import { Card, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

function ResponseCard({
  offer,
  tone,
  canSelect,
  canRemove,
  busy,
  activeThread,
  onSelect,
  onRemove,
  onMessage,
}: {
  offer: DeliveryOfferSummary
  tone: DetailTone
  canSelect: boolean
  canRemove: boolean
  busy: boolean
  activeThread?: number
  onSelect: () => void
  onRemove?: () => void
  onMessage?: () => void
}) {
  const ui = TONES[tone]
  const [showProfile, setShowProfile] = useState(false)
  const messaging = Boolean(onMessage) && (offer.status === 'interested' || offer.status === 'standby')
  const canConfirm = canSelect && (offer.status === 'interested' || offer.status === 'pending')
  return (
    <li className="rounded-2xl border border-[#F1E8DF] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <PartnerAvatar
            partnerId={offer.partner_id}
            name={offer.partner_name}
            hasPhoto={offer.partner?.has_profile_photo}
            size="sm"
          />
          <div>
            <p className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
              {offer.partner_name}
              <PartnerVerificationBadges card={offer.partner} />
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {OFFER_STATUS_LABELS[offer.status] ?? offer.status}
              {offer.distance_km !== null && ` · ${offer.distance_km} km away`}
            </p>
          </div>
        </div>
        {offer.quote_amount && <p className="text-lg font-extrabold text-slate-900">{formatMoney(offer.quote_amount)}</p>}
      </div>
      <PartnerProfileSummary card={offer.partner} />
      {offer.partner && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={showProfile}
            onClick={() => setShowProfile((current) => !current)}
            className="rounded-md text-xs font-bold text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
          >
            {showProfile ? 'Hide profile' : 'View profile'}
          </button>
          {showProfile && (
            <div className="mt-2 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] p-3">
              <PartnerProfileDetails card={offer.partner} />
            </div>
          )}
        </div>
      )}
      {offer.message && <p className="mt-2 whitespace-pre-wrap rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-3 py-2 text-sm text-slate-700">“{offer.message}”</p>}
      {(messaging || canConfirm || canRemove) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canConfirm && (
            <button type="button" disabled={busy} className={ui.primary} onClick={onSelect}>
              Confirm {offer.partner_name}
            </button>
          )}
          {canRemove && onRemove && (
            <button type="button" disabled={busy} className={ui.secondary} onClick={onRemove}>
              Remove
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
  onRemove,
  onMessage,
}: {
  delivery: DeliveryDetail
  tone: DetailTone
  busy: boolean
  activeThread?: number
  onSelect: (offer: DeliveryOfferSummary) => void
  onRemove: (offer: DeliveryOfferSummary) => void
  onMessage?: (partnerId: number) => void
}) {
  const offers = delivery.offers ?? []
  const shown = offers.filter((o) => ['interested', 'standby', 'pending'].includes(o.status))
  if (shown.length === 0 || !['open', 'reserved'].includes(delivery.status)) return null
  const accepted = offers.filter((o) => o.status === 'interested').length
  const waiting = offers.filter((o) => o.status === 'pending').length
  const canSelect = delivery.allowed_actions.includes('select_partner')
  return (
    <Card tone={tone} title={`Partner replies (${accepted} accepted · ${waiting} waiting)`}>
      {canSelect && (
        <p className="mb-3 text-sm text-slate-600">
          Compare the partners who accepted or are still waiting and confirm one. Confirming starts the price
          agreement; others wait on standby. You can remove a partner who has not replied yet.
        </p>
      )}
      <ul className="space-y-3">
        {shown.map((offer) => (
          <ResponseCard
            key={offer.id}
            offer={offer}
            tone={tone}
            canSelect={canSelect}
            canRemove={canSelect && offer.status === 'pending'}
            busy={busy}
            activeThread={activeThread}
            onSelect={() => onSelect(offer)}
            onRemove={canSelect && offer.status === 'pending' ? () => onRemove(offer) : undefined}
            onMessage={onMessage ? () => onMessage(offer.partner_id) : undefined}
          />
        ))}
      </ul>
    </Card>
  )
}

export default ResponsesPanel
