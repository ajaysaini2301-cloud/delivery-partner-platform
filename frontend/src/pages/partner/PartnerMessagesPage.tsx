import { Link, useParams } from 'react-router-dom'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import ChatPanel from '../../components/delivery/ChatPanel'
import DeliveryStatusBadge from '../../components/delivery/DeliveryStatusBadge'
import { UpdatedIndicator } from '../../components/delivery/detailUi'
import { ErrorCard, LoadingCard } from '../../components/partner/Feedback'
import { usePolling } from '../../hooks/usePolling'
import { partnerJobService } from '../../services/deliveryService'
import type { PartnerConversation } from '../../types/delivery'
import { deliveryErrorMessage, formatDateTime } from '../../utils/deliveryPresentation'

const card =
  'rounded-2xl border border-[#F1E8DF] bg-white shadow-[0_4px_20px_rgba(120,72,30,0.05)]'

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function ConversationRow({
  conversation,
  active,
}: {
  conversation: PartnerConversation
  active: boolean
}) {
  return (
    <Link
      to={`/partner/messages/${conversation.request_id}`}
      aria-current={active ? 'page' : undefined}
      className={`block rounded-xl border px-3 py-3 transition focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 ${
        active
          ? 'border-[#F25C05]/40 bg-[#FFF4E8]'
          : 'border-transparent hover:border-[#F1E8DF] hover:bg-[#FFF8F1]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-xs font-extrabold text-[#C2410C] ring-2 ring-orange-100">
          {initialsOf(conversation.customer_name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-sm font-bold text-slate-900">{conversation.customer_name}</p>
            <span className="shrink-0 text-[10px] text-slate-500">
              {formatDateTime(conversation.last_message_at)}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-600">{conversation.title}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
              {conversation.last_message_mine ? 'You: ' : ''}
              {conversation.last_message}
            </span>
            {!conversation.can_send && (
              <span className="shrink-0 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                Read only
              </span>
            )}
          </div>
        </div>
      </div>
    </Link>
  )
}

function PartnerMessagesPage() {
  const params = useParams()
  const selectedId =
    params.requestId === undefined ? null : /^\d+$/.test(params.requestId) ? Number(params.requestId) : NaN
  const { data, error, loading, refreshing, lastUpdated, reload } = usePolling(
    () => partnerJobService.listConversations(),
    10000,
    [],
  )

  if (loading && !data) return <LoadingCard label="Loading conversations…" />
  if (error && !data) return <ErrorCard message={deliveryErrorMessage(error)} onRetry={reload} />

  const items = data?.items ?? []
  const selected =
    selectedId !== null && Number.isInteger(selectedId) && selectedId > 0
      ? items.find((item) => item.request_id === selectedId) ?? null
      : null
  const showDetail = selectedId !== null

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#F25C05]">Inbox</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Messages</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Every chat with your customers for active and completed jobs. Completed chats stay
            available read-only.
          </p>
        </div>
        <UpdatedIndicator
          lastUpdated={lastUpdated}
          refreshing={refreshing}
          onRefresh={reload}
        />
      </header>

      {error && data && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          Could not refresh right now — showing the last loaded conversations.
        </p>
      )}

      {items.length === 0 && !showDetail ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-12 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05]">
            <CustomerIcon name="chat" className="h-5 w-5" />
          </span>
          <p className="text-sm font-bold text-slate-800">No customer chats yet</p>
          <p className="max-w-sm text-sm text-slate-600">
            When you accept a request and message a customer, the conversation will appear here.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <aside className={showDetail ? 'hidden lg:block' : ''} aria-label="Conversations">
            <section className={`${card} p-3`}>
              <div className="flex items-center justify-between px-1.5 pb-2 pt-1">
                <h2 className="text-sm font-bold text-slate-900">Conversations</h2>
                <span className="rounded-full bg-[#FFF1E4] px-2 py-0.5 text-[11px] font-bold text-[#C2410C]">
                  {items.length}
                </span>
              </div>
              {items.length === 0 ? (
                <p className="px-2 py-3 text-sm text-slate-500">No conversations yet.</p>
              ) : (
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={item.request_id}>
                      <ConversationRow
                        conversation={item}
                        active={selected?.request_id === item.request_id}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>

          <div className={!showDetail ? 'hidden lg:block' : ''}>
            {selected ? (
              <div className="space-y-4">
                <Link
                  to="/partner/messages"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30 lg:hidden"
                >
                  <CustomerIcon name="arrow-left" className="h-4 w-4" />
                  All messages
                </Link>
                <section className={`${card} p-5`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FFF1E4] text-sm font-extrabold text-[#C2410C] ring-2 ring-orange-100">
                        {initialsOf(selected.customer_name)}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-lg font-extrabold tracking-tight text-slate-900">
                          {selected.customer_name}
                        </h2>
                        <p className="mt-0.5 break-words text-sm text-slate-600">{selected.title}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Request #{selected.request_id} · Last message{' '}
                          {formatDateTime(selected.last_message_at)}
                        </p>
                      </div>
                    </div>
                    <DeliveryStatusBadge status={selected.status} />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F3ECE5] pt-3">
                    <p className="text-xs text-slate-500">
                      {selected.can_send
                        ? 'Chat is open while this request is active.'
                        : 'This job is closed. You can read the chat history but cannot send new messages.'}
                    </p>
                    {selected.has_job_access && (
                      <Link
                        to={`/partner/deliveries/${selected.request_id}`}
                        className="rounded-xl border border-[#EFE5DA] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F1] focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
                      >
                        Open job details
                      </Link>
                    )}
                  </div>
                </section>
                <ChatPanel
                  key={selected.request_id}
                  requestId={selected.request_id}
                  canSend={selected.can_send}
                  tone="partner"
                  title={`Chat with ${selected.customer_name}`}
                  hint="Coordinate the work here. Contact details and payment information stay on the platform."
                  closedLabel="This job is closed. The chat history stays available read-only."
                  onSent={reload}
                />
              </div>
            ) : showDetail && !loading ? (
              <div className="rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-10 text-center">
                <p className="text-sm font-bold text-slate-800">Conversation not found</p>
                <p className="mt-1 text-sm text-slate-600">
                  This chat is not part of your conversations.
                </p>
                <Link
                  to="/partner/messages"
                  className="mt-3 inline-block text-sm font-semibold text-[#C2410C] hover:underline focus:outline-none focus:ring-2 focus:ring-[#F25C05]/30"
                >
                  Back to all messages
                </Link>
              </div>
            ) : (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#EFE5DA] bg-[#FFF9F4] px-5 py-10 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FFF1E4] text-[#F25C05]">
                  <CustomerIcon name="chat" className="h-5 w-5" />
                </span>
                <p className="text-sm font-bold text-slate-800">Select a conversation</p>
                <p className="max-w-xs text-sm text-slate-600">
                  Choose a customer on the left to read the full chat history or send a message.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default PartnerMessagesPage
