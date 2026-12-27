import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getApiError } from '../../api'
import ServiceSearchSelect from '../../components/customer/ServiceSearchSelect'
import LocationPickerField from '../../components/maps/LocationPickerField'
import { customerService } from '../../services/deliveryService'
import type { ServiceSearchItem } from '../../types/catalog'
import type { CreateQuoteRequestInput } from '../../types/delivery'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'

const input =
  'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/15'
const label = 'block text-sm font-semibold text-slate-700'
const card = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)]'

/**
 * The Customer can search services by requirement and pick one (auto-sent to all eligible
 * Partners offering it), or describe the work and choose matching Partners manually after submitting.
 */
function NewRequestPage() {
  const navigate = useNavigate()
  const [selectedService, setSelectedService] = useState<ServiceSearchItem | null>(null)
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [address, setAddress] = useState('')
  const [locality, setLocality] = useState('')
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null)
  const [timingMode, setTimingMode] = useState<'flexible' | 'scheduled'>('flexible')
  const [scheduledAt, setScheduledAt] = useState('')
  const [budget, setBudget] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const canSubmit =
    title.trim().length >= 3 &&
    details.trim().length >= 10 &&
    point !== null &&
    address.trim().length >= 5 &&
    locality.trim().length >= 2 &&
    (timingMode === 'flexible' || Boolean(scheduledAt))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit || !point || submitting) return
    setSubmitting(true)
    setError('')
    const body: CreateQuoteRequestInput = {
      service_mode: 'on_site',
      title: title.trim(),
      details: details.trim(),
      work_address: address.trim(),
      work_locality: locality.trim(),
      work_latitude: point.latitude,
      work_longitude: point.longitude,
      timing_mode: timingMode,
    }
    if (timingMode === 'scheduled') body.scheduled_at = new Date(scheduledAt).toISOString()
    if (budget.trim()) body.budget = budget.trim()
    if (selectedService) body.service_key = selectedService.service_key
    try {
      const created = await customerService.createRequest(body)
      navigate(`/customer/requests/${created.id}`)
    } catch (failure) {
      setError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">New request</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Tell us what you need done</h1>
        <p className="mt-1 text-sm text-slate-600">
          Search for a service to send your request automatically to eligible partners, or describe the work
          in your own words and choose who to send it to.
        </p>
      </header>

      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Request type">
        <span className="rounded-xl border border-[#F25C05] bg-[#FFF7F1] p-3 text-sm" role="radio" aria-checked="true">
          <span className="font-semibold text-slate-900">Work at a location</span>
          <span className="mt-0.5 block text-xs text-slate-500">Repairs, installation, cleaning, construction, any on-site job.</span>
        </span>
        <Link
          to="/customer/requests/new/pickup-drop"
          role="radio"
          aria-checked="false"
          className="rounded-xl border border-slate-200 p-3 text-sm hover:border-[#F25C05]/50"
        >
          <span className="font-semibold text-slate-900">Move an item (pickup &amp; drop)</span>
          <span className="mt-0.5 block text-xs text-slate-500">Pick something up at one address and drop it at another.</span>
        </Link>
      </div>

      <ServiceSearchSelect
        serviceMode="on_site"
        selected={selectedService}
        onSelect={setSelectedService}
        point={point}
        locationLabel="work address"
      />

      <section className={card}>
        <h2 className="text-base font-extrabold text-slate-900">The work</h2>
        <div className="mt-3 space-y-3">
          <label className={label}>
            Short title
            <input className={input} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fix leaking kitchen tap" />
          </label>
          <label className={label}>
            Describe what you need
            <textarea
              className={input}
              rows={5}
              value={details}
              maxLength={3000}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="What needs to be done, what you already have, size or quantity, access or timing notes."
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              {selectedService
                ? `Your request will be sent automatically to all available eligible partners offering ${selectedService.service_name}. These words still help you and partners agree on the exact work.`
                : 'Partners are matched using the words you write here, so mention the kind of work (for example: wiring, tap, painting, AC).'}
            </span>
          </label>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-base font-extrabold text-slate-900">Where and when</h2>
        <div className="mt-3 space-y-3">
          <LocationPickerField
            id="work_location"
            label="Work address"
            address={address}
            onAddressChange={setAddress}
            onSelectLocation={(selection) => {
              setPoint({ latitude: selection.latitude, longitude: selection.longitude })
              if (selection.address) setAddress(selection.address)
            }}
            placeholder="Search building, street or landmark"
          />
          {point === null && <p className="text-xs text-slate-500">Choose the address from the suggestions or use your current location.</p>}
          <label className={label}>
            Area / locality
            <input className={input} value={locality} maxLength={120} onChange={(e) => setLocality(e.target.value)} placeholder="e.g. Kothrud, Pune" />
            <span className="mt-1 block text-xs font-normal text-slate-500">Partners see only this area until you connect with one of them.</span>
          </label>
          <fieldset className="flex flex-wrap gap-4 text-sm text-slate-700">
            <legend className={label}>Timing</legend>
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-[#F25C05]" checked={timingMode === 'flexible'} onChange={() => setTimingMode('flexible')} /> Flexible
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" className="accent-[#F25C05]" checked={timingMode === 'scheduled'} onChange={() => setTimingMode('scheduled')} /> Preferred date and time
            </label>
          </fieldset>
          {timingMode === 'scheduled' && (
            <label className={label}>
              Preferred start
              <input type="datetime-local" className={input} value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </label>
          )}
          <label className={label}>
            Budget in Rs (optional)
            <input className={input} inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Leave empty to receive quotes" />
          </label>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      <button
        type="submit"
        disabled={!canSubmit || submitting}
        className="rounded-xl bg-[#F25C05] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? 'Creating…' : selectedService ? 'Create request & auto-send' : 'Continue to matching partners'}
      </button>
    </form>
  )
}

export default NewRequestPage
