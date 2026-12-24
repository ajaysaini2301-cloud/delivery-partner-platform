import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import DeliveryMap from '../../components/maps/DeliveryMap'
import LocationPickerField from '../../components/maps/LocationPickerField'
import type { LocationPickerSelection } from '../../components/maps/LocationPickerField'
import { customerService } from '../../services/deliveryService'
import type { AssignmentMode, CreateRequestInput, NearbyPartner, PricingMode, TimingMode } from '../../types/delivery'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'
import { googleMapsErrorMessage, reverseGeocode } from '../../utils/googleMaps'
import type { Coordinates } from '../../utils/googleMaps'

const inputClass =
  'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-[#F97316]/20'
const labelClass = 'block text-sm font-medium text-slate-700'

type Errors = Partial<Record<string, string>>
type LocationNotice = { tone: 'info' | 'error'; message: string }

function numberInRange(value: string, min: number, max: number): number | null {
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null
}

function validNumber(value: string, min: number, max: number): boolean {
  return numberInRange(value, min, max) !== null
}

function CreateRequestPage() {
  const navigate = useNavigate()
  const pickupGeocodeSequence = useRef(0)
  const dropGeocodeSequence = useRef(0)

  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [pickupLatitude, setPickupLatitude] = useState('')
  const [pickupLongitude, setPickupLongitude] = useState('')
  const [dropAddress, setDropAddress] = useState('')
  const [dropLatitude, setDropLatitude] = useState('')
  const [dropLongitude, setDropLongitude] = useState('')
  const [locationNotice, setLocationNotice] = useState<LocationNotice | null>(null)
  const [timingMode, setTimingMode] = useState<TimingMode>('now')
  const [withinMinutes, setWithinMinutes] = useState('60')
  const [scheduledAt, setScheduledAt] = useState('')
  const [pricingMode, setPricingMode] = useState<PricingMode>('fixed')
  const [price, setPrice] = useState('')
  const [assignmentMode, setAssignmentMode] = useState<AssignmentMode>('open')
  const [radius, setRadius] = useState('10')
  const [nearby, setNearby] = useState<NearbyPartner[] | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState('')
  const [searching, setSearching] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  function clearErrors(...keys: string[]) {
    setErrors((current) => {
      if (!keys.some((key) => current[key])) return current
      const next = { ...current }
      for (const key of keys) delete next[key]
      return next
    })
  }

  function applyPickupSelection(selection: LocationPickerSelection) {
    pickupGeocodeSequence.current += 1
    setPickupLatitude(selection.latitude.toFixed(6))
    setPickupLongitude(selection.longitude.toFixed(6))
    setPickupAddress(selection.address ?? '')
    setNearby(null)
    setLocationNotice(null)
    setFormError('')
    clearErrors('pickupAddress', 'pickupLocation')
  }

  function applyDropSelection(selection: LocationPickerSelection) {
    dropGeocodeSequence.current += 1
    setDropLatitude(selection.latitude.toFixed(6))
    setDropLongitude(selection.longitude.toFixed(6))
    setDropAddress(selection.address ?? '')
    setLocationNotice(null)
    setFormError('')
    clearErrors('dropAddress', 'dropLocation')
  }

  function handlePickupAddressChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupAddress(value)
    setLocationNotice(null)
    clearErrors('pickupAddress')
  }

  function handleDropAddressChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropAddress(value)
    setLocationNotice(null)
    clearErrors('dropAddress')
  }

  function handlePickupLatitudeChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupLatitude(value)
    setNearby(null)
    setLocationNotice(null)
    clearErrors('pickupLocation')
  }

  function handlePickupLongitudeChange(value: string) {
    pickupGeocodeSequence.current += 1
    setPickupLongitude(value)
    setNearby(null)
    setLocationNotice(null)
    clearErrors('pickupLocation')
  }

  function handleDropLatitudeChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropLatitude(value)
    setLocationNotice(null)
    clearErrors('dropLocation')
  }

  function handleDropLongitudeChange(value: string) {
    dropGeocodeSequence.current += 1
    setDropLongitude(value)
    setLocationNotice(null)
    clearErrors('dropLocation')
  }

  async function handlePickupDrag(coords: Coordinates) {
    const sequence = ++pickupGeocodeSequence.current
    setPickupLatitude(coords.latitude.toFixed(6))
    setPickupLongitude(coords.longitude.toFixed(6))
    setNearby(null)
    setFormError('')
    clearErrors('pickupLocation')
    setLocationNotice({ tone: 'info', message: 'Updating pickup address…' })
    try {
      const address = await reverseGeocode(coords)
      if (sequence !== pickupGeocodeSequence.current) return
      if (address) {
        setPickupAddress(address)
        clearErrors('pickupAddress')
        setLocationNotice(null)
      } else {
        setPickupAddress('')
        setLocationNotice({
          tone: 'error',
          message: 'No address was found for the new pickup pin. Enter the pickup address manually.',
        })
      }
    } catch (failure) {
      if (sequence !== pickupGeocodeSequence.current) return
      setPickupAddress('')
      setLocationNotice({
        tone: 'error',
        message: `Pickup pin moved, but its address could not be fetched. ${googleMapsErrorMessage(failure)}`,
      })
    }
  }

  async function handleDropDrag(coords: Coordinates) {
    const sequence = ++dropGeocodeSequence.current
    setDropLatitude(coords.latitude.toFixed(6))
    setDropLongitude(coords.longitude.toFixed(6))
    setFormError('')
    clearErrors('dropLocation')
    setLocationNotice({ tone: 'info', message: 'Updating drop-off address…' })
    try {
      const address = await reverseGeocode(coords)
      if (sequence !== dropGeocodeSequence.current) return
      if (address) {
        setDropAddress(address)
        clearErrors('dropAddress')
        setLocationNotice(null)
      } else {
        setDropAddress('')
        setLocationNotice({
          tone: 'error',
          message: 'No address was found for the new drop-off pin. Enter the drop-off address manually.',
        })
      }
    } catch (failure) {
      if (sequence !== dropGeocodeSequence.current) return
      setDropAddress('')
      setLocationNotice({
        tone: 'error',
        message: `Drop-off pin moved, but its address could not be fetched. ${googleMapsErrorMessage(failure)}`,
      })
    }
  }

  async function findPartners() {
    if (!validNumber(pickupLatitude, -90, 90) || !validNumber(pickupLongitude, -180, 180)) {
      setErrors((current) => ({
        ...current,
        pickupLocation: 'Enter valid pickup coordinates or choose a pickup point on the map first.',
      }))
      return
    }
    setSearching(true)
    setFormError('')
    try {
      const result = await customerService.nearbyPartners(
        Number(pickupLatitude),
        Number(pickupLongitude),
        Number(radius) || 10,
      )
      setNearby(result.partners)
      setSelected((current) => current.filter((id) => result.partners.some((partner) => partner.partner_id === id)))
    } catch (failure) {
      setFormError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSearching(false)
    }
  }

  function validate(): Errors {
    const next: Errors = {}
    if (description.trim().length < 3) next.description = 'Describe the item (at least 3 characters).'
    if (pickupAddress.trim().length < 5) next.pickupAddress = 'Enter the pickup address.'
    if (dropAddress.trim().length < 5) next.dropAddress = 'Enter the drop-off address.'
    if (!validNumber(pickupLatitude, -90, 90) || !validNumber(pickupLongitude, -180, 180)) {
      next.pickupLocation = 'Choose a pickup address suggestion, use your current location, drag the pickup pin, or enter valid pickup coordinates.'
    }
    if (!validNumber(dropLatitude, -90, 90) || !validNumber(dropLongitude, -180, 180)) {
      next.dropLocation = 'Choose a drop-off address suggestion, use your current location, drag the drop-off pin, or enter valid drop-off coordinates.'
    }
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(price.trim()) || Number(price) < 10 || Number(price) > 50000) {
      next.price = 'Enter an amount between 10 and 50000 (up to two decimals).'
    }
    if (timingMode === 'within' && !validNumber(withinMinutes, 15, 720)) next.timing = 'Choose 15 to 720 minutes.'
    if (timingMode === 'scheduled') {
      const when = new Date(scheduledAt).getTime()
      const now = Date.now()
      if (!scheduledAt || Number.isNaN(when) || when < now + 30 * 60_000 || when > now + 14 * 86_400_000) {
        next.timing = 'Schedule between 30 minutes and 14 days from now.'
      }
    }
    if (assignmentMode === 'selected' && (selected.length < 1 || selected.length > 5)) {
      next.partners = 'Select between 1 and 5 partners (use "Find nearby partners").'
    }
    return next
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const found = validate()
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length > 0) return
    const input: CreateRequestInput = {
      product_description: description.trim(),
      product_notes: notes.trim() || undefined,
      pickup_address: pickupAddress.trim(),
      pickup_latitude: Number(pickupLatitude),
      pickup_longitude: Number(pickupLongitude),
      drop_address: dropAddress.trim(),
      drop_latitude: Number(dropLatitude),
      drop_longitude: Number(dropLongitude),
      timing_mode: timingMode,
      pricing_mode: pricingMode,
      price: price.trim(),
      assignment_mode: assignmentMode,
      radius_km: Number(radius) || 10,
    }
    if (timingMode === 'within') input.within_minutes = Number(withinMinutes)
    if (timingMode === 'scheduled') input.scheduled_at = new Date(scheduledAt).toISOString()
    if (assignmentMode === 'selected') input.partner_ids = selected
    setSubmitting(true)
    try {
      const created = await customerService.createRequest(input)
      navigate(`/customer/requests/${created.id}`)
    } catch (failure) {
      setFormError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSubmitting(false)
    }
  }

  const fieldError = (key: string) =>
    errors[key] ? <p role="alert" className="mt-1 text-xs text-rose-700">{errors[key]}</p> : null

  const pickupMapPoint = {
    latitude: numberInRange(pickupLatitude, -90, 90),
    longitude: numberInRange(pickupLongitude, -180, 180),
  }
  const dropMapPoint = {
    latitude: numberInRange(dropLatitude, -90, 90),
    longitude: numberInRange(dropLongitude, -180, 180),
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New delivery request</h1>
        <p className="mt-1 text-sm text-slate-600">
          You pay the product price directly to the seller. This request only covers the delivery charge for the partner.
        </p>
      </header>

      {formError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{formError}</div>}

      <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <legend className="px-1 text-sm font-semibold text-slate-900">Item</legend>
        <label className={labelClass}>What should be delivered?
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} className={inputClass} />
          {fieldError('description')}
        </label>
        <label className={labelClass}>Notes for the partner (optional)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={2} className={inputClass} />
        </label>
      </fieldset>

      <fieldset className="space-y-5 rounded-2xl border border-orange-100 bg-[#F9FAFB] p-5 shadow-sm">
        <legend className="px-1 text-sm font-semibold text-slate-900">Pickup and drop-off</legend>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F97316] text-xs font-bold text-white" aria-hidden="true">1</span>
            <h2 className="text-sm font-semibold text-slate-900">Pickup location</h2>
          </div>
          <LocationPickerField
            id="pickup_address"
            label="Pickup address"
            address={pickupAddress}
            onAddressChange={handlePickupAddressChange}
            onSelectLocation={applyPickupSelection}
            error={errors.pickupAddress}
            placeholder="Search shop, building, or street"
          />
          <div>
            <p className="text-xs text-slate-500">Or edit the pickup coordinates manually if needed.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Pickup latitude
                <input value={pickupLatitude} onChange={(e) => handlePickupLatitudeChange(e.target.value)} inputMode="decimal" className={inputClass} />
              </label>
              <label className={labelClass}>Pickup longitude
                <input value={pickupLongitude} onChange={(e) => handlePickupLongitudeChange(e.target.value)} inputMode="decimal" className={inputClass} />
              </label>
            </div>
          </div>
          {fieldError('pickupLocation')}
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white" aria-hidden="true">2</span>
            <h2 className="text-sm font-semibold text-slate-900">Drop-off location</h2>
          </div>
          <LocationPickerField
            id="drop_address"
            label="Drop-off address"
            address={dropAddress}
            onAddressChange={handleDropAddressChange}
            onSelectLocation={applyDropSelection}
            error={errors.dropAddress}
            placeholder="Search house, building, or street"
          />
          <div>
            <p className="text-xs text-slate-500">Or edit the drop-off coordinates manually if needed.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Drop-off latitude
                <input value={dropLatitude} onChange={(e) => handleDropLatitudeChange(e.target.value)} inputMode="decimal" className={inputClass} />
              </label>
              <label className={labelClass}>Drop-off longitude
                <input value={dropLongitude} onChange={(e) => handleDropLongitudeChange(e.target.value)} inputMode="decimal" className={inputClass} />
              </label>
            </div>
          </div>
          {fieldError('dropLocation')}
        </div>

        <div className="rounded-2xl border border-orange-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Delivery route preview</h2>
              <p className="mt-0.5 text-xs leading-5 text-slate-500">
                Search for an address to place a pin, then drag either marker to adjust the exact point.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F97316]" aria-hidden="true" />
                Pickup
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-900" aria-hidden="true" />
                Drop-off
              </span>
            </div>
          </div>
          <DeliveryMap
            pickup={pickupMapPoint}
            drop={dropMapPoint}
            editable
            onPickupChange={(coords) => void handlePickupDrag(coords)}
            onDropChange={(coords) => void handleDropDrag(coords)}
            className="h-80"
          />
          {locationNotice && (
            <p
              role={locationNotice.tone === 'error' ? 'alert' : 'status'}
              className={`mt-3 text-xs leading-5 ${locationNotice.tone === 'error' ? 'text-rose-700' : 'text-slate-600'}`}
            >
              {locationNotice.message}
            </p>
          )}
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <legend className="px-1 text-sm font-semibold text-slate-900">Timing and price</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>When
            <select value={timingMode} onChange={(e) => setTimingMode(e.target.value as TimingMode)} className={inputClass}>
              <option value="now">As soon as possible</option>
              <option value="within">Within a selected time</option>
              <option value="scheduled">Scheduled time</option>
            </select>
          </label>
          {timingMode === 'within' && (
            <label className={labelClass}>Within (minutes)
              <input value={withinMinutes} onChange={(e) => setWithinMinutes(e.target.value)} inputMode="numeric" className={inputClass} />
            </label>
          )}
          {timingMode === 'scheduled' && (
            <label className={labelClass}>Date and time
              <input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className={inputClass} />
            </label>
          )}
        </div>
        {fieldError('timing')}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Pricing mode
            <select value={pricingMode} onChange={(e) => setPricingMode(e.target.value as PricingMode)} className={inputClass}>
              <option value="fixed">Fixed - partner accepts or declines</option>
              <option value="negotiable">Negotiable - partner may counter</option>
            </select>
          </label>
          <label className={labelClass}>Delivery charge offered (Rs)
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className={inputClass} />
            {fieldError('price')}
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <legend className="px-1 text-sm font-semibold text-slate-900">Who can take it</legend>
        <div className="flex flex-wrap gap-4 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            <input type="radio" name="assignment" checked={assignmentMode === 'open'} onChange={() => setAssignmentMode('open')} className="accent-[#F97316]" />
            Open to nearby partners
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="assignment" checked={assignmentMode === 'selected'} onChange={() => setAssignmentMode('selected')} className="accent-[#F97316]" />
            Choose specific partners
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium text-slate-700">Search radius (km)
            <input value={radius} onChange={(e) => setRadius(e.target.value)} inputMode="decimal" className={`${inputClass} w-28`} />
          </label>
          {assignmentMode === 'selected' && (
            <button type="button" disabled={searching} onClick={() => void findPartners()}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#F9FAFB] focus:outline-none focus:ring-2 focus:ring-[#F97316]/40 disabled:opacity-60">
              {searching ? 'Searching…' : 'Find nearby partners'}
            </button>
          )}
        </div>
        {assignmentMode === 'open' && (
          <p className="text-xs text-slate-500">The nearest online partners (up to 10) within the radius are notified. You can invite more later.</p>
        )}
        {assignmentMode === 'selected' && nearby && nearby.length === 0 && (
          <p className="text-sm text-slate-500">No partners are online within this radius right now.</p>
        )}
        {assignmentMode === 'selected' && nearby && nearby.length > 0 && (
          <ul className="space-y-1">
            {nearby.map((partner) => (
              <li key={partner.partner_id}>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={selected.includes(partner.partner_id)}
                    onChange={(e) => setSelected((cur) => e.target.checked
                      ? [...cur, partner.partner_id].slice(0, 5) : cur.filter((id) => id !== partner.partner_id))}
                    className="accent-[#F97316]" />
                  {partner.display_name} · {partner.distance_km} km away
                </label>
              </li>
            ))}
          </ul>
        )}
        {fieldError('partners')}
      </fieldset>

      <button type="submit" disabled={submitting}
        className="w-full rounded-xl bg-[#F97316] px-5 py-3 text-sm font-semibold text-white hover:bg-[#EA580C] focus:outline-none focus:ring-4 focus:ring-orange-200 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
        {submitting ? 'Creating…' : 'Create request'}
      </button>
    </form>
  )
}

export default CreateRequestPage
