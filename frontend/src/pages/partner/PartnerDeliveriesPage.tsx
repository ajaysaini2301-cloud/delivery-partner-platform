import { Link } from 'react-router-dom'
import StatusFilterList from '../../components/delivery/StatusFilterList'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { availabilityService, partnerJobService } from '../../services/deliveryService'

function PartnerDeliveriesPage() {
  const offers = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    10000,
  )
  const availability = useSharedPolling(
    SHARED_POLL_KEYS.partnerAvailability,
    availabilityService.get,
    15000,
  )
  const pendingOffers = offers.data?.total ?? 0
  const offline = availability.data?.status === 'offline'

  return (
    <div>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-slate-900">My deliveries</h1>
      {offline && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>You are offline. Delivery offers only go to online partners.</span>
          <Link to="/partner/dashboard" className="font-semibold underline focus:outline-none focus:ring-2 focus:ring-amber-500">
            Go online from Dashboard
          </Link>
        </div>
      )}
      {pendingOffers > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <span>
            {pendingOffers} new delivery {pendingOffers === 1 ? 'offer is' : 'offers are'} waiting for your response.
            Accepted offers appear in My deliveries.
          </span>
          <Link to="/partner/offers" className="font-semibold underline focus:outline-none focus:ring-2 focus:ring-indigo-500">
            View offers
          </Link>
        </div>
      )}
      <StatusFilterList load={partnerJobService.listDeliveries} basePath="/partner/deliveries"
        emptyMessage="No accepted deliveries here yet. Go online and accept an offer from the Offers page to get started." />
    </div>
  )
}

export default PartnerDeliveriesPage
