import { useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import { customerService, deliveryService } from '../../services/deliveryService'
import type { DeliveryDetail } from '../../types/delivery'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'
import { Card, TONES } from './detailUi'
import type { DetailTone } from './detailUi'

interface FeedbackProps {
  delivery: DeliveryDetail
  tone: DetailTone
  run: (action: () => Promise<unknown>, successMessage?: string) => Promise<boolean>
  busy: boolean
}

function Stars({ value }: { value: number }) {
  return (
    <span aria-label={`${value} out of 5 stars`} className="text-amber-500">
      {'★'.repeat(value)}
      <span className="text-slate-300">{'★'.repeat(5 - value)}</span>
    </span>
  )
}

/** Customer review after completion (one per request) and the read-only review for both parties. */
export function ReviewPanel({ delivery, tone, run, busy }: FeedbackProps) {
  const ui = TONES[tone]
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const canReview = delivery.allowed_actions.includes('review')

  if (delivery.review) {
    return (
      <Card tone={tone} title={delivery.viewer_role === 'customer' ? 'Your review' : 'Customer review'}>
        <p className="text-lg">
          <Stars value={delivery.review.rating} />
        </p>
        {delivery.review.comment && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{delivery.review.comment}</p>}
        <p className="mt-2 text-xs text-slate-500">Submitted {formatDateTime(delivery.review.created_at)}</p>
      </Card>
    )
  }
  if (!canReview) return null

  function submit(event: FormEvent) {
    event.preventDefault()
    if (rating < 1) return
    void run(() => customerService.review(delivery.id, rating, comment.trim()), 'Thank you. Your review was submitted.')
  }

  return (
    <Card tone={tone} title="Rate this partner">
      <p className="text-sm text-slate-600">
        Reviews help other customers choose. You can review once and cannot edit it later.
      </p>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <fieldset>
          <legend className="sr-only">Rating</legend>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={rating === value}
                aria-label={`${value} star${value > 1 ? 's' : ''}`}
                onClick={() => setRating(value)}
                className={`text-3xl leading-none transition focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                  value <= rating ? 'text-amber-500' : 'text-slate-300 hover:text-amber-300'
                }`}
              >
                ★
              </button>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-semibold text-slate-700">
          Comment (optional)
          <textarea
            value={comment}
            maxLength={1000}
            rows={3}
            onChange={(event) => setComment(event.target.value)}
            className={`mt-1 block w-full ${ui.input}`}
            placeholder="What went well? What could be better?"
          />
        </label>
        <button type="submit" disabled={busy || rating < 1} className={ui.primary}>
          Submit review
        </button>
      </form>
    </Card>
  )
}

/** "Report a problem": stored for Admin review; no dispute mediation is implied. */
export function ReportProblemPanel({ delivery, tone }: Omit<FeedbackProps, 'run' | 'busy'>) {
  const ui = TONES[tone]
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  if (!delivery.allowed_actions.includes('report_problem')) return null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    setSending(true)
    setError('')
    try {
      await deliveryService.reportProblem(delivery.id, reason.trim())
      setSent(true)
      setReason('')
      setOpen(false)
    } catch (failure) {
      setError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className={ui.card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={ui.heading}>Report a problem</h2>
        {!open && (
          <button type="button" className={ui.secondary} onClick={() => { setOpen(true); setSent(false) }}>
            Report a problem
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Reports go to the platform admin team for review. They are not shared with the other party.
      </p>
      {sent && (
        <p role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Report submitted. An admin will review it.
        </p>
      )}
      {open && (
        <form onSubmit={(event) => void submit(event)} className="mt-3 space-y-3">
          <label className="block text-sm font-semibold text-slate-700">
            What went wrong?
            <textarea
              value={reason}
              minLength={10}
              maxLength={1000}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              className={`mt-1 block w-full ${ui.input}`}
              placeholder="Describe the problem (at least 10 characters)."
            />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={sending || reason.trim().length < 10} className={ui.danger}>
              {sending ? 'Sending…' : 'Submit report'}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
