import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { partnerJobService } from '../../services/deliveryService'
import { deliveryErrorMessage, describeTiming, formatDateTime, formatMoney } from '../../utils/deliveryPresentation'

function PartnerOffersPage() {
  const navigate = useNavigate()
  const { data, error, loading, reload } = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    6000,
  )
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')

  async function respond(offerId: number, accept: boolean) {
    if (busyId !== null) return
    setBusyId(offerId)
    setActionError('')
    try {
      if (accept) {
        const delivery = await partnerJobService.accept(offerId)
        navigate(`/partner/deliveries/${delivery.id}`)
        return
      }
      await partnerJobService.decline(offerId)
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
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Incoming offers</h1>
      <p className="mt-1 text-sm text-slate-600">
        Accepting reserves the delivery for you. You then agree on the price with the customer; the first partner to accept wins.
      </p>
      {actionError && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}
      <div className="mt-5 space-y-3">
        {loading && !data && <LoadingCard label="Loading offers…" />}
        {error && !data && <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />}
        {data && data.items.length === 0 && (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">
            No offers right now. Make sure you are online - this page refreshes automatically.
          </p>
        )}
        {data?.items.map((offer) => (
          <article key={offer.offer_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-semibold text-slate-900">{offer.product_description}</h2>
              <span className="text-lg font-semibold text-indigo-800">{formatMoney(offer.price)}</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">{offer.pickup_address} → {offer.drop_address}</p>
            <p className="mt-2 text-xs text-slate-500">
              {offer.pricing_mode === 'fixed' ? 'Fixed price' : 'Negotiable'} · {describeTiming(offer.timing)} ·{' '}
              {offer.distance_km !== null ? `${offer.distance_km} km from you · ` : ''}from {offer.customer_name} ·
              offer expires {formatDateTime(offer.expires_at)}
            </p>
            <div className="mt-4 flex gap-3">
              <button type="button" disabled={busyId !== null} onClick={() => void respond(offer.offer_id, true)}
                className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:opacity-60">
                {busyId === offer.offer_id ? 'Working…' : 'Accept'}
              </button>
              <button type="button" disabled={busyId !== null} onClick={() => void respond(offer.offer_id, false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60">
                Decline
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

export default PartnerOffersPage
