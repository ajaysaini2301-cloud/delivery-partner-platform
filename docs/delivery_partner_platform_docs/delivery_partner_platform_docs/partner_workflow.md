# Partner Workflow

## Onboarding (unchanged)
Register (or add the Partner role) → profile + identity KYC → Admin approves KYC → switch active role to Partner.

## My service (`/partner/service`) — one service per account
| Field | Rules |
|---|---|
| Service name | 3–80 chars, the Partner's own words (e.g. "Electrician", "AC repair", "Parcel delivery") |
| Description | 20–1000 chars; used for matching, so include the words customers use |
| How the work is done | `on_site` (at the customer's location) or `pickup_drop` (moving items) |
| Experience | 0–60 years, optional, shown as self-declared |
| Price information | Optional starting amount + unit (per job / hour / visit / day / km) |
| Service area | Base location (required for on-site) and radius 0.5–50 km |
| Working hours | Free text, shown to Customers |
| Capacity (on-site) | 1–10 concurrent jobs, default 3 |
| Accepting new work | Toggle |
| Vehicle / max load | Pickup-drop only, optional |

Saving creates the service as **pending**. It can be added or updated only after KYC is submitted (`not_submitted`, `draft`, and `rejected` block service changes); matching still needs both approvals.

**Combined approval:** the Partner can add or update the service while KYC is submitted or under review. The Admin reviews KYC and service together on the application detail page; approving KYC approves any pending service in the same transaction. A service can never be approved before the Partner's KYC is approved. After approval, non-reviewed edits stay approved; name/description/mode edits go back to pending for separate review.

**Status:** pending → approved / rejected (reason) ; approved → suspended (reason) → approved (reinstated). The Admin's reason and the review history are shown to the Partner, and each decision is notified.

**Editing (D4):** changing the name, description or mode returns the service to pending (not matchable until re-approved). Price, area, working hours, capacity and availability changes keep the approval.

## Availability
- Pickup-drop: Online/Offline with live location (existing); cannot go offline during an active pickup-drop job.
- On-site: "Accepting new work" + capacity.

## Responding (`/partner/offers`)
Every request shows what "Accept" does:
- **Sent only to you** — accepting connects you immediately (on-site: optional quote becomes the first agreement proposal).
- **Sent to several partners** — accepting tells the Customer you are available (optional quote/message for on-site); the Customer confirms one; you can withdraw your acceptance until then.
- **Broadcast (pickup-drop)** — first acceptance wins.

Before connection you see the description, area/locality, distance, budget/price, timing and the Customer's first name — never the exact address.

## After connection
On-site: agree on versioned terms, start work, post progress, submit completion. Pickup-drop: price confirmation, pickup and delivery codes. Withdrawing after terms are agreed requires a reason. Reviews and completed jobs appear on "My service".
