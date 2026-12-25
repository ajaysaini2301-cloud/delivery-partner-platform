# 02 — Business Rules

This file records confirmed rules. Anything not explicitly settled belongs in `09-open-decisions.md`.

> Multi-service rules (categories, service profiles, quote responses, selection, versioned agreements, completion confirmation, reviews and problem reports) are recorded in `connection_and_agreement_lifecycle.md` and the 2026-12-25 decision in `09-open-decisions.md`. Rules below about Partner roles apply to all service categories; delivery-specific rules apply to the Delivery category.

## Accounts and roles
1. MVP has Customer and Delivery Partner roles only.
2. Common registration/login is used.
3. Initial role is selected during registration.
4. A single account may eventually have multiple role capabilities, but only one active role at a time (Option A).
5. Customer access does not require Partner approval.
6. Partner service access requires Admin approval.
7. A Partner must manually switch Online after approval; approval must not auto-set Online.
8. Public registration must never create an Admin account.

## Partner onboarding and approval
1. Partner verifies email and mobile as required by the registration flow.
2. Verified Partner application remains pending until an authorized Admin approves it.
3. Pending and rejected Partners cannot use Partner service operations. Pending partner-role accounts may use only the Partner onboarding workspace (profile and KYC) and their account screens.
4. Only authorized Admins may approve or reject.
5. Approval/rejection must be enforced by backend authorization, not merely by hiding frontend controls.
6. Review actions must be auditable, including reviewer and timestamp; the review history is append-only.
7. Reviewer self-review is forbidden. Rejection and resubmission requests require a reason, and a resubmission request must name at least one supported document type to replace.
8. Partner onboarding requires profile details (date of birth 18+, gender, address, city, state, pincode), a private profile photo and the configured required KYC documents. Exact rules are recorded in `09-open-decisions.md` (Resolved decisions, 2026-12-22).
9. Admin review transitions are `submitted → under_review → approved | rejected | resubmission_required` and are exposed through protected Admin APIs/UI. `approved` and `rejected` are final under the current model; revocation and suspension policy remains open.
10. KYC approval unlocks the Partner role switch but is not the same as activating the role, going Online or becoming delivery-available.
11. Admin accounts are separate from Customer/Partner roles and are provisioned only through the backend CLI; public signup never creates Admin access. Admin sessions use a separate cookie from Customer/Partner sessions.

## Customer request and matching
1. Customer can choose a specific Partner, multiple Partners, or no Partner (open request).
2. The first successful Partner acceptance wins.
3. Assignment must be atomic at database level using transactions/locking or an equivalent safe mechanism.
4. Other Partners must see the offer as closed/unavailable after a winner accepts.
5. If selected Partners do not accept, Customer may wait, manually select more Partners, or broadcast to other eligible nearby Partners.
6. Exact broadcast order and recipient limit are not yet decided.
7. Partner acceptance is a temporary reservation, not final delivery confirmation.
8. Customer and Partner discuss details and charges after acceptance.
9. Both parties must mutually confirm before delivery becomes officially confirmed.

## Timing and availability
1. Customer can request delivery now, within a selected time, or at a scheduled time.
2. Partner availability is distinct from Partner approval.
3. Approved Partner is not automatically Online.
4. Availability states discussed include Online/Available, Busy, Offline, Temporarily Unavailable and Available Soon. Exact semantics and transitions are not finalized.

## Pricing and product payment
1. Both fixed and negotiable pricing modes are required.
2. Fixed mode: Customer sets an amount; Partner accepts or rejects; no counteroffer in fixed mode.
3. Negotiable mode: Customer makes an initial offer; Partner may counter; Customer may accept, reject or counter.
4. Final delivery price locks when both parties agree.
5. Keep Product Price, Delivery Price and Platform Commission as separate amounts.
6. Customer pays the product price directly in advance.
7. Partner only picks up and delivers; Partner does not purchase the product.
8. Product sourcing/shop integration is outside MVP.
9. After mutual confirmation, product details and delivery charges lock.
10. Changes after confirmation require Partner agreement; no unilateral Customer changes.
11. A different product after confirmation requires a new delivery request ID, new details and a new agreement.
12. Commission amount, payer and settlement mechanism are not finalized for this MVP specification.

## Communication
- Customer and Partner coordinate directly after Partner acceptance.
- Whether this is in-app chat, phone call or both is not finalized.

## Safety and integrity
- Do not trust frontend-supplied role, approval or assignment status.
- Protect private location information and only share it when needed for the request.
- All critical state transitions must be validated on the backend.
- Important actions should have audit records.
