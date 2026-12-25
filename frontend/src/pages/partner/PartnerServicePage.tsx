import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { getApiError } from '../../api'
import LocationPickerField from '../../components/maps/LocationPickerField'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { partnerServiceApi } from '../../services/catalogService'
import type { PartnerService, PartnerServiceInput, PriceUnit, VehicleType } from '../../types/catalog'
import type { ServiceMode } from '../../types/delivery'
import type { PartnerOutletContext } from '../../types/partner'
import { PRICE_UNIT_LABELS, SERVICE_STATUS_LABELS, deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

const input =
  'mt-1 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200'
const label = 'block text-sm font-medium text-slate-700'
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
const primary =
  'rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60'

const VEHICLES: { value: VehicleType; label: string }[] = [
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'two_wheeler', label: 'Two-wheeler' },
  { value: 'three_wheeler', label: 'Three-wheeler' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Van' },
  { value: 'truck', label: 'Truck' },
]

function ServiceForm({ service, onSaved }: { service: PartnerService | null; onSaved: (message: string) => void }) {
  const [name, setName] = useState(service?.service_name ?? '')
  const [description, setDescription] = useState(service?.description ?? '')
  const [mode, setMode] = useState<ServiceMode>(service?.service_mode ?? 'on_site')
  const [experience, setExperience] = useState(service?.experience_years?.toString() ?? '')
  const [priceAmount, setPriceAmount] = useState(service?.price_amount ?? '')
  const [priceUnit, setPriceUnit] = useState<PriceUnit | ''>(service?.price_unit ?? '')
  const [radius, setRadius] = useState(service?.service_radius_km ?? 10)
  const [address, setAddress] = useState(service?.base_address ?? '')
  const [point, setPoint] = useState(
    service?.base_latitude != null && service.base_longitude != null
      ? { latitude: service.base_latitude, longitude: service.base_longitude }
      : null,
  )
  const [hours, setHours] = useState(service?.working_hours ?? '')
  const [capacity, setCapacity] = useState(service?.max_concurrent_jobs ?? 3)
  const [accepting, setAccepting] = useState(service?.accepting_work ?? true)
  const [vehicle, setVehicle] = useState<VehicleType | ''>(service?.capabilities.vehicle_type ?? '')
  const [maxLoad, setMaxLoad] = useState(service?.capabilities.max_load_kg?.toString() ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const reviewedChange =
    service !== null &&
    service.approval_status === 'approved' &&
    (name.trim() !== service.service_name || description.trim() !== service.description || mode !== service.service_mode)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    const body: PartnerServiceInput = {
      service_name: name.trim(),
      description: description.trim(),
      service_mode: mode,
      experience_years: experience === '' ? null : Number(experience),
      service_radius_km: radius,
      working_hours: hours.trim(),
      max_concurrent_jobs: capacity,
      accepting_work: accepting,
      capabilities: {},
    }
    if (priceAmount.trim() && priceUnit) {
      body.price_amount = priceAmount.trim()
      body.price_unit = priceUnit
    }
    if (point && address.trim()) {
      body.base_address = address.trim()
      body.base_latitude = point.latitude
      body.base_longitude = point.longitude
    }
    if (mode === 'pickup_drop') {
      if (vehicle) body.capabilities.vehicle_type = vehicle
      if (maxLoad) body.capabilities.max_load_kg = Number(maxLoad)
    }
    try {
      const saved = await partnerServiceApi.save(body)
      onSaved(
        saved.service?.approval_status === 'pending'
          ? 'Saved. Your service is waiting for admin approval before customers can be matched with it.'
          : 'Saved.',
      )
    } catch (failure) {
      setError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Service name
          <input className={input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Electrician, AC repair, Parcel delivery" />
        </label>
        <fieldset>
          <legend className={label}>How do you do this work?</legend>
          <div className="mt-2 space-y-1.5 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-indigo-700" checked={mode === 'on_site'} onChange={() => setMode('on_site')} />
              At the customer&apos;s location
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-indigo-700" checked={mode === 'pickup_drop'} onChange={() => setMode('pickup_drop')} />
              Pickup &amp; drop (moving items)
            </label>
          </div>
        </fieldset>
      </div>
      <label className={label}>
        Description
        <textarea
          className={input}
          rows={4}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What you do, typical jobs, tools you bring. Include words customers might use (e.g. bijli, wiring, fan)."
        />
        <span className="mt-1 block text-xs text-slate-500">Customers are matched using your service name and description.</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Experience (years)
          <input type="number" min={0} max={60} className={input} value={experience} onChange={(e) => setExperience(e.target.value)} />
          <span className="mt-1 block text-xs text-slate-500">Shown as self-declared.</span>
        </label>
        <label className={label}>
          Starting price (Rs, optional)
          <input className={input} inputMode="decimal" value={priceAmount} onChange={(e) => setPriceAmount(e.target.value)} />
        </label>
        <label className={label}>
          Price unit
          <select className={input} value={priceUnit} onChange={(e) => setPriceUnit(e.target.value as PriceUnit | '')}>
            <option value="">Not specified</option>
            {Object.entries(PRICE_UNIT_LABELS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
      </div>
      <LocationPickerField
        id="service_base"
        label={mode === 'on_site' ? 'Base location (required)' : 'Base location (optional; pickup & drop uses your live location)'}
        address={address}
        onAddressChange={setAddress}
        onSelectLocation={(selection) => {
          setPoint({ latitude: selection.latitude, longitude: selection.longitude })
          if (selection.address) setAddress(selection.address)
        }}
      />
      <label className={label}>
        Service area: {radius} km
        <input type="range" min={1} max={50} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="mt-2 block w-full accent-indigo-700" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Working hours
          <input className={input} maxLength={200} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. Mon–Sat, 9am–7pm" />
        </label>
        {mode === 'on_site' && (
          <label className={label}>
            Jobs at the same time
            <input type="number" min={1} max={10} className={input} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
          </label>
        )}
      </div>
      {mode === 'pickup_drop' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Vehicle
            <select className={input} value={vehicle} onChange={(e) => setVehicle(e.target.value as VehicleType | '')}>
              <option value="">Not specified</option>
              {VEHICLES.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Maximum load (kg)
            <input type="number" min={1} max={5000} className={input} value={maxLoad} onChange={(e) => setMaxLoad(e.target.value)} />
          </label>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="accent-indigo-700" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} />
        Accepting new work
      </label>
      {reviewedChange && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Changing the name, description or how you work sends the service back for admin approval. Customers cannot be matched with it until it is approved again.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <button
        type="submit"
        disabled={saving || name.trim().length < 3 || description.trim().length < 20 || (mode === 'on_site' && (!point || address.trim().length < 5))}
        className={primary}
      >
        {saving ? 'Saving…' : service ? 'Save changes' : 'Submit for approval'}
      </button>
    </form>
  )
}

function PartnerServicePage() {
  const { user } = useOutletContext<PartnerOutletContext>()
  const { data, error, loading, reload } = usePolling(() => partnerServiceApi.get(), null)
  const [message, setMessage] = useState('')
  const [formKey, setFormKey] = useState(0)

  if (loading && !data) return <LoadingCard label="Loading your service…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
  if (!data) return null
  const service = data.service
  const status = service ? SERVICE_STATUS_LABELS[service.approval_status] : null
  const kycApproved = user.partner_approval_status === 'approved'

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">My service</h1>
        <p className="mt-1 text-sm text-slate-600">
          Each partner account offers one service. Customers are matched with it after an admin approves it.
        </p>
      </header>
      {!kycApproved && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your KYC is not approved yet. You can create your service now; customers are matched only after both your KYC and your service are approved.{' '}
          <Link to="/partner/profile?tab=status" className="font-semibold underline">
            Check KYC status
          </Link>
        </p>
      )}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</p>}

      {service && status && (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-slate-900">{service.service_name}</h2>
              <p className="text-sm text-slate-600">{service.service_mode_label}</p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
          </div>
          {service.review_reason && (
            <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">Admin note: {service.review_reason}</p>
          )}
          <p className="mt-2 text-xs text-slate-500">
            Submitted {formatDateTime(service.submitted_at)}
            {service.reviewed_at && ` · last reviewed ${formatDateTime(service.reviewed_at)}`} · {data.completed_jobs} completed jobs
          </p>
          {data.history.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium text-slate-700">Review history</summary>
              <ol className="mt-2 space-y-1 text-slate-600">
                {data.history.map((entry, index) => (
                  <li key={index}>
                    {SERVICE_STATUS_LABELS[entry.to_status]?.label ?? entry.to_status} · {formatDateTime(entry.created_at)}
                    {entry.reason && ` · ${entry.reason}`}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      )}

      <section className={card}>
        <h2 className="mb-4 font-semibold text-slate-900">{service ? 'Edit your service' : 'Create your service'}</h2>
        <ServiceForm
          key={formKey}
          service={service}
          onSaved={(text) => {
            setMessage(text)
            setFormKey((k) => k + 1)
            reload()
          }}
        />
      </section>

      <section className={card}>
        <h2 className="font-semibold text-slate-900">Customer reviews</h2>
        {data.reviews.rating_count === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No reviews yet. Reviews appear after customers confirm completed work.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-700">
              <span className="text-lg font-semibold text-slate-900">{data.reviews.rating_avg} ★</span> from {data.reviews.rating_count} review
              {data.reviews.rating_count > 1 ? 's' : ''}
            </p>
            <ul className="mt-3 space-y-2">
              {data.reviews.recent.map((review, index) => (
                <li key={index} className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  <span className="text-amber-500">{'★'.repeat(review.rating)}</span> {review.comment ?? <span className="text-slate-400">No comment</span>}
                  <span className="mt-0.5 block text-xs text-slate-500">{formatDateTime(review.created_at)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}

export default PartnerServicePage
