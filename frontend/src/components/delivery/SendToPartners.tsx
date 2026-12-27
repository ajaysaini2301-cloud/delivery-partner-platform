import { useState } from 'react'
import { getApiError } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { matchingApi } from '../../services/catalogService'
import type { DeliveryDetail } from '../../types/delivery'
import { OFFER_STATUS_LABELS, deliveryErrorMessage } from '../../utils/deliveryPresentation'
import { CustomerIcon } from '../customer/CustomerIcons'
import { PartnerSummary } from './ResponsesPanel'
import { Card, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

type SendMode = 'single' | 'multiple' | 'broadcast'

/**
 * Shows Partners whose Admin-approved service matches the request and lets the Customer choose:
 * send to one Partner, send to up to five, or (pickup-drop only) broadcast to nearby online Partners.
 */
function ManualSendToPartners({ delivery, tone, onSent }: { delivery: DeliveryDetail; tone: DetailTone; onSent: () => void }) {
  const ui = TONES[tone]
  const limits = delivery.send_limits
  const lockedMode: SendMode | null =
    limits?.mode === 'single' || limits?.mode === 'multiple' || limits?.mode === 'broadcast'
      ? limits.mode
      : null
  const route = delivery.location_model === 'route'
  const canSendChosen = delivery.allowed_actions.includes('send_to_partners')
  const canBroadcast = delivery.allowed_actions.includes('broadcast')
  const [mode, setMode] = useState<SendMode>(lockedMode ?? 'single')
  const [radius, setRadius] = useState(10)
  const [selected, setSelected] = useState<number[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const { data, error: loadError, loading, reload } = usePolling(
    () => matchingApi.matches(delivery.id, radius),
    20000,
    [delivery.id, radius],
  )

  if (!canSendChosen && !canBroadcast) return null
  const activeMode: SendMode = lockedMode ?? mode
  const remaining = limits?.remaining ?? 5
  const max = activeMode === 'single' ? Math.min(1, remaining) : remaining
  const partners = data?.partners ?? []

  function toggle(partnerId: number) {
    setSelected((current) => {
      if (current.includes(partnerId)) return current.filter((id) => id !== partnerId)
      if (activeMode === 'single') return [partnerId]
      return current.length >= max ? current : [...current, partnerId]
    })
  }

  async function send() {
    if (sending) return
    setSending(true)
    setError('')
    setNotice('')
    try {
      const result = await matchingApi.send(delivery.id, activeMode, selected, radius)
      setSelected([])
      setNotice(
        activeMode === 'broadcast'
          ? `Sent to ${result.offers_sent} nearby online partner${result.offers_sent === 1 ? '' : 's'}. The first to accept is connected.`
          : `Sent to ${result.offers_sent} partner${result.offers_sent === 1 ? '' : 's'}. You will be notified when they reply.`,
      )
      onSent()
      reload()
    } catch (failure) {
      setError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSending(false)
    }
  }

  const option = (value: SendMode, title: string, hint: string, disabled = false) => (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${
        activeMode === value ? 'border-[#F25C05] bg-[#FFF7F1]' : 'border-slate-200'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <input
        type="radio"
        name={`send_mode_${delivery.id}`}
        className="mt-0.5 accent-[#F25C05]"
        checked={activeMode === value}
        disabled={disabled || lockedMode !== null}
        onChange={() => { setMode(value); setSelected([]) }}
      />
      <span>
        <span className="font-semibold text-slate-900">{title}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  )

  return (
    <Card tone={tone} title="Choose partners">
      <p className="text-sm text-slate-600">
        These partners have an admin-approved service that matches your request, cover this area and are available.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {option('single', 'One partner', 'They accept or decline. If they decline, choose another.')}
        {option('multiple', 'Up to 5 partners', 'Those who accept are listed; you confirm one.')}
        {route && option('broadcast', 'All nearby online', 'First partner to accept is connected.', !canBroadcast && lockedMode !== 'broadcast')}
      </div>
      {lockedMode && (
        <p className="mt-2 text-xs text-slate-500">
          This request was sent using this option, so it stays the same.
          {lockedMode !== 'broadcast' && ` You can choose ${remaining} more now.`}
        </p>
      )}

      <label className="mt-4 block text-sm font-semibold text-slate-700">
        Search radius: {radius} km
        <input type="range" min={1} max={50} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="mt-2 block w-full accent-[#F25C05]" />
      </label>

      {activeMode !== 'broadcast' && (
        <div className="mt-4">
          {loading && !data && <p className="text-sm text-slate-500">Finding matching partners…</p>}
          {loadError && !data && <p role="alert" className="text-sm text-rose-700">{deliveryErrorMessage(loadError)}</p>}
          {data && partners.length === 0 && (
            <p className="rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] px-4 py-3 text-sm text-slate-600">
              No matching partners right now. Try a larger radius, add more detail to your description, or check back later.
            </p>
          )}
          <ul className="space-y-2">
            {partners.map((partner) => {
              const already = partner.offer_status !== null && partner.offer_status !== 'expired'
              const checked = selected.includes(partner.partner_id)
              return (
                <li key={partner.partner_id}>
                  <label className={`flex items-start gap-3 rounded-xl border p-3 ${checked ? 'border-[#F25C05] bg-[#FFF9F4]' : 'border-slate-200'} ${already ? 'opacity-70' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      className="mt-1 accent-[#F25C05]"
                      checked={checked}
                      disabled={already || !canSendChosen || (!checked && activeMode !== 'single' && selected.length >= max)}
                      onChange={() => toggle(partner.partner_id)}
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-bold text-slate-900">{partner.display_name}</span>
                      {partner.kyc_verified && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <CustomerIcon name="check" className="h-3 w-3" /> KYC verified
                        </span>
                      )}
                      <span className="ml-2 text-xs text-slate-500">{partner.distance_km} km</span>
                      {already && (
                        <span className="ml-2 text-xs font-semibold text-slate-600">
                          · {OFFER_STATUS_LABELS[partner.offer_status ?? ''] ?? partner.offer_status}
                        </span>
                      )}
                      <PartnerSummary card={partner} />
                      {partner.matched_words.length > 0 && (
                        <span className="mt-1 block text-xs text-slate-500">Matches your request: {partner.matched_words.join(', ')}</span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}
      <button
        type="button"
        className={`mt-4 ${ui.primary}`}
        disabled={sending || (activeMode === 'broadcast' ? !canBroadcast : selected.length === 0 || !canSendChosen)}
        onClick={() => void send()}
      >
        {sending
          ? 'Sending…'
          : activeMode === 'broadcast'
            ? 'Broadcast to nearby online partners'
            : `Send to ${selected.length || ''} selected partner${selected.length === 1 ? '' : 's'}`}
      </button>
    </Card>
  )
}

function ServiceAutoSendNotice({ delivery, tone }: { delivery: DeliveryDetail; tone: DetailTone }) {
  const sent = delivery.offers?.length ?? delivery.send_limits?.live ?? 0
  return (
    <Card tone={tone} title="Service request auto-sent">
      <p className="text-sm text-slate-700">
        Selected service: <strong className="font-bold text-slate-900">{delivery.service_name}</strong>
      </p>
      <p className="mt-2 text-sm text-slate-600">
        This request was sent automatically to every available eligible partner offering this service.
        {sent > 0
          ? ` ${sent} partner${sent === 1 ? '' : 's'} received it.`
          : ' No eligible partner was available at the moment it was created.'}
      </p>
      <p className="mt-2 text-sm text-slate-600">
        {delivery.location_model === 'route'
          ? 'The first partner to accept will be connected to your request.'
          : 'Partners who accept will appear in partner replies so you can compare and confirm one.'}
      </p>
    </Card>
  )
}

function SendToPartners({ delivery, tone, onSent }: { delivery: DeliveryDetail; tone: DetailTone; onSent: () => void }) {
  if (delivery.service_key) {
    return <ServiceAutoSendNotice delivery={delivery} tone={tone} />
  }
  return <ManualSendToPartners delivery={delivery} tone={tone} onSent={onSent} />
}

export default SendToPartners
