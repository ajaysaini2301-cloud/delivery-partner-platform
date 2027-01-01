import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { getApiError } from '../../api'
import { customerService, deliveryService, partnerJobService } from '../../services/deliveryService'
import type { AgreementInput, AgreementVersion, DeliveryDetail } from '../../types/delivery'
import {
  EVENT_LABELS,
  MATERIALS_LABELS,
  TERMINAL_STATUSES,
  deliveryErrorMessage,
  describeTiming,
  formatDateTime,
  formatMoney,
  googleMapsDirectionsUrl,
} from '../../utils/deliveryPresentation'
import ConfirmDialog from '../common/ConfirmDialog'
import ChatPanel from './ChatPanel'
import ResponsesPanel from './ResponsesPanel'
import SendToPartners from './SendToPartners'
import ServicePartnerPicker from './ServicePartnerPicker'
import DeliveryStatusBadge from './DeliveryStatusBadge'
import { PartnerProfileCard } from './PartnerPublicProfile'
import RequestAttachmentGallery from './RequestAttachmentGallery'
import { ReportProblemPanel, ReviewPanel } from './RequestFeedback'
import { Card, Countdown, Field, TONES, UpdatedIndicator } from './detailUi'
import type { DetailTone } from './detailUi'

type ConfirmKind = 'release' | 'withdraw' | 'cancel'
const CONFIRM_ACTION: Record<ConfirmKind, string> = { release: 'release_partner', withdraw: 'withdraw', cancel: 'cancel' }

interface QuoteRequestDetailProps {
  data: DeliveryDetail
  reload: () => void
  lastUpdated: number | null
  refreshing: boolean
}

function toLocalInput(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function TermsView({ terms }: { terms: AgreementVersion }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      <Field label="Price" value={<span className="font-bold">{formatMoney(terms.price)}</span>} />
      <Field label="Start" value={terms.start_at ? formatDateTime(terms.start_at) : 'Not set'} />
      <Field label="Expected completion" value={terms.expected_completion_date ?? 'Not set'} />
      <Field label="Materials" value={terms.materials ? MATERIALS_LABELS[terms.materials] : 'Not specified'} />
      <div className="sm:col-span-2">
        <Field label="Scope of work" value={<span className="whitespace-pre-wrap">{terms.scope}</span>} />
      </div>
      {terms.extra_terms && (
        <div className="sm:col-span-2">
          <Field label="Other terms" value={<span className="whitespace-pre-wrap">{terms.extra_terms}</span>} />
        </div>
      )}
    </dl>
  )
}

