import { useState } from 'react'
import { usePolling } from '../../hooks/usePolling'
import { customerService } from '../../services/deliveryService'
import type {
  DeliveryDetail,
  ServicePartnerItem,
  ServicePartnerSort,
} from '../../types/delivery'
import { OFFER_STATUS_LABELS, deliveryErrorMessage } from '../../utils/deliveryPresentation'
import {
  PartnerAvatar,
  PartnerProfileDetails,
  PartnerProfileSummary,
  PartnerVerificationBadges,
} from './PartnerPublicProfile'
import { Card, Countdown, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

const SORT_OPTIONS: Array<{ value: ServicePartnerSort; label: string }> = [
  { value: 'nearby', label: 'Nearest first' },
  { value: 'fee_asc', label: 'Lowest price first' },
  { value: 'fee_desc', label: 'Highest price first' },
  { value: 'best_profile', label: 'Best profile' },
  { value: 'best_reviews', label: 'Best reviews' },
]

const DISTANCE_OPTIONS = [
  { value: '', label: 'Any distance' },
  { value: '5', label: 'Within 5 km' },
  { value: '10', label: 'Within 10 km' },
  { value: '25', label: 'Within 25 km' },
  { value: '50', label: 'Within 50 km' },
]

const INELIGIBLE_REASON_LABELS: Record<string, string> = {
  partner_not_available: 'Not available right now',
  service_not_active: 'Not accepting this service right now',
  partner_not_online: 'Offline right now',
  partner_busy: 'Busy on another job',
  partner_at_capacity: 'At capacity right now',
  request_not_open: 'Request is no longer open',
  offer_pending: 'Waiting for their reply',
  offer_already_active: 'Another partner is being contacted',
  offer_declined: 'Declined this request',
  offer_already_accepted: 'Already accepted',
}

function unavailableLabel(reason: string | null): string {
  if (!reason) return 'Not available right now'
  return INELIGIBLE_REASON_LABELS[reason] ?? 'Not available right now'
}

function unavailableTone(reason: string | null): string {
  if (reason === 'offer_pending' || reason === 'offer_already_active') {
    return 'bg-amber-50 text-amber-800'
  }
  if (reason === 'offer_declined' || reason === 'service_not_active' || reason === 'partner_not_available') {
    return 'bg-rose-50 text-rose-700'
  }
  return 'bg-stone-100 text-stone-700'
}

interface ServicePartnerPickerProps {
  delivery: DeliveryDetail
  tone: DetailTone
  busy: boolean
  onSelect: (partner: ServicePartnerItem) => Promise<boolean>
}

/**
 * Customer Partner selection for service-linked requests after posting:
 * shows every approved Partner offering the service with privacy-safe profile cards,
 * lets the Customer filter/sort and contact exactly one available Partner at a time.
 */
function ServicePartnerPicker({ delivery, tone, busy, onSelect }: ServicePartnerPickerProps) {
  const ui = TONES[tone]
  const [sort, setSort] = useState<ServicePartnerSort>('nearby')
  const [maxDistance, setMaxDistance] = useState('')
  const [openProfile, setOpenProfile] = useState<number | null>(null)
  const [selectingId, setSelectingId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')

  const { data, error, loading, refreshing, reload } = usePolling(
    () =>
      customerService.listServicePartners(delivery.id, {
        max_distance_km: maxDistance === '' ? undefined : Number(maxDistance),
        sort,
      }),
    15000,
    [delivery.id, sort, maxDistance],
  )

  const partners = data?.partners ?? []
  const activeOffer = data?.active_offer ?? null
  const serviceName = data?.service_name ?? delivery.service_name ?? 'this service'
  const selectableCount = partners.filter((partner) => partner.selectable).length

  async function choose(partner: ServicePartnerItem) {
    if (busy || selectingId !== null || !partner.selectable) return
    setActionError('')
    setSelectingId(partner.partner_id)
    try {
      const ok = await onSelect(partner)
      if (ok) {
        setOpenProfile(null)
        reload()
      }
    } catch {
      setActionError(deliveryErrorMessage('request_failed'))
    } finally {
      setSelectingId(null)
    }
  }

  return (
    <Card tone={tone} title={`Choose 1 partner for ${serviceName}`}>
      <p className="text-sm leading-6 text-slate-600">
        Only one partner is contacted at a time. Pick a partner to send this request to; if they
        decline or the offer expires, you can choose another.
      </p>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        Profiles show first name, city, distance and service details only. Contact details stay
        private until you connect.
      </p>

      {activeOffer && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <p className="font-bold">Request sent to {activeOffer.partner_name}</p>
          <p className="mt-0.5 text-xs leading-5 text-amber-900">
            {activeOffer.status === 'pending'
              ? `Waiting for ${activeOffer.partner_name} to accept or decline. You can choose another partner only after they decline or the offer expires.`
              : `${OFFER_STATUS_LABELS[activeOffer.status] ?? activeOffer.status}.`}
          </p>
          {activeOffer.expires_at && (
            <p className="mt-1 text-xs text-amber-800">
              <Countdown
                expiresAt={activeOffer.expires_at}
                prefix="Offer expires in "
                expiredLabel="Offer expired"
              />
            </p>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-600">
          Sort by
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as ServicePartnerSort)}
            className={`mt-1 block w-full ${ui.input}`}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Maximum distance
          <select
            value={maxDistance}
            onChange={(event) => setMaxDistance(event.target.value)}
            className={`mt-1 block w-full ${ui.input}`}
          >
            {DISTANCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500" role="status">
          {loading && !data
            ? 'Loading partners…'
            : data
              ? `${partners.length} partner${partners.length === 1 ? '' : 's'} offering ${serviceName}${
                  data.radius_km !== null ? ` within ${data.radius_km} km` : ''
                }${activeOffer ? '' : ` · ${selectableCount} available to select`}`
              : ''}
        </p>
        <button
          type="button"
          onClick={reload}
          disabled={refreshing || loading}
          className={ui.secondary}
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && !data && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <p>Could not load partners. {deliveryErrorMessage(error)}</p>
          <button
            type="button"
            onClick={reload}
            className="mt-2 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
          >
            Try again
          </button>
        </div>
      )}

      {error && data && (
        <p role="alert" className="mt-3 text-xs text-rose-700">
          Could not refresh partners. {deliveryErrorMessage(error)}
        </p>
      )}

      {loading && !data && (
        <p className="mt-3 rounded-xl border border-dashed border-[#EFE5DA] bg-[#FAF7F3] px-4 py-3 text-sm text-slate-600">
          Loading partners offering {serviceName}…
        </p>
      )}

      {data && partners.length === 0 && (
        <p className="mt-3 rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-3 text-sm leading-6 text-slate-600">
          No partners offer this service{maxDistance ? ` within ${maxDistance} km` : ' in your area'}{' '}
          right now.{' '}
          {maxDistance
            ? 'Try a larger distance or check back later.'
            : 'Please check back later.'}
        </p>
      )}

      {partners.length > 0 && (
        <ul className="mt-4 space-y-3">
          {partners.map((partner) => {
            const profileOpen = openProfile === partner.partner_id
            const selecting = selectingId === partner.partner_id
            const disabledReason = partner.selectable ? null : unavailableLabel(partner.ineligible_reason)
            return (
              <li
                key={partner.partner_id}
                className={`rounded-2xl border p-4 ${
                  partner.selectable
                    ? 'border-[#F1E8DF] bg-white'
                    : 'border-slate-200 bg-slate-50/80'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <PartnerAvatar
                      partnerId={partner.partner_id}
                      name={partner.display_name}
                      hasPhoto={partner.has_profile_photo}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                        {partner.display_name}
                        <PartnerVerificationBadges card={partner} />
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        {partner.distance_km !== null && <span>{partner.distance_km} km away</span>}
                        {(partner.city || partner.state) && (
                          <span>{[partner.city, partner.state].filter(Boolean).join(', ')}</span>
                        )}
                      </p>
                    </div>
                  </div>
                  {partner.selectable ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Available
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${unavailableTone(partner.ineligible_reason)}`}
                    >
                      {disabledReason}
                    </span>
                  )}
                </div>

                <PartnerProfileSummary card={partner} />

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!partner.selectable || busy || selectingId !== null}
                    onClick={() => void choose(partner)}
                    className={ui.primary}
                    aria-label={`Select ${partner.display_name}`}
                  >
                    {selecting ? 'Sending request…' : 'Select partner'}
                  </button>
                  <button
                    type="button"
                    aria-expanded={profileOpen}
                    onClick={() =>
                      setOpenProfile((current) =>
                        current === partner.partner_id ? null : partner.partner_id,
                      )
                    }
                    className={ui.secondary}
                  >
                    {profileOpen ? 'Hide profile' : 'View profile'}
                  </button>
                </div>

                {profileOpen && (
                  <div className="mt-3 rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] p-3">
                    <PartnerProfileDetails card={partner} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {actionError && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {actionError}
        </p>
      )}
    </Card>
  )
}

export default ServicePartnerPicker
