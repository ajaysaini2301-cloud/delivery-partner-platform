import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import LocationPickerField from '../../components/maps/LocationPickerField'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { partnerServiceApi } from '../../services/catalogService'
import type { PartnerService, PartnerServiceInput, PriceUnit, VehicleType } from '../../types/catalog'
import type { ServiceMode } from '../../types/delivery'
import {
  PRICE_UNIT_LABELS,
  deliveryErrorMessage,
  describePrice,
} from '../../utils/deliveryPresentation'

const input =
  'mt-1 block w-full rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
const label = 'block text-sm font-medium text-slate-700'
const card = 'rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]'
const primary =
  'inline-flex items-center rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60'
const secondary =
  'inline-flex items-center rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60'

const VEHICLES: { value: VehicleType; label: string }[] = [
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'two_wheeler', label: 'Two-wheeler' },
  { value: 'three_wheeler', label: 'Three-wheeler' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Van' },
  { value: 'truck', label: 'Truck' },
]

function ServiceForm({
  service,
  onSaved,
  onCancel,
}: {
  service: PartnerService | null
  onSaved: (message: string) => void
  onCancel: () => void
}) {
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
    setError('')
    if (name.trim().length < 3) {
      setError('Enter a service name (at least 3 characters).')
      return
    }
    if (description.trim().length < 20) {
      setError('Describe your service in at least 20 characters.')
      return
    }
    if (mode === 'on_site') {
      if (address.trim().length < 5) {
        setError('Enter your base address (at least 5 characters).')
        return
      }
      if (!point) {
        setError('Set the base location using a suggestion or Find location.')
        return
      }
    }
    setSaving(true)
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
      const kycApproved = saved.kyc_status === 'approved'
      onSaved(
        saved.service?.approval_status === 'pending'
          ? kycApproved
            ? 'Saved. Your service is waiting for admin approval before customers can be matched with it.'
            : 'Saved. Your KYC and service are reviewed together, so your service will be approved along with your KYC.'
          : 'Service saved.',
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
          One service type
          <input required minLength={3} className={input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Electrician" />
          <span className="mt-1 block text-xs text-slate-500">Your account can list one service type at a time. Edit it later to switch.</span>
        </label>
        <fieldset>
          <legend className={label}>How do you do this work?</legend>
          <div className="mt-2 space-y-1.5 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-[#F25C05]" checked={mode === 'on_site'} onChange={() => setMode('on_site')} />
              At the customer&apos;s location
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-[#F25C05]" checked={mode === 'pickup_drop'} onChange={() => setMode('pickup_drop')} />
              Pickup &amp; drop (moving items)
            </label>
          </div>
        </fieldset>
      </div>
      <label className={label}>
        Description
        <textarea
          required
          className={input}
          rows={4}
          minLength={20}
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
        label={mode === 'on_site' ? 'Base address (required) *' : 'Base address (optional; pickup & drop uses your live location)'}
        address={address}
        onAddressChange={(value) => {
          setAddress(value)
          setPoint(null)
        }}
        onSelectLocation={(selection) => {
          setPoint({ latitude: selection.latitude, longitude: selection.longitude })
          if (selection.address) setAddress(selection.address)
        }}
        resolveOnBlur
        hasLocation={point !== null}
        placeholder="House / shop, street, area and city"
      />
      <label className={label}>
        Service area: {radius} km
        <input type="range" min={1} max={50} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="mt-2 block w-full accent-[#F25C05]" />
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
        <input type="checkbox" className="accent-[#F25C05]" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} />
        Accepting new work
      </label>
      {reviewedChange && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          Changing the name, description or how you work sends the service back for admin approval. Customers cannot be matched with it until it is approved again.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className={primary}
        >
          {saving ? 'Saving…' : service ? 'Save changes' : 'Submit for approval'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className={secondary}>
          Cancel
        </button>
      </div>
    </form>
  )
}

interface PartnerServiceFormPageProps {
  mode: 'create' | 'edit'
}

function PartnerServiceFormPage({ mode }: PartnerServiceFormPageProps) {
  const navigate = useNavigate()
  const { data, error, loading, reload } = usePolling(() => partnerServiceApi.get(), null)

  const backLink = (
    <Link
      to="/partner/service"
      className="text-sm font-semibold text-[#C2410C] hover:text-[#9A3412] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
    >
      ← Back to My Service
    </Link>
  )

  const header = (
    <div>
      {backLink}
      <p className="mt-4 text-sm font-semibold text-[#C2410C]">Partner workspace</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
        {mode === 'create' ? 'Add your service' : 'Edit your service'}
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
        Each partner account offers one service. Add it after submitting KYC — an admin reviews your KYC
        and service together, and customers are matched after approval.
      </p>
    </div>
  )

  if (loading && !data) {
    return (
      <div className="space-y-6">
        {header}
        <LoadingCard label="Loading your service…" />
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
      </div>
    )
  }

  if (!data) return null
  const service = data.service
  const kycStatus = data.kyc_status
  const needsKycFirst = kycStatus === null || kycStatus === 'not_submitted' || kycStatus === 'draft'
  const kycRejected = kycStatus === 'rejected'

  if (needsKycFirst || kycRejected) {
    return (
      <div className="space-y-6">
        {header}
        <section className={card}>
          <h2 className="font-semibold text-slate-900">
            {kycRejected ? 'Service changes are locked' : 'Complete KYC first'}
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {kycRejected
              ? 'Your KYC application was rejected, so your service details cannot be added or changed.'
              : 'Submit your KYC application first. Once KYC is submitted, you can add or update your service here and the admin will review KYC and service together.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              to={kycRejected ? '/partner/profile?tab=status' : '/partner/profile?tab=kyc'}
              className={primary}
            >
              {kycRejected ? 'View KYC status' : 'Complete KYC'}
            </Link>
            <Link to="/partner/service" className={secondary}>
              Back to My Service
            </Link>
          </div>
        </section>
      </div>
    )
  }

  if (mode === 'create' && service) {
    return (
      <div className="space-y-6">
        {header}
        <section className={card}>
          <h2 className="font-semibold text-slate-900">You already have a service</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            <span className="font-semibold text-slate-800">{service.service_name}</span> ·{' '}
            {service.service_mode_label} · {describePrice(service.price_amount, service.price_unit)}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Each partner account can offer one service. You can edit your existing service instead.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link to="/partner/service" className={primary}>
              View my service
            </Link>
            <Link to="/partner/service/edit" className={secondary}>
              Edit service
            </Link>
          </div>
        </section>
      </div>
    )
  }

  if (mode === 'edit' && !service) {
    return (
      <div className="space-y-6">
        {header}
        <section className={card}>
          <h2 className="font-semibold text-slate-900">No service yet</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Add your service details first, then you can edit them here at any time.
          </p>
          <div className="mt-4">
            <Link to="/partner/service/new" className={primary}>
              Add your service
            </Link>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {header}
      <section className={card}>
        <h2 className="mb-4 font-semibold text-slate-900">Service details</h2>
        {kycStatus !== 'approved' && (
          <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
            Your KYC is not approved yet. Your KYC and service are reviewed together, so approving
            your application also approves this service.
          </p>
        )}
        <ServiceForm
          key={service?.id ?? 'new'}
          service={service}
          onSaved={(message) => {
            navigate('/partner/service', { state: { notice: message } })
          }}
          onCancel={() => navigate('/partner/service')}
        />
      </section>
    </div>
  )
}

export default PartnerServiceFormPage