function TermsForm({
  tone,
  initial,
  busy,
  onSubmit,
  onCancel,
}: {
  tone: DetailTone
  initial: { price: string; scope: string; start_at: string | null; expected: string | null; materials: string | null; extra: string | null }
  busy: boolean
  onSubmit: (input: AgreementInput) => void
  onCancel?: () => void
}) {
  const ui = TONES[tone]
  const [price, setPrice] = useState(initial.price)
  const [scope, setScope] = useState(initial.scope)
  const [start, setStart] = useState(toLocalInput(initial.start_at))
  const [expected, setExpected] = useState(initial.expected ?? '')
  const [materials, setMaterials] = useState(initial.materials ?? '')
  const [extra, setExtra] = useState(initial.extra ?? '')

  function submit(event: FormEvent) {
    event.preventDefault()
    const input: AgreementInput = { price: price.trim(), scope: scope.trim() }
    if (start) input.start_at = new Date(start).toISOString()
    if (expected) input.expected_completion_date = expected
    if (materials) input.materials = materials as AgreementInput['materials']
    if (extra.trim()) input.extra_terms = extra.trim()
    onSubmit(input)
  }

  const label = 'block text-sm font-semibold text-slate-700'
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Price (Rs)
          <input required inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={`mt-1 block w-full ${ui.input}`} />
        </label>
        <label className={label}>
          Materials
          <select value={materials} onChange={(e) => setMaterials(e.target.value)} className={`mt-1 block w-full ${ui.input}`}>
            <option value="">Not specified</option>
            <option value="customer">Customer provides</option>
            <option value="partner">Partner provides</option>
            <option value="shared">Shared (explain in terms)</option>
          </select>
        </label>
        <label className={label}>
          Start (optional)
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className={`mt-1 block w-full ${ui.input}`} />
        </label>
        <label className={label}>
          Expected completion (optional)
          <input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} className={`mt-1 block w-full ${ui.input}`} />
        </label>
      </div>
      <label className={label}>
        Scope of work
        <textarea required minLength={10} maxLength={3000} rows={4} value={scope} onChange={(e) => setScope(e.target.value)} className={`mt-1 block w-full ${ui.input}`} />
      </label>
      <label className={label}>
        Other terms (optional)
        <textarea maxLength={2000} rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} className={`mt-1 block w-full ${ui.input}`} placeholder="Warranty, clean-up, visits, payment timing agreed between you…" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || scope.trim().length < 10 || !price.trim()} className={ui.primary}>
          Send proposal
        </button>
        {onCancel && (
          <button type="button" className={ui.secondary} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

function QuoteRequestDetail({ data, reload, lastUpdated, refreshing }: QuoteRequestDetailProps) {
  const isCustomer = data.viewer_role === 'customer'
  const tone: DetailTone = isCustomer ? 'customer' : 'partner'
  const ui = TONES[tone]
  const can = (name: string) => data.allowed_actions.includes(name)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [showTermsForm, setShowTermsForm] = useState(false)
  const [note, setNote] = useState('')
  const [completionNote, setCompletionNote] = useState('')
  const [issue, setIssue] = useState('')
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null)
  const [reason, setReason] = useState('')
  const [confirmError, setConfirmError] = useState('')
  const offers = data.offers ?? []
  const threadOffers = offers.filter((o) => o.status === 'interested' || o.status === 'standby')
  const [chosenThread, setChosenThread] = useState<number | undefined>(undefined)
  const connectedPartnerId = isCustomer ? data.counterpart?.id : undefined
  const activeThread = isCustomer ? chosenThread ?? connectedPartnerId ?? threadOffers[0]?.partner_id : undefined
  const agreement = data.agreement
  const pending = agreement?.pending ?? null
  const current = agreement?.current ?? null

  async function run(action: () => Promise<unknown>, successText = 'Done.') {
    if (busy) return false
    setBusy(true)
    setActionError('')
    setSuccessMessage('')
    try {
      await action()
      reload()
      setSuccessMessage(successText)
      return true
    } catch (failure) {
      setActionError(deliveryErrorMessage(getApiError(failure).message))
      reload()
      return false
    } finally {
      setBusy(false)
    }
  }

  const reasonRequired = confirmKind !== null && data.action_requirements[CONFIRM_ACTION[confirmKind]] === 'reason_required'

  async function performConfirmed() {
    if (!confirmKind || busy) return
    if (reasonRequired && !reason.trim()) {
      setConfirmError(deliveryErrorMessage('reason_required'))
      return
    }
    const kind = confirmKind
    const ok = await run(
      () =>
        kind === 'release'
          ? customerService.releasePartner(data.id, reason.trim())
          : kind === 'withdraw'
            ? partnerJobService.withdraw(data.id, reason.trim())
            : customerService.cancel(data.id, reason.trim()),
      kind === 'release' ? 'Partner released. Other interested partners can be selected again.' : kind === 'withdraw' ? 'You withdrew from this job.' : 'Request cancelled.',
    )
    if (ok) {
      setConfirmKind(null)
      setReason('')
    }
  }

  const listPath = isCustomer ? '/customer/requests' : '/partner/deliveries'
  const showLocation = data.work_address && data.work_latitude !== undefined && data.work_longitude !== undefined
  const confirmCopy: Record<ConfirmKind, { title: string; description: string; label: string }> = {
    release: { title: 'Release this partner?', description: 'The request reopens and partners on standby become selectable again.', label: 'Release partner' },
    withdraw: { title: 'Withdraw from this job?', description: 'The customer can then choose another partner.', label: 'Withdraw' },
    cancel: { title: 'Cancel this request?', description: 'This closes the request for everyone.', label: 'Cancel request' },
  }
  const termsInitial = {
    price: (pending ?? current)?.price ?? data.current_price ?? '',
    scope: (pending ?? current)?.scope ?? data.details ?? '',
    start_at: (pending ?? current)?.start_at ?? data.timing.scheduled_at,
    expected: (pending ?? current)?.expected_completion_date ?? null,
    materials: (pending ?? current)?.materials ?? null,
    extra: (pending ?? current)?.extra_terms ?? null,
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={listPath} className={ui.link}>
          ← {isCustomer ? 'Back to My Orders' : 'Back to jobs'}
        </Link>
        <UpdatedIndicator lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={reload} />
      </div>

      <section className={ui.card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={ui.eyebrow}>
              {data.service_label} · Request #{data.id}
            </p>
            <h1 className="mt-1 break-words text-xl font-extrabold tracking-tight text-slate-900">{data.title}</h1>
          </div>
          <DeliveryStatusBadge status={data.status} />
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{data.details}</p>
        <RequestAttachmentGallery requestId={data.id} attachments={data.attachments ?? []} />
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Work location" value={data.work_address ?? data.work_locality} />
          {data.service_name && <Field label="Selected service" value={data.service_name} />}
          <Field label="When" value={describeTiming(data.timing)} />
          <Field label="Budget" value={data.initial_price ? formatMoney(data.initial_price) : 'Open to quotes'} />
          <Field
            label={data.agreed_price ? 'Agreed price' : 'Latest proposal'}
            value={<span className="font-bold text-slate-900">{formatMoney(data.agreed_price ?? pending?.price ?? null)}</span>}
          />
          <Field label={isCustomer ? 'Partner' : 'Customer'} value={data.counterpart?.name ?? 'Not selected yet'} />
          {data.cancel_reason && <Field label="Cancellation reason" value={data.cancel_reason} />}
        </dl>
        {showLocation && (
          <a
            className={`mt-4 inline-block ${ui.link}`}
            href={googleMapsDirectionsUrl(data.work_latitude as number, data.work_longitude as number)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open work location in Google Maps ↗
          </a>
        )}
      </section>

      {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}
      {successMessage && (
        <div role="status" aria-live="polite" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          {successMessage}
        </div>
      )}

      {data.status === 'open' && isCustomer && (
        <p className={ui.notice}>
          <Countdown expiresAt={data.expires_at} prefix="Request open for " expiredLabel="Expired" />
        </p>
      )}

      {data.status === 'reserved' && data.reservation_expires_at && (
        <p className={ui.notice}>
          <Countdown expiresAt={data.reservation_expires_at} prefix="Agree on the terms within " expiredLabel="Agreement window ended" />
        </p>
      )}

      {isCustomer && data.counterpart && (
        <PartnerProfileCard
          partnerId={data.counterpart.id}
          name={data.counterpart.name}
          card={data.partner_service ?? null}
          tone={tone}
        />
      )}

      {isCustomer && data.service_key ? (
        data.status === 'open' && (
          <ServicePartnerPicker
            delivery={data}
            tone={tone}
            busy={busy}
            onSelect={(partner) =>
              run(
                () => customerService.selectServicePartner(data.id, partner.partner_id),
                `Request sent to ${partner.display_name}. Waiting for their reply.`,
              )
            }
          />
        )
      ) : (
        <>
          {isCustomer && (
            <ResponsesPanel
              delivery={data}
              tone={tone}
              busy={busy}
              activeThread={activeThread}
              onSelect={(offer) => void run(() => customerService.selectPartner(data.id, offer.id), `${offer.partner_name} confirmed. Now agree on the terms.`)}
              onRemove={(offer) => void run(() => customerService.removeOffer(data.id, offer.id), `${offer.partner_name} removed from this request.`)}
              onMessage={(partnerId) => setChosenThread(partnerId)}
            />
          )}

          {isCustomer && data.status === 'open' && <SendToPartners delivery={data} tone={tone} onSent={reload} />}
        </>
      )}

      {agreement && (
        <Card tone={tone} title={current ? 'Agreement' : 'Agree on the terms'}>
          {current && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-emerald-700">
                Agreed by both · version {current.version}
              </p>
              <TermsView terms={current} />
            </div>
          )}
          {pending && (
            <div className={`rounded-xl border border-amber-200 bg-amber-50/60 p-4 ${current ? 'mt-4' : ''}`}>
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-amber-800">
                {current ? 'Proposed change' : 'Proposal'} · version {pending.version} · by {pending.proposer_role === data.viewer_role ? 'you' : pending.proposer_role}
              </p>
              <TermsView terms={pending} />
              {can('accept_terms') && (
                <button
                  type="button"
                  disabled={busy}
                  className={`mt-4 ${ui.primary}`}
                  onClick={() => void run(() => deliveryService.acceptTerms(data.id, pending.version), current ? 'Amendment accepted.' : 'Agreement confirmed. The job is booked.')}
                >
                  Accept these terms
                </button>
              )}
              {!can('accept_terms') && pending.proposer_role === data.viewer_role && (
                <p className="mt-3 text-sm text-slate-600">Waiting for the other party to accept or propose changes.</p>
              )}
            </div>
          )}
          {!pending && !current && <p className="text-sm text-slate-600">No terms proposed yet. Propose price, dates and scope below.</p>}
          {can('propose_terms') &&
            (showTermsForm || (!pending && !current) ? (
              <div className="mt-4">
                <TermsForm
                  tone={tone}
                  initial={termsInitial}
                  busy={busy}
                  onCancel={pending || current ? () => setShowTermsForm(false) : undefined}
                  onSubmit={(input) =>
                    void run(() => deliveryService.proposeTerms(data.id, input), 'Proposal sent.').then((ok) => ok && setShowTermsForm(false))
                  }
                />
              </div>
            ) : (
              <button type="button" className={`mt-4 ${ui.secondary}`} onClick={() => setShowTermsForm(true)}>
                {pending ? 'Propose different terms' : 'Propose a change'}
              </button>
            ))}
          <p className="mt-3 text-xs text-slate-500">
            Proposals used: {agreement.rounds_used} of {agreement.max_rounds}. Changes after agreement need both of you to accept.
          </p>
          {agreement.history.length > 1 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-700">Version history</summary>
              <ol className="mt-2 space-y-1 text-slate-600">
                {agreement.history.map((v) => (
                  <li key={v.id}>
                    v{v.version} · {formatMoney(v.price)} · by {v.proposer_role} · {v.status} · {formatDateTime(v.created_at)}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </Card>
      )}

      {!isCustomer && (can('start_work') || can('post_progress') || can('submit_completion')) && (
        <Card tone={tone} title="Work">
          {can('start_work') && (
            <button type="button" disabled={busy} className={ui.primary} onClick={() => void run(() => partnerJobService.startWork(data.id), 'Work started. The customer was notified.')}>
              Start work
            </button>
          )}
          {can('post_progress') && (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                void run(() => partnerJobService.postProgress(data.id, note.trim()), 'Update posted.').then((ok) => ok && setNote(''))
              }}
            >
              <label className="block text-sm font-semibold text-slate-700">
                Progress update
                <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`mt-1 block w-full ${ui.input}`} placeholder="What has been done so far?" />
              </label>
              <button type="submit" disabled={busy || note.trim().length < 3} className={ui.secondary}>
                Post update
              </button>
            </form>
          )}
          {can('submit_completion') && (
            <form
              className="mt-5 space-y-2 border-t border-[#F3ECE5] pt-4"
              onSubmit={(event) => {
                event.preventDefault()
                void run(() => partnerJobService.submitCompletion(data.id, completionNote.trim()), 'Marked complete. Waiting for the customer to confirm.')
              }}
            >
              <label className="block text-sm font-semibold text-slate-700">
                Completion note (optional)
                <textarea rows={2} maxLength={1000} value={completionNote} onChange={(e) => setCompletionNote(e.target.value)} className={`mt-1 block w-full ${ui.input}`} />
              </label>
              <button type="submit" disabled={busy} className={ui.primary}>
                Mark work complete
              </button>
            </form>
          )}
        </Card>
      )}

      {data.status === 'completion_submitted' && (
        <Card tone={tone} title={isCustomer ? 'Confirm the work is complete' : 'Waiting for customer confirmation'}>
          {data.completion_note && <p className="mb-3 whitespace-pre-wrap rounded-xl bg-[#FAF7F3] px-3 py-2 text-sm text-slate-700">“{data.completion_note}”</p>}
          {can('confirm_completion') ? (
            <div className="space-y-4">
              <button type="button" disabled={busy} className={ui.primary} onClick={() => void run(() => customerService.confirmCompletion(data.id), 'Completion confirmed. Thank you!')}>
                Confirm completion
              </button>
              <form
                className="space-y-2 border-t border-[#F3ECE5] pt-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(() => customerService.reportIssue(data.id, issue.trim()), 'Issue sent. The partner will continue the work.').then((ok) => ok && setIssue(''))
                }}
              >
                <label className="block text-sm font-semibold text-slate-700">
                  Something is not finished?
                  <textarea rows={2} maxLength={1000} value={issue} onChange={(e) => setIssue(e.target.value)} className={`mt-1 block w-full ${ui.input}`} placeholder="Describe what still needs to be done." />
                </label>
                <button type="submit" disabled={busy || issue.trim().length < 3} className={ui.danger}>
                  Report an issue
                </button>
              </form>
            </div>
          ) : (
            <p className="text-sm text-slate-600">The customer will confirm completion or describe what still needs work.</p>
          )}
        </Card>
      )}

      <ReviewPanel delivery={data} tone={tone} run={run} busy={busy} />

      {isCustomer && threadOffers.length + (data.counterpart ? 1 : 0) > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Message threads">
          {[...(data.counterpart ? [{ id: data.counterpart.id, name: `${data.counterpart.name} (selected)` }] : []),
            ...threadOffers.map((o) => ({ id: o.partner_id, name: o.partner_name }))].map((thread) => (
            <button
              key={thread.id}
              type="button"
              role="tab"
              aria-selected={activeThread === thread.id}
              onClick={() => setChosenThread(thread.id)}
              className={activeThread === thread.id ? ui.primary : ui.secondary}
            >
              {thread.name}
            </button>
          ))}
        </div>
      )}
      {(isCustomer ? activeThread !== undefined : true) && (
        <ChatPanel
          key={activeThread ?? 'own'}
          requestId={data.id}
          partnerId={isCustomer ? activeThread : undefined}
          canSend={isCustomer ? true : can('send_message') || ['open', 'reserved'].includes(data.status)}
          tone={tone}
          title={isCustomer && activeThread !== connectedPartnerId ? 'Messages with an interested partner' : 'Messages'}
          hint="Clarify the work here. Contact details are not shared; keep communication on the platform."
          closedLabel="Messaging is closed for this conversation."
        />
      )}

      {(can('release_partner') || can('withdraw') || can('cancel')) && (
        <details className={ui.card}>
          <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900">
            More options <span aria-hidden="true">▾</span>
          </summary>
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-3">
              {can('release_partner') && (
                <button type="button" disabled={busy} className={ui.secondary} onClick={() => { setReason(''); setConfirmError(''); setConfirmKind('release') }}>
                  Release partner
                </button>
              )}
              {can('withdraw') && (
                <button type="button" disabled={busy} className={ui.secondary} onClick={() => { setReason(''); setConfirmError(''); setConfirmKind('withdraw') }}>
                  Withdraw from job
                </button>
              )}
              {can('cancel') && (
                <button type="button" disabled={busy} className={ui.danger} onClick={() => { setReason(''); setConfirmError(''); setConfirmKind('cancel') }}>
                  Cancel request
                </button>
              )}
            </div>
          </div>
        </details>
      )}

      <ReportProblemPanel delivery={data} tone={tone} />

      {confirmKind && (
        <ConfirmDialog
          open
          title={confirmCopy[confirmKind].title}
          description={confirmCopy[confirmKind].description}
          confirmLabel={confirmCopy[confirmKind].label}
          busy={busy}
          error={confirmError}
          confirmClassName={confirmKind === 'cancel' ? ui.danger : ui.primary}
          reason={{
            label: reasonRequired ? 'Reason (required, shared on the timeline)' : 'Reason (optional)',
            value: reason,
            onChange: setReason,
            placeholder: 'Explain briefly why.',
            maxLength: 500,
          }}
          onConfirm={() => void performConfirmed()}
          onClose={() => !busy && setConfirmKind(null)}
        />
      )}

      <Card tone={tone} title="Timeline">
        <ol className="space-y-2.5 text-sm text-slate-700">
          {data.events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-semibold text-slate-900">{EVENT_LABELS[event.event_type] ?? event.event_type}</span>
              {typeof event.details.version === 'number' && <span>v{event.details.version}</span>}
              {typeof event.details.amount === 'string' && <span>{formatMoney(event.details.amount)}</span>}
              {typeof event.details.reason === 'string' && <span className="text-slate-500">“{event.details.reason}”</span>}
              {typeof event.details.note === 'string' && <span className="text-slate-500">“{event.details.note}”</span>}
              {typeof event.details.rating === 'number' && <span>{event.details.rating} ★</span>}
              <span className="text-xs text-slate-500">{formatDateTime(event.created_at)}</span>
            </li>
          ))}
        </ol>
        {TERMINAL_STATUSES.includes(data.status) && <p className="mt-3 text-xs text-slate-500">This request is closed. Create a new request for different work.</p>}
      </Card>
    </div>
  )
}

export default QuoteRequestDetail
