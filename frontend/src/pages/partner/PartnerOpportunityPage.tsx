import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getApiError } from '../../api'
import ChatPanel from '../../components/delivery/ChatPanel'
import RequestAttachmentGallery from '../../components/delivery/RequestAttachmentGallery'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { partnerJobService } from '../../services/deliveryService'
import {
  OFFER_STATUS_LABELS,
  deliveryErrorMessage,
  describeTiming,
  formatDateTime,
  formatMoney,
} from '../../utils/deliveryPresentation'

const card = 'rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]'
const input =
  'mt-1 block w-full rounded-xl border border-[#EFE5DA] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
const primary =
  'rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20 disabled:cursor-not-allowed disabled:opacity-60'
const secondary =
  'rounded-xl border border-[#EFE5DA] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 disabled:cursor-not-allowed disabled:opacity-60'

function PartnerOpportunityPage() {
  const params = useParams()
  const offerId = Number(params.offerId)
  const valid = Number.isInteger(offerId) && offerId > 0
  const { data, error, loading, reload } = usePolling(
    () => (valid ? partnerJobService.getOffer(offerId) : Promise.reject(new Error('offer_not_found'))),
    10000,
    [offerId],
  )
  const [amount, setAmount] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  if (loading && !data) return <LoadingCard label="Loading request…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />
  if (!data) return null

  const amountValue = amount ?? data.quote_amount ?? ''
  const messageValue = message ?? data.message ?? ''
  const interested = data.offer_status === 'interested' || data.offer_status === 'standby'
  const severalPartners = data.accept_behaviour === 'interest'

  async function act(action: () => Promise<unknown>, success: string) {
    if (busy) return
    setBusy(true)
    setActionError('')
    setNotice('')
    try {
      await action()
      setNotice(success)
      setAmount(null)
      setMessage(null)
      reload()
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reload()
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void act(
      () => partnerJobService.accept(offerId, amountValue.trim(), messageValue.trim()),
      severalPartners
        ? interested
          ? 'Your quote was updated.'
          : 'Accepted. The customer can message you and confirm one of the partners who accepted.'
        : 'Accepted. You are connected with the customer.',
    )
  }

  return (
    <div className="space-y-5">
      <Link to="/partner/offers" className="text-sm font-semibold text-[#C2410C] hover:text-[#9A3412] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30">
        ← Back to offers
      </Link>
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {data.service_label}
              {data.service_name ? ` · ${data.service_name}` : ''} · Request #{data.request_id} · from {data.customer_name}
            </p>
            <h1 className="mt-1 text-xl font-semibold text-slate-900">{data.title}</h1>
          </div>
          <span className="rounded-full bg-[#FFF1E4] px-2.5 py-1 text-xs font-semibold text-[#C2410C]">
            {OFFER_STATUS_LABELS[data.offer_status] ?? data.offer_status}
          </span>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{data.details}</p>
        <RequestAttachmentGallery requestId={data.request_id} attachments={data.attachments ?? []} />
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Area</dt>
            <dd>
              {data.work_locality}
              {data.distance_km !== null && ` · ${data.distance_km} km from your base`}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">When</dt>
            <dd>{describeTiming(data.timing)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer budget</dt>
            <dd>{data.budget ? formatMoney(data.budget) : 'Open to quotes'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Invitation</dt>
            <dd>Open until {formatDateTime(data.expires_at)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-slate-500">The exact address is shared only if the customer selects you.</p>
      </section>

      {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</div>}

      {data.is_connected && (
        <section className={card}>
          <h2 className="font-semibold text-slate-900">You are connected with the customer</h2>
          <p className="mt-1 text-sm text-slate-600">Agree on the terms with the customer to book the job.</p>
          <Link to={`/partner/deliveries/${data.request_id}`} className={`mt-3 inline-block ${primary}`}>
            Open job
          </Link>
        </section>
      )}

      {data.offer_status === 'standby' && (
        <p className="rounded-xl border border-orange-200 bg-[#FFF8F1] px-4 py-3 text-sm text-[#9A3412]">
          The customer is currently talking terms with another partner. You stay on standby and can be selected if that does not work out.
        </p>
      )}

      {data.can_accept && (
        <section className={card}>
          <h2 className="font-semibold text-slate-900">{interested ? 'Update your quote' : 'Can you do this work?'}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {severalPartners
              ? 'This request was sent to several partners. If you accept, the customer compares and confirms one. '
              : 'This request was sent only to you. Accepting connects you with the customer. '}
            Price, dates and scope are then agreed together.
          </p>
          <form onSubmit={submit} className="mt-3 space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              Your quote in Rs (optional)
              <input className={`${input} sm:w-48`} inputMode="decimal" value={amountValue} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Message to the customer (optional)
              <textarea className={input} rows={3} maxLength={1000} value={messageValue} onChange={(e) => setMessage(e.target.value)} placeholder="What is included, when you can visit, questions about the work." />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className={primary}>
                {interested ? 'Update quote' : 'Accept request'}
              </button>
              {data.can_decline && (
                <button type="button" disabled={busy} className={secondary} onClick={() => void act(() => partnerJobService.decline(offerId), 'Invitation declined.')}>
                  Not for me
                </button>
              )}
              {data.can_withdraw_interest && (
                <button type="button" disabled={busy} className={secondary} onClick={() => void act(() => partnerJobService.withdrawInterest(offerId), 'Acceptance withdrawn.')}>
                  Withdraw acceptance
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {!data.can_accept && !data.is_connected && data.offer_status !== 'standby' && (
        <p className="rounded-xl border border-[#F1E8DF] bg-[#FAF7F3] px-4 py-3 text-sm text-slate-600">This request is no longer open to you.</p>
      )}

      {interested && (
        <ChatPanel
          requestId={data.request_id}
          canSend={data.can_message}
          title="Messages with the customer"
          hint="Ask questions before committing. Contact details are not shared; keep communication on the platform."
          closedLabel="Messaging is closed for this request."
        />
      )}
    </div>
  )
}

export default PartnerOpportunityPage
