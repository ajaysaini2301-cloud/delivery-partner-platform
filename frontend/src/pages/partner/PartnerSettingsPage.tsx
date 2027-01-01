import { useEffect, useState } from 'react'
import { availabilityService } from '../../services/deliveryService'
import type { WorkSchedule } from '../../types/delivery'
import { getApiError } from '../../api'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import { deliveryErrorMessage } from '../../utils/deliveryPresentation'

const DAYS = [
  { value: 1, short: 'Mon', full: 'Monday' },
  { value: 2, short: 'Tue', full: 'Tuesday' },
  { value: 3, short: 'Wed', full: 'Wednesday' },
  { value: 4, short: 'Thu', full: 'Thursday' },
  { value: 5, short: 'Fri', full: 'Friday' },
  { value: 6, short: 'Sat', full: 'Saturday' },
  { value: 0, short: 'Sun', full: 'Sunday' },
]

const DEFAULT_SCHEDULE: WorkSchedule = {
  enabled: false,
  working_days: [1, 2, 3, 4, 5],
  start_time: '09:00',
  end_time: '18:00',
  timezone: 'Asia/Kolkata',
}

function PartnerSettingsPage() {
  const [schedule, setSchedule] = useState<WorkSchedule>(DEFAULT_SCHEDULE)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    availabilityService.get()
      .then((data) => { if (active) setSchedule(data.schedule ?? DEFAULT_SCHEDULE) })
      .catch((failure) => { if (active) setError(deliveryErrorMessage(getApiError(failure).message) || 'Could not load settings.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  function toggleDay(day: number) {
    setSaved(false)
    setSchedule((current) => ({
      ...current,
      working_days: current.working_days.includes(day)
        ? current.working_days.filter((value) => value !== day)
        : [...current.working_days, day].sort((a, b) => a - b),
    }))
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const result = await availabilityService.saveWorkSchedule(schedule)
      setSchedule(result.schedule)
      setSaved(true)
    } catch (failure) {
      setError(deliveryErrorMessage(getApiError(failure).message) || 'Could not save your work schedule.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass = 'mt-1.5 w-full rounded-xl border border-[#EFE5DA] bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/10'

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-sm font-bold text-[#C2410C]">Partner preferences</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Settings</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          Set your regular shift once. While the partner app is open, availability follows these hours automatically.
        </p>
      </header>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      {saved && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">Work schedule saved.</div>}

      {loading ? (
        <div role="status" className="rounded-2xl border border-[#F1E8DF] bg-white p-6 text-sm text-slate-500">Loading your settings…</div>
      ) : (
        <form onSubmit={(event) => void save(event)} className="space-y-5">
          <section className="rounded-3xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div className="flex gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#FFF1E4] text-[#C2410C]"><CustomerIcon name="clock" className="h-5 w-5" /></span>
                <div>
                  <h2 className="font-extrabold text-slate-900">Automatic availability</h2>
                  <p className="mt-1 max-w-lg text-sm leading-5 text-slate-600">Go online when your shift starts and offline when it ends or on your days off.</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={schedule.enabled}
                aria-label="Enable automatic availability"
                onClick={() => { setSaved(false); setSchedule((current) => ({ ...current, enabled: !current.enabled })) }}
                className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 ${schedule.enabled ? 'bg-[#F25C05]' : 'bg-stone-300'}`}
              >
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${schedule.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            {schedule.enabled && <p className="mt-4 rounded-xl bg-[#FFF8F1] px-3.5 py-3 text-xs leading-5 text-[#8A3B0B]">Keep this app open during your shift for automatic GPS location updates. Allow location access when your browser asks. You can switch off manually; automatic online will resume at your next scheduled shift.</p>}
          </section>

          <section className="rounded-3xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-7">
            <h2 className="font-extrabold text-slate-900">Working days</h2>
            <p className="mt-1 text-sm text-slate-600">Select your regular working days. Leave off days unselected.</p>
            <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
              {DAYS.map((day) => {
                const selected = schedule.working_days.includes(day.value)
                return <button key={day.value} type="button" aria-pressed={selected} aria-label={`${day.full}: ${selected ? 'working day' : 'day off'}`} onClick={() => toggleDay(day.value)} className={`rounded-xl border px-2 py-3 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${selected ? 'border-[#F25C05] bg-[#FFF1E4] text-[#C2410C]' : 'border-[#EFE5DA] bg-[#FAF7F3] text-slate-500 hover:bg-[#FFF8F1]'}`}>{day.short}</button>
              })}
            </div>
          </section>

          <section className="rounded-3xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)] sm:p-7">
            <h2 className="font-extrabold text-slate-900">Shift hours</h2>
            <p className="mt-1 text-sm text-slate-600">Times use India Standard Time (IST).</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">Start time<input required type="time" value={schedule.start_time} onChange={(event) => { setSaved(false); setSchedule({ ...schedule, start_time: event.target.value }) }} className={inputClass} /></label>
              <label className="text-sm font-semibold text-slate-700">End time<input required type="time" value={schedule.end_time} onChange={(event) => { setSaved(false); setSchedule({ ...schedule, end_time: event.target.value }) }} className={inputClass} /></label>
            </div>
          </section>

          {schedule.enabled && schedule.working_days.length === 0 && <p role="alert" className="text-sm font-semibold text-rose-700">Choose at least one working day to enable the schedule.</p>}
          <div className="flex justify-end">
            <button type="submit" disabled={saving || (schedule.enabled && schedule.working_days.length === 0) || schedule.start_time >= schedule.end_time} className="inline-flex min-w-36 items-center justify-center rounded-xl bg-[#F25C05] px-5 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(242,92,5,0.2)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Save schedule'}</button>
          </div>
        </form>
      )}
    </div>
  )
}

export default PartnerSettingsPage
