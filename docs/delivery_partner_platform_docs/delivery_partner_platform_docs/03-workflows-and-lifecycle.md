# 03 — Workflows and Lifecycle

## A. Registration and Partner approval
1. User registers and selects Customer or Delivery Partner.
2. Backend validates input and creates the account/application.
3. Required email and mobile verification is completed.
4. Customer becomes eligible for Customer functionality under the existing activation rules.
5. Partner application remains `pending`.
6. Admin reviews the application.
7. Admin approves or rejects.
8. Approved Partner may log in to Partner features but remains Offline until manually switching Online.
9. Pending/rejected Partner cannot accept offers or perform Partner operations.

## B. Customer creates a request
1. Customer enters product/request description.
2. Customer provides pickup/source and destination information.
3. Customer chooses timing: now, within a selected time, or scheduled.
4. Customer chooses fixed or negotiable delivery pricing.
5. Customer chooses one Partner, multiple Partners, or open request.
6. Backend validates request and creates it.
7. Matching/offer workflow makes it visible to eligible selected/broadcast Partners.

## C. Partner offer and acceptance
1. Eligible Partner receives an offer.
2. Partner may accept or decline.
3. Backend performs an atomic acceptance operation.
4. First successful acceptance wins.
5. Competing acceptance attempts fail safely and show that the request is no longer available.
6. Successful acceptance creates a temporary reservation.
7. Reservation timeout and expiry behaviour remain to be decided.

## D. Negotiation and mutual confirmation
1. Customer and accepting Partner review request details.
2. In fixed mode, Partner accepts or rejects the Customer's delivery amount; no counteroffer.
3. In negotiable mode, parties can exchange offers/counters within a configurable limit.
4. Final delivery price is recorded when both agree.
5. Product details and delivery charges are locked at mutual confirmation.
6. Delivery is officially confirmed only after both parties confirm.

## E. Delivery execution
1. Partner proceeds to pickup after confirmation.
2. Partner delivers to Customer.
3. Delivery completion evidence/verification and exception handling need final definition.
4. Request reaches Completed only after the agreed completion conditions are satisfied.

## Request lifecycle — proposed working model
`Draft → Searching → Offers Sent/Awaiting Response → Accepted/Reserved → Negotiating → Confirmed → In Progress → Delivered → Completed`

Possible terminal/exception states discussed:
- Cancelled
- Expired
- Rejected
- Failed Delivery
- Disputed

The exact allowed transitions, actor permissions, timeouts and refund/compensation consequences must be finalized before implementing the state machine. Do not invent transitions in code.

## Important distinction
- `Partner approval status` is an account/onboarding state.
- `Partner availability status` is a live operating state.
- `Delivery request status` is the lifecycle of one delivery request.
These must not be collapsed into one field.
