# Connection and Agreement Lifecycle

Implemented in `delivery_service.py` (shared, sending, pickup-drop) and `service_request_service.py` (responses, selection, on-site agreements and execution).

## State machines (kept separate)
1. **Service approval** — `partner_services.approval_status`: pending → approved | rejected; approved → suspended → approved. Name/description/mode edits → pending. Service changes are allowed only after KYC is submitted; approving Partner KYC also approves a pending service in the same transaction, and a service can never be approved while Partner KYC is not approved.
2. **Request** — `delivery_requests.status` (historical table name; holds every request).
3. **Response** — `delivery_offers.status`, one per request × Partner.
4. **Agreement version** — `service_agreements.status` (on-site); pickup-drop keeps `price_negotiations`.
Partner availability remains separate; KYC and service are reviewed/approved together when a service is pending.

## Sending (`assignment_mode`, chosen by the Customer, fixed after the first send)
| Mode | Value | Limit | Partner "Accept" |
|---|---|---|---|
| One Partner | `single` | one live offer at a time | reserves the request |
| Up to five | `selected` | ≤ 5 live offers | marks the response `interested`; Customer confirms one |
| Broadcast (pickup-drop only) | `open` | up to 10 per broadcast | first acceptance reserves; others close |

## Request status
`open → reserved → confirmed →` pickup-drop: `picked_up → completed | failed`; on-site: `in_progress ⇄ completion_submitted → completed`. Terminals: `cancelled`, `expired`, `failed`. `reserved/confirmed → open` on release, withdraw or lapse (reason required from `confirmed`).

| Transition | Actor | Notes |
|---|---|---|
| open → reserved | Partner accept (`single`/`open`) or Customer confirm (`selected`, or any still-`pending` offer) | eligibility re-checked under locks; window 30 min (pickup-drop) / 72 h (on-site) |
| reserved → confirmed | non-proposer | pickup-drop: price confirm + codes; on-site: accept pending agreement version |
| confirmed → picked_up → completed | Partner with codes | pickup-drop |
| confirmed → in_progress → completion_submitted → completed | Partner / Customer | on-site; Customer may report an issue (back to in_progress) |

## Response status
`pending` (waiting) · `interested` (accepted a multi-Partner request) · `standby` (accepted, another Partner confirmed) · `accepted` (connected) · `declined` (by the Partner or removed by the Customer while `pending`) · `withdrawn` · `closed` · `expired`.
Reopen: broadcast revives `closed` → `pending`; chosen-Partner requests revive `standby`/`closed` → `interested` if the Partner had accepted, else `pending`. Confirmation of terms closes pending/interested/standby responses. Declined responses are not shown in the Customer's partner replies and are not revived.

## Agreement (on-site)
Versioned terms (price, scope, start, expected completion, materials, extra terms); the non-proposer accepts the exact pending version; max 6 proposals between acceptances; amendments while confirmed/in_progress need both parties; versions become `void` when a connection ends.

## Communication
Thread = (request, Partner). Partners who accepted a multi-Partner request can message while the request is open/reserved; the connected Partner while the connection is active.

## Other rules
Customer reviews after completion (once); "Report a problem" once a Partner is connected (Admin review); no automatic completion, disputes or payments.
