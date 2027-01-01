import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { partnerJobService } from '../../services/deliveryService'
import type { PartnerOffer } from '../../types/delivery'
import {
  OFFER_STATUS_LABELS,
  deliveryErrorMessage,
  describeTiming,
  formatDateTime,
  formatMoney,
  offerTitle,
} from '../../utils/deliveryPresentation'

const primary =
  'rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:opacity-60'
const secondary =
  'rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:opacity-60'

function acceptHint(offer: PartnerOffer): string {
  if (offer.source === 'service' && offer.service_name) {
    return offer.accept_behaviour === 'interest'
      ? `Service request for ${offer.service_name}, sent to all eligible partners offering it. If you accept, the customer confirms one partner.`
      : `Service request for ${offer.service_name}, sent to all eligible partners offering it. The first to accept is connected.`
  }
  if (offer.accept_behaviour === 'interest') return 'Sent to several partners: if you accept, the customer confirms one partner.'
  if (offer.assignment_mode === 'open') return 'Sent to nearby partners: the first to accept is connected.'
  return 'Sent only to you: accepting connects you with the customer.'
}

function PartnerOffersPage() {
  const navigate = useNavigate()
  const { data, error, loading, reload } = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    6000,
  )
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  async function act(offer: PartnerOffer, action: 'accept' | 'decline' | 'withdraw') {
    if (busyId !== null) return
    setBusyId(offer.offer_id)
    setActionError('')
    setNotice('')
    try {
      if (action === 'accept') {
        const result = await partnerJobService.accept(offer.offer_id)
        if ('status' in result) {
          navigate(`/partner/deliveries/${result.id}`)
          return
        }
        setNotice('Accepted. The customer will confirm one of the partners who accepted.')
      } else if (action === 'decline') {
        await partnerJobService.decline(offer.offer_id)
      } else {
        await partnerJobService.withdrawInterest(offer.offer_id)
      }
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reload()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Incoming requests</h1>
      <p className="mt-1 text-sm text-slate-600">
        Customers send requests that match your approved service. Accept the ones you can do; the price is agreed after you connect.
      </p>
      {actionError && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}
      {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</div>}
      <div className="mt-5 space-y-3">
        {loading && !data && <LoadingCard label="Loading requests…" />}
        {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
        {data && data.items.length === 0 && (
          <p className="rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-10 text-center text-sm text-slate-500">
            No requests right now. Keep your service approved and accepting work (and stay online for pickup &amp; drop). This page refreshes automatically.
          </p>
        )}
        {data?.items.map((offer) => {
          const onSite = offer.engagement_mode === 'quote'
          const waiting = offer.offer_status === 'interested' || offer.offer_status === 'standby'
          return (
            <article key={offer.offer_id} className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {offer.service_label}
                    {offer.service_name ? ` · ${offer.service_name}` : ''}
                  </p>
                  <h2 className="font-semibold text-slate-900">{offerTitle(offer)}</h2>
                </div>
                <div className="text-right">
                  <span className="rounded-full bg-[#FFF1E4] px-2.5 py-1 text-xs font-semibold text-[#C2410C]">
                    {OFFER_STATUS_LABELS[offer.offer_status] ?? offer.offer_status}
                  </span>
                  <p className="mt-1 text-lg font-semibold text-[#C2410C]">
                    {onSite ? (offer.budget ? formatMoney(offer.budget) : 'Open budget') : formatMoney(offer.price)}
                  </p>
                </div>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {onSite ? offer.work_locality : `${offer.pickup_address} → ${offer.drop_address}`}
                {offer.distance_km !== null && ` · ${offer.distance_km} km from you`}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {!onSite && `${offer.pricing_mode === 'fixed' ? 'Fixed price' : 'Negotiable'} · `}
                {describeTiming(offer.timing)} · from {offer.customer_name} · reply by {formatDateTime(offer.expires_at)}
              </p>
              <p className="mt-2 text-xs text-slate-600">{acceptHint(offer)}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {onSite ? (
                  <Link to={`/partner/offers/${offer.offer_id}`} className={primary}>
                    {offer.offer_status === 'pending' ? 'View and respond' : 'Open'}
                  </Link>
                ) : waiting ? (
                  <button type="button" disabled={busyId !== null} className={secondary} onClick={() => void act(offer, 'withdraw')}>
                    Withdraw acceptance
                  </button>
                ) : (
                  <>
                    <button type="button" disabled={busyId !== null} className={primary} onClick={() => void act(offer, 'accept')}>
                      {busyId === offer.offer_id ? 'Working…' : 'Accept'}
                    </button>
                    <button type="button" disabled={busyId !== null} className={secondary} onClick={() => void act(offer, 'decline')}>
                      Decline
                    </button>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

export default PartnerOffersPage
