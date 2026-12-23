import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import { customerService } from '../../services/deliveryService'
import type { AssignmentMode, CreateRequestInput, NearbyPartner, PricingMode, TimingMode } from '../../types/delivery'
import { deliveryErrorMessage, geolocationMessage, requestCurrentPosition } from '../../utils/deliveryPresentation'

const inputClass =
  'mt-1 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200'
const labelClass = 'block text-sm font-medium text-slate-700'

type Errors = Partial<Record<string, string>>

function validNumber(value: string, min: number, max: number): boolean {
  if (value.trim() === '') return false
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max
}

function CreateRequestPage() {
  const navigate = useNavigate()
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [dropAddress, setDropAddress] = useState('')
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
  const [locating, setLocating] = useState(false)
  const [searching, setSearching] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function useMyLocation() {
    setLocating(true)
    setFormError('')
    try {
      const position = await requestCurrentPosition()
      setLatitude(position.latitude.toFixed(6))
      setLongitude(position.longitude.toFixed(6))
      setNearby(null)
    } catch (failure) {
      setFormError(geolocationMessage(failure instanceof Error ? failure.message : ''))
    } finally {
      setLocating(false)
    }
  }

  async function findPartners() {
    if (!validNumber(latitude, -90, 90) || !validNumber(longitude, -180, 180)) {
      setErrors((current) => ({ ...current, location: 'Enter the pickup latitude and longitude first.' }))
      return
    }
    setSearching(true)
    setFormError('')
    try {
      const result = await customerService.nearbyPartners(Number(latitude), Number(longitude), Number(radius) || 10)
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
    if (!validNumber(latitude, -90, 90) || !validNumber(longitude, -180, 180)) {
      next.location = 'Enter valid pickup coordinates or use your current location.'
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
      pickup_latitude: Number(latitude),
      pickup_longitude: Number(longitude),
      drop_address: dropAddress.trim(),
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

      <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <legend className="px-1 text-sm font-semibold text-slate-900">Pickup and drop-off</legend>
        <label className={labelClass}>Pickup address
          <input value={pickupAddress} onChange={(e) => setPickupAddress(e.target.value)} maxLength={300} className={inputClass} />
          {fieldError('pickupAddress')}
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className={labelClass}>Pickup latitude
            <input value={latitude} onChange={(e) => { setLatitude(e.target.value); setNearby(null) }} inputMode="decimal" className={inputClass} />
          </label>
          <label className={labelClass}>Pickup longitude
            <input value={longitude} onChange={(e) => { setLongitude(e.target.value); setNearby(null) }} inputMode="decimal" className={inputClass} />
          </label>
          <button type="button" disabled={locating} onClick={() => void useMyLocation()}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60">
            {locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>
        {fieldError('location')}
        <label className={labelClass}>Drop-off address
          <input value={dropAddress} onChange={(e) => setDropAddress(e.target.value)} maxLength={300} className={inputClass} />
          {fieldError('dropAddress')}
        </label>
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
            <input type="radio" name="assignment" checked={assignmentMode === 'open'} onChange={() => setAssignmentMode('open')} />
            Open to nearby partners
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="assignment" checked={assignmentMode === 'selected'} onChange={() => setAssignmentMode('selected')} />
            Choose specific partners
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium text-slate-700">Search radius (km)
            <input value={radius} onChange={(e) => setRadius(e.target.value)} inputMode="decimal" className={`${inputClass} w-28`} />
          </label>
          {assignmentMode === 'selected' && (
            <button type="button" disabled={searching} onClick={() => void findPartners()}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60">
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
                      ? [...cur, partner.partner_id].slice(0, 5) : cur.filter((id) => id !== partner.partner_id))} />
                  {partner.display_name} · {partner.distance_km} km away
                </label>
              </li>
            ))}
          </ul>
        )}
        {fieldError('partners')}
      </fieldset>

      <button type="submit" disabled={submitting}
        className="w-full rounded-xl bg-indigo-700 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
        {submitting ? 'Creating…' : 'Create request'}
      </button>
    </form>
  )
}

export default CreateRequestPage
