import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { getApiError } from '../../api'
import { usePolling } from '../../hooks/usePolling'
import { deliveryService } from '../../services/deliveryService'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

interface ChatPanelProps {
  requestId: number
  canSend: boolean
}

function ChatPanel({ requestId, canSend }: ChatPanelProps) {
  const { data, error, reload } = usePolling(() => deliveryService.messages(requestId), 5000, [requestId])
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const messages = data?.messages ?? []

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
      await deliveryService.sendMessage(requestId, text)
      setBody('')
      reload()
    } catch (failure) {
      setSendError(deliveryErrorMessage(getApiError(failure).message))
    } finally {
      setSending(false)
    }
  }

  return (
    <section aria-labelledby="chat_title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 id="chat_title" className="font-semibold text-slate-900">Messages</h2>
      <p className="mt-1 text-xs text-slate-500">
        Coordinate pickup details here. Do not share payment details or personal documents.
      </p>
      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-slate-500">No messages yet.</p>}
        {messages.map((message) => (
          <div key={message.id} className={`flex ${message.mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${message.mine ? 'bg-indigo-700 text-white' : 'bg-white text-slate-800 shadow-sm'}`}
            >
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <p className={`mt-1 text-[10px] ${message.mine ? 'text-indigo-200' : 'text-slate-400'}`}>
                {message.mine ? 'You' : message.sender_name} · {formatDateTime(message.created_at)}
              </p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-rose-700">{deliveryErrorMessage(error)}</p>}
      {canSend ? (
        <form onSubmit={(event) => void submit(event)} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor="chat_input">Message</label>
          <input
            id="chat_input"
            value={body}
            maxLength={1000}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Write a message"
            className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          <button
            type="submit"
            disabled={sending || !body.trim()}
            className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Chat is closed for this delivery.</p>
      )}
      {sendError && <p role="alert" className="mt-2 text-xs text-rose-700">{sendError}</p>}
    </section>
  )
}

export default ChatPanel
