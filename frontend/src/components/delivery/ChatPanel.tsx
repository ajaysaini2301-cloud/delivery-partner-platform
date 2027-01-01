import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { deliveryService } from '../../services/deliveryService'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

type ChatTone = 'customer' | 'partner'

interface ChatPanelProps {
  requestId: number
  canSend: boolean
  tone?: ChatTone
  /** Quote requests have one thread per Partner; the Customer picks which one. */
  partnerId?: number
  title?: string
  hint?: string
  closedLabel?: string
  onSent?: () => void
}

function ChatPanel({
  requestId,
  canSend,
  tone = 'partner',
  partnerId,
  title = 'Messages',
  hint = 'Coordinate pickup details here. Do not share payment details or personal documents.',
  closedLabel = 'Chat is closed for this delivery.',
  onSent,
}: ChatPanelProps) {
  const { data, error, reload } = usePolling(
    () => deliveryService.messages(requestId, 0, partnerId),
    5000,
    [requestId, partnerId],
  )
  const sendAllowed = canSend && data?.can_send !== false
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const messages = data?.messages ?? []
  const isCustomer = tone === 'customer'

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages.length])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const text = body.trim()
    if (!text || sending) return
    setSending(true)
    setSendError('')
    try {
      await deliveryService.sendMessage(requestId, text, partnerId)
      setBody('')
      reload()
      onSent?.()
    } catch (failure) {
      setSendError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSending(false)
    }
  }

  return (
    <section
      aria-labelledby="chat_title"
      className="rounded-2xl border border-[#F1E8DF] bg-white p-5 shadow-[0_4px_20px_rgba(120,72,30,0.05)]"
    >
      <h2 id="chat_title" className={`text-base ${isCustomer ? 'font-extrabold' : 'font-semibold'} text-slate-900`}>
        {title}
      </h2>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
      <div
        className={`mt-3 max-h-72 space-y-2 overflow-y-auto rounded-xl p-3 ${
          isCustomer ? 'bg-[#FFF9F4]' : 'bg-[#FAF7F3]'
        }`}
        aria-live="polite"
      >
        {messages.length === 0 && <p className="text-sm text-slate-500">No messages yet.</p>}
        {messages.map((message) => (
          <div key={message.id} className={`flex ${message.mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                message.mine
                  ? 'bg-[#F25C05] text-white'
                  : 'bg-white text-slate-800 shadow-sm'
              }`}
            >
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <p
                className={`mt-1 text-[10px] ${
                  message.mine ? 'text-orange-100' : 'text-slate-400'
                }`}
              >
                {message.mine ? 'You' : message.sender_name} · {formatDateTime(message.created_at)}
              </p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {deliveryErrorMessage(error)}
        </p>
      )}
      {sendAllowed ? (
        <form onSubmit={(event) => void submit(event)} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor="chat_input">
            Message
          </label>
          <input
            id="chat_input"
            value={body}
            maxLength={1000}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Write a message"
            className={`min-w-0 flex-1 rounded-xl border px-3.5 py-2.5 text-sm outline-none transition ${
              isCustomer
                ? 'border-orange-200 focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
                : 'border-[#EFE5DA] focus:border-[#F25C05] focus:ring-4 focus:ring-[#F25C05]/15'
            }`}
          />
          <button
            type="submit"
            disabled={sending || !body.trim()}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white transition focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${
              'bg-[#F25C05] hover:bg-[#DC5200] focus:ring-[#F25C05]/20'
            }`}
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-xs text-slate-500">{closedLabel}</p>
      )}
      {sendError && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {sendError}
        </p>
      )}
    </section>
  )
}

export default ChatPanel
