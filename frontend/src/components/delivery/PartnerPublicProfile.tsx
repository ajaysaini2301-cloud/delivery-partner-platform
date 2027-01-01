import { useEffect, useState } from 'react'
import { partnerPublicApi } from '../../services/catalogService'
import type { PartnerCard, ServiceMode } from '../../types/delivery'
import { describePrice } from '../../utils/deliveryPresentation'
import { CustomerIcon } from '../customer/CustomerIcons'
import { Card, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

const MODE_LABELS: Record<ServiceMode, string> = {
  on_site: 'At the customer location',
  pickup_drop: 'Pickup & drop',
}

const VEHICLE_LABELS: Record<string, string> = {
  bicycle: 'Bicycle',
  two_wheeler: 'Two-wheeler',
  three_wheeler: 'Three-wheeler',
  car: 'Car',
  van: 'Van',
  truck: 'Truck',
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function formatPartnerSince(value: string | null): string {
  if (!value) return 'Not listed'
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return 'Not listed'
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(date)
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'P'
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

const AVATAR_SIZES = {
  sm: { box: 'h-9 w-9 text-xs', spinner: 'h-3.5 w-3.5' },
  md: { box: 'h-11 w-11 text-sm', spinner: 'h-4 w-4' },
} as const

/** Partner photo loaded from the authenticated public endpoint, falling back to initials. */
export function PartnerAvatar({
  partnerId,
  name,
  hasPhoto = false,
  size = 'md',
}: {
  partnerId: number | null | undefined
  name: string
  hasPhoto?: boolean
  size?: keyof typeof AVATAR_SIZES
}) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const dimensions = AVATAR_SIZES[size]

  useEffect(() => {
    setPhotoUrl(null)
    if (!partnerId || !hasPhoto) {
      setLoading(false)
      return
    }
    let cancelled = false
    let objectUrl: string | null = null
    setLoading(true)
    partnerPublicApi
      .photoBlob(partnerId)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setPhotoUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setPhotoUrl(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [partnerId, hasPhoto])

  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-[#F1E8DF] bg-[#FFF1E4] font-bold text-[#C2410C] ${dimensions.box}`}
    >
      {photoUrl ? (
        <img src={photoUrl} alt={`${name} profile photo`} className="h-full w-full object-cover" />
      ) : loading ? (
        <span
          role="status"
          aria-label={`Loading ${name}'s profile photo`}
          className={`animate-spin rounded-full border-2 border-orange-200 border-t-[#F25C05] ${dimensions.spinner}`}
        />
      ) : (
        <span aria-hidden="true">{initialsFor(name)}</span>
      )}
    </span>
  )
}

export function PartnerVerificationBadges({ card }: { card: PartnerCard | null }) {
  if (!card) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {card.kyc_verified && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
          <CustomerIcon name="check" className="h-3 w-3" /> KYC verified
        </span>
      )}
      {card.service_approved && (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1E4] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
          <CustomerIcon name="check" className="h-3 w-3" /> Service approved
        </span>
      )}
    </span>
  )
}

/** Compact one-line summary of a Partner's public profile. */
export function PartnerProfileSummary({ card }: { card: PartnerCard | null }) {
  if (!card) return null
  return (
    <div className="mt-2 space-y-1 text-xs text-slate-600">
      {card.service_name && (
        <p>
          <span className="font-semibold text-slate-800">{card.service_name}</span> ·{' '}
          {describePrice(card.price_amount, card.price_unit)}
        </p>
      )}
      {card.service_description && <p className="line-clamp-2">{card.service_description}</p>}
      <p>
        {card.experience_years !== null
          ? `${card.experience_years} yrs experience`
          : 'Experience not stated'}{' '}
        · {card.rating_count > 0 ? `${card.rating_avg} ★ (${card.rating_count} reviews)` : 'No reviews yet'} ·{' '}
        {card.completed_jobs} completed
      </p>
      {(card.city || card.state) && <p>{[card.city, card.state].filter(Boolean).join(', ')}</p>}
    </div>
  )
}

/** Full public profile details a Customer can use to compare Partners. */
export function PartnerProfileDetails({ card }: { card: PartnerCard }) {
  const rating =
    card.rating_count > 0
      ? `${card.rating_avg ?? '—'} ★ (${card.rating_count} review${card.rating_count === 1 ? '' : 's'})`
      : 'No reviews yet'
  const vehicle = card.capabilities.vehicle_type
    ? VEHICLE_LABELS[card.capabilities.vehicle_type] ?? card.capabilities.vehicle_type
    : null
  const days = card.working_days.map((day) => DAY_LABELS[day]).filter(Boolean)
  const availability = card.availability_status === 'working'
    ? { label: 'Working on a job', tone: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' }
    : card.availability_status === 'available'
      ? { label: 'Accepting requests', tone: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
      : { label: 'Not available right now', tone: 'bg-stone-100 text-stone-600', dot: 'bg-stone-400' }

  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold ${availability.tone}`}>
        <span className="inline-flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${availability.dot}`} />{availability.label}</span>
        <span className="text-xs font-medium">Current availability can change</span>
      </div>

      <div className="rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#C2410C]">Service</p>
            <p className="mt-0.5 font-semibold text-slate-900">
              {card.service_name ?? 'Service details not published'}
            </p>
            {card.service_mode && (
              <p className="mt-0.5 text-xs text-slate-500">{MODE_LABELS[card.service_mode]}</p>
            )}
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {describePrice(card.price_amount, card.price_unit)}
          </p>
        </div>
        {card.service_description && (
          <div className="mt-3">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">What this partner does</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{card.service_description}</p>
          </div>
        )}
      </div>

      <section className="rounded-xl border border-[#F1E8DF] bg-white p-4" aria-labelledby="partner-booking-steps">
        <h3 id="partner-booking-steps" className="font-bold text-slate-900">How the work goes</h3>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2">
          {[
            ['1', 'Send your request', 'Share the work details and preferred timing.'],
            ['2', 'Choose this partner', 'Review the response and confirm the partner you want.'],
            ['3', 'Agree before work starts', 'Confirm the final price and job details in the platform.'],
            ['4', 'Track and finish', 'Follow progress here, then confirm completion and leave a review.'],
          ].map(([number, title, description]) => (
            <li key={number} className="flex gap-2.5 rounded-lg bg-[#FFF8F1] p-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-xs font-extrabold text-[#C2410C]">{number}</span>
              <span><span className="block text-sm font-semibold text-slate-900">{title}</span><span className="mt-0.5 block text-xs leading-5 text-slate-600">{description}</span></span>
            </li>
          ))}
        </ol>
      </section>

      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Rating</dt>
          <dd className="mt-1 font-semibold text-slate-900">{rating}</dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Completed jobs</dt>
          <dd className="mt-1 font-semibold text-slate-900">{card.completed_jobs}</dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Experience</dt>
          <dd className="mt-1 font-semibold text-slate-900">
            {card.experience_years !== null
              ? `${card.experience_years} years (self-declared)`
              : 'Not stated'}
          </dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Working hours</dt>
          <dd className="mt-1 font-semibold text-slate-900">{card.start_time && card.end_time ? `${card.start_time}–${card.end_time} IST` : card.working_hours || 'Not stated'}</dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Working days</dt>
          <dd className="mt-1 font-semibold text-slate-900">{days.length ? days.join(', ') : 'Not stated'}</dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Service area</dt>
          <dd className="mt-1 font-semibold text-slate-900">
            {card.service_radius_km ? `Within ${card.service_radius_km} km` : 'Area not stated'}
            {(card.city || card.state) && <span className="block text-xs font-normal text-slate-500">{[card.city, card.state].filter(Boolean).join(', ')}</span>}
          </dd>
        </div>
        <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">On the platform since</dt>
          <dd className="mt-1 font-semibold text-slate-900">{formatPartnerSince(card.partner_since)}</dd>
        </div>
        {vehicle && (
          <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Vehicle</dt>
            <dd className="mt-1 font-semibold text-slate-900">{vehicle}</dd>
          </div>
        )}
        {card.capabilities.max_load_kg && (
          <div className="rounded-xl border border-[#F1E8DF] bg-white px-3.5 py-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Maximum load</dt>
            <dd className="mt-1 font-semibold text-slate-900">{card.capabilities.max_load_kg} kg</dd>
          </div>
        )}
      </dl>

      <section className="rounded-xl border border-[#F1E8DF] bg-white p-4" aria-labelledby="partner-reviews-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h3 id="partner-reviews-heading" className="font-bold text-slate-900">Customer reviews</h3><p className="mt-0.5 text-xs text-slate-500">Feedback from completed platform jobs</p></div>
          <p className="text-sm font-bold text-slate-800">{rating}</p>
        </div>
        {card.recent_reviews.length ? (
          <ul className="mt-3 space-y-2">
            {card.recent_reviews.map((review, index) => (
              <li key={`${review.created_at ?? 'review'}-${index}`} className="rounded-lg bg-[#FAF7F3] p-3">
                <p className="text-sm font-bold text-[#C2410C]">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} <span className="text-slate-600">{review.rating}/5</span></p>
                {review.comment && <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-700">“{review.comment}”</p>}
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 rounded-lg bg-[#FAF7F3] px-3 py-3 text-sm text-slate-600">No customer reviews yet.</p>}
      </section>

      {!card.service_approved && (
        <p className="text-xs leading-5 text-slate-500">
          This partner&apos;s service is not currently approved for new matches.
        </p>
      )}
    </div>
  )
}

/** Customer view of the assigned Partner with an expandable public profile. */
export function PartnerProfileCard({
  partnerId,
  name,
  card,
  tone = 'customer',
}: {
  partnerId?: number | null
  name: string
  card: PartnerCard | null
  tone?: DetailTone
}) {
  const [open, setOpen] = useState(false)
  const ui = TONES[tone]

  return (
    <Card tone={tone} title="Your partner">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            <PartnerAvatar
              partnerId={partnerId}
              name={name}
              hasPhoto={card?.has_profile_photo}
            />
            <div className="min-w-0">
              <p className="font-bold text-slate-900">{name}</p>
              <div className="mt-1">
                <PartnerVerificationBadges card={card} />
              </div>
            </div>
          </div>
          {card && !open && <PartnerProfileSummary card={card} />}
          {!card && (
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Public service details for this partner are not available yet.
            </p>
          )}
        </div>
        {card && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            className={ui.secondary}
          >
            {open ? 'Hide profile' : 'View profile'}
          </button>
        )}
      </div>
      {card && open && (
        <div className="mt-4 border-t border-[#F3ECE5] pt-4">
          <PartnerProfileDetails card={card} />
        </div>
      )}
    </Card>
  )
}
