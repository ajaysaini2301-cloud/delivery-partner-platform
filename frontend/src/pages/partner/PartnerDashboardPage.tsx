import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiError } from '../../api'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { SHARED_POLL_KEYS, useSharedPolling } from '../../context/SharedPolling'
import { usePolling } from '../../hooks/usePolling'
import { availabilityService, partnerJobService } from '../../services/deliveryService'
import {
  deliveryErrorMessage,
  formatDateTime,
  geolocationMessage,
  requestCurrentPosition,
} from '../../utils/deliveryPresentation'
import { parseLatitude, parseLongitude } from '../../utils/deliveryValidation'

const LOCATION_REFRESH_MS = 120_000

function PartnerDashboardPage() {
  const { data, error, loading, reload } = useSharedPolling(
    SHARED_POLL_KEYS.partnerAvailability,
    availabilityService.get,
    15000,
  )
  const active = usePolling(() => partnerJobService.listDeliveries('active', 0, 5), 15000)
  const offers = useSharedPolling(
    SHARED_POLL_KEYS.partnerPendingOffers,
    () => partnerJobService.listOffers('pending'),
    10000,
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [manual, setManual] = useState({ latitude: '', longitude: '' })
  const [needsManual, setNeedsManual] = useState(false)
  const online = data?.stored_status === 'online'
  const onlineRef = useRef(online)
  onlineRef.current = online

  // Keep the shared location fresh while online so customers can discover this partner.
  useEffect(() => {
    if (!online) return undefined
    const timer = window.setInterval(() => {
      if (!onlineRef.current || document.visibilityState !== 'visible') return
      requestCurrentPosition()
        .then((p) => availabilityService.updateLocation(p.latitude, p.longitude))
        .then(() => reload())
        .catch(() => undefined)
    }, LOCATION_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [online, reload])

  async function goOnline(latitude: number, longitude: number) {
    setBusy(true)
    setActionError('')
    try {
      await availabilityService.goOnline(latitude, longitude)
      setNeedsManual(false)
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setBusy(false)
    }
  }

  async function toggle() {
    if (busy || !data) return
    setActionError('')
    if (online) {
      setBusy(true)
      try {
        await availabilityService.goOffline()
        reload()
      } catch (failure) {
        setActionError(deliveryErrorMessage(getApiError(failure).message))
      } finally {
        setBusy(false)
      }
      return
    }
    try {
      const position = await requestCurrentPosition()
      await goOnline(position.latitude, position.longitude)
    } catch (failure) {
      setNeedsManual(true)
      setActionError(geolocationMessage(failure instanceof Error ? failure.message : ''))
    }
  }

  if (loading && !data) return <LoadingCard label="Loading availability…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
  if (!data) return null

  const statusStyle = data.status === 'online' ? 'bg-emerald-100 text-emerald-800'
    : data.status === 'busy' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
  const pendingOffers = offers.data?.total ?? 0
  const manualLatitude = parseLatitude(manual.latitude)
  const manualLongitude = parseLongitude(manual.longitude)
  const manualLatitudeValue = manualLatitude.value
  const manualLongitudeValue = manualLongitude.value
  const manualValid = manualLatitudeValue !== null && manualLongitudeValue !== null

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Partner dashboard</h1>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="availability_title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="availability_title" className="font-semibold text-slate-900">Availability</h2>
            <p className="mt-1 text-sm text-slate-600">
              Approval does not put you online. Go online when you are ready to receive offers; your approximate
              position is used to match nearby customers and is never shown as exact coordinates.
            </p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusStyle}`}>{data.status}</span>
        </div>
        {data.location && (
          <p className="mt-3 text-xs text-slate-500">
            Location updated {formatDateTime(data.location.updated_at)}
            {!data.location.is_fresh && ' - stale: customers cannot find you until it refreshes.'}
          </p>
        )}
        <button type="button" onClick={() => void toggle()} disabled={busy}
          className={`mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-4 disabled:opacity-60 ${
            online ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 focus:ring-slate-200'
              : 'bg-indigo-700 text-white hover:bg-indigo-800 focus:ring-indigo-200'}`}>
          {busy ? 'Working…' : online ? 'Go offline' : 'Go online'}
        </button>
        {actionError && <p role="alert" className="mt-3 text-sm text-rose-700">{actionError}</p>}
        {needsManual && !online && (
          <form className="mt-4 flex flex-wrap items-start gap-2" onSubmit={(event) => {
            event.preventDefault()
            if (manualLatitudeValue === null || manualLongitudeValue === null) return
            void goOnline(manualLatitudeValue, manualLongitudeValue)
          }}>
            <label className="text-xs font-medium capitalize text-slate-600">
              Latitude
              <input
                value={manual.latitude}
                onChange={(e) => setManual({ ...manual, latitude: e.target.value })}
                inputMode="decimal"
                aria-invalid={manual.latitude.trim() !== '' && manualLatitudeValue === null}
                className={`mt-1 block w-36 rounded-xl border px-3 py-2 text-sm ${
                  manual.latitude.trim() !== '' && manualLatitudeValue === null
                    ? 'border-rose-400'
                    : 'border-slate-300'
                }`}
              />
              {manual.latitude.trim() !== '' && manualLatitude.error && (
                <span role="alert" className="mt-1 block max-w-40 text-xs font-normal normal-case text-rose-700">
                  {manualLatitude.error}
                </span>
              )}
            </label>
            <label className="text-xs font-medium capitalize text-slate-600">
              Longitude
              <input
                value={manual.longitude}
                onChange={(e) => setManual({ ...manual, longitude: e.target.value })}
                inputMode="decimal"
                aria-invalid={manual.longitude.trim() !== '' && manualLongitudeValue === null}
                className={`mt-1 block w-36 rounded-xl border px-3 py-2 text-sm ${
                  manual.longitude.trim() !== '' && manualLongitudeValue === null
                    ? 'border-rose-400'
                    : 'border-slate-300'
                }`}
              />
              {manual.longitude.trim() !== '' && manualLongitude.error && (
                <span role="alert" className="mt-1 block max-w-40 text-xs font-normal normal-case text-rose-700">
                  {manualLongitude.error}
                </span>
              )}
            </label>
            <button type="submit" disabled={busy || !manualValid}
              className="mt-5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-60">
              Go online with these coordinates
            </button>
          </form>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link to="/partner/offers" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <p className="text-sm text-slate-500">Pending offers</p>
          <p className="mt-1 text-3xl font-semibold text-slate-900">{pendingOffers}</p>
        </Link>
        <Link to="/partner/deliveries" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <p className="text-sm text-slate-500">Active deliveries</p>
          <p className="mt-1 text-3xl font-semibold text-slate-900">{active.data?.total ?? 0}</p>
          {active.data?.items[0] && (
            <p className="mt-1 text-xs text-slate-500">Latest: #{active.data.items[0].id} · {active.data.items[0].status.replace('_', ' ')}</p>
          )}
        </Link>
      </div>
    </div>
  )
}

export default PartnerDashboardPage
