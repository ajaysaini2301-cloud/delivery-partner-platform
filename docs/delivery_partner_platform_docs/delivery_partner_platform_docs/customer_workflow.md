# Customer Workflow

## 1. Describe the requirement (`/customer/requests/new`)
No service cards. The Customer chooses the request type and describes the work:
- **Work at a location:** short title, description in their own words, work address (map) + area/locality, timing (flexible or preferred date-time, 1 hour–60 days ahead), optional budget (50–5,000,000 INR).
- **Move an item** (`/customer/requests/new/pickup-drop`): item description and notes, pickup and drop-off, timing (now / within / scheduled), fixed or negotiable price (10–50,000 INR).

Submitting creates an open request; nothing is sent yet.

## 2. See matching Partners (request page)
`GET /api/customer/requests/<id>/matches` lists Partners whose **Admin-approved service** fits:
- on-site: the service name/description shares meaningful words with the requirement (generic words like "need", "home", "kaam" are ignored), the work site is inside the Partner's service area, and the Partner has capacity;
- pickup-drop: an approved pickup-drop service, Partner online with a fresh location near the pickup and not busy.

Each card shows the service name and description, matched words, price information, self-declared experience, distance, "KYC verified", platform rating/reviews and completed jobs. The search radius can be changed.

## 3. Send the request (Customer's choice)
| Option | Rules |
|---|---|
| One Partner | Exactly one at a time. If they decline (or the offer expires) the Customer chooses another. |
| Up to 5 Partners | At most 5 live offers at once. Partners who accept appear under "Partner replies"; the Customer confirms one. |
| Broadcast (pickup-drop only) | Up to 10 nearby eligible online Partners; the first to accept is connected. |

The first send fixes the option for that request (`send_mode_locked` otherwise).

## 4. Talk and confirm
Partners who accept a multi-Partner request can message the Customer in their own thread. Confirming one Partner reserves the request; others go on standby and close when terms are agreed.

## 5. Agree, track, complete, review
- On-site: accept/counter versioned terms (72-hour window), then track start/progress, confirm completion or report an issue.
- Pickup-drop: price proposals/confirmation (30-minute window), handover codes.
- After completion: rate the Partner (1–5, once).

## Cancelling / changing
Cancel at any time before work starts; after terms are agreed, release/cancel needs a reason (recorded). A different job needs a new request. "Report a problem" is available once a Partner is connected.

At most 5 active requests per Customer.
