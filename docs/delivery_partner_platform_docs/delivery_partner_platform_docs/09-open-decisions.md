# 09 — Open Decisions

These points are not finalized. Do not silently invent a product rule in code. Raise the relevant question when the roadmap reaches that task.

## Partner onboarding and Admin
- Approval revocation/suspension policy and whether approved/rejected decisions can later be reopened (approved/rejected are currently final).

## Availability and location
_Working defaults chosen 2026-12-23 are recorded under Resolved decisions; revisit if the business wants different semantics._
- Exact definitions/transitions for Busy, Temporarily Unavailable and Available Soon.
- Location update frequency and permission/consent model.
- Whether distance is straight-line or route-based.
- Radius and eligibility rules.

## Matching
- Broadcast to all eligible Partners or a limited top-N set.
- Sequential vs simultaneous offers.
- Recipient limit and ordering.
- Offer expiry and retry rules.
- Reservation duration and timeout behaviour.
- What happens when an accepted Partner does not complete mutual confirmation.

## Pricing and negotiation
- Negotiation maximum rounds/counteroffers.
- Negotiation timeout.
- Currency and amount precision.
- Whether delivery price is paid in cash, online or another method.
- Commission amount/rate and calculation basis.
- Who pays commission (Customer, Partner or another agreed party) and when it is collected.
- Settlement, refund and compensation rules.

## Communication
- In-app chat, phone call or both.
- Message retention, moderation, privacy and contact-sharing rules.

## Delivery execution
- Pickup and delivery verification method (for example, codes).
- Proof-of-delivery requirements.
- Cancellation policy and expense handling.
- Failed delivery, dispute, investigation, refund and compensation process.
- Suspension rules and appeal process.

## Providers and operations
- OTP/email/SMS provider.
- Maps/geocoding provider (resolved for booking and assigned-delivery location UI; see Resolved decisions).
- Payment provider, if platform payments are used.
- Push notification provider.
- Object/file storage provider.
- Hosting and deployment target.

## Resolved decisions

### Active role scope (T02.1)
- Decision: Active role is account-wide (Option A). Each account has at most one active role at a time, stored in `users.active_role`, and a non-null value must match an assigned `user_roles` row. Session rows no longer store an active role.
- Options considered: account-wide single active role (Option A) versus per-session active role.
- User-approved choice: Account-wide active role (Option A), approved 2026-12-22.
- Date: 2026-12-22
- Documents/tasks affected: `02-business-rules.md` (Accounts and roles), `05-data-model-planning.md`, `backend/migrations/001_account_active_role.sql`, T02.1, T02.5, T02.6.

### Partner profile and KYC onboarding (Stage 3 partial, 2026-12-22)
- Decision: Active partner-role accounts can use a private Partner onboarding workspace before approval. Profile fields are `date_of_birth` (18+), `gender` (`male`/`female`/`other`), `address_line`, `city`, `state`, `pincode`; `full_name`, `email`, and `mobile` remain read-only account fields. A saved profile photo is required for 100% completion and KYC submission. Required KYC documents default to `aadhaar`, `pan`, `address_proof` and may be configured as a non-empty subset via `KYC_REQUIRED_DOCUMENT_TYPES`. Profile photos accept JPEG/PNG/WebP up to 2 MB; KYC documents accept PDF/JPEG/PNG up to 5 MB; files are parsed and validated, stored privately with randomized keys, and never exposed via public URLs or storage keys. Aadhaar (12 digits starting 2–9) and PAN (`ABCDE1234F`) are validated and stored only as keyed HMAC-SHA256 hashes; address proof takes no document number; duplicate current document numbers are rejected. KYC statuses are `not_submitted`, `draft`, `submitted`, `under_review`, `approved`, `rejected`, `resubmission_required`. First document upload moves to `draft`; submitting requires complete profile and required documents; internal Admin review transitions are `submitted→under_review` and `under_review→approved|rejected|resubmission_required`, with `approved`/`rejected` final for now, self-review forbidden, reasons required for reject/resubmission (1–1000 characters), and at least one document type required for resubmission. `approval_status` stays aligned (`approved`/`rejected`/otherwise `pending`). Approval unlocks the manual Partner role switch but does not auto-switch the role or set Online/delivery availability. At that stage Admin review was not exposed over HTTP; the later Admin decision below added protected Admin authentication, APIs and UI.
- Options considered: requiring Admin approval before any profile/KYC access versus allowing role-assigned Partner onboarding before approval; default document set versus configurable subset; storing raw document numbers versus keyed hashes; final rejection versus re-application/revocation.
- User-approved choice: Implemented above scope approved by the user on 2026-12-22; Admin HTTP API/UI and revocation/suspension policy explicitly left out.
- Date: 2026-12-22
- Documents/tasks affected: `02-business-rules.md`, `05-data-model-planning.md`, `06-api-and-ui-planning.md`, `backend/migrations/002_partner_profile_kyc.sql`, `backend/README.md`, frontend Partner onboarding routes, Stage 3 T03.1/T03.2/T03.6 (internal transition only)/T03.8 and associated tests.

### Admin provisioning, authentication and review console (Stage 3 remainder, 2026-12-23)
- Decision: Admin accounts are provisioned only through the interactive backend CLI (`backend/create_admin.py`) with hidden password input/confirmation and no password in argv or output; public registration and HTTP endpoints never create Admins. Each Admin is linked one-to-one to a fresh verified internal `users` identity with no public `user_roles` via `admin_users`. Admin authentication uses separate `admin_sessions`, a separate HttpOnly `dpp_admin_session` cookie scoped to `/api/admin` (12-hour expiry, SameSite=Lax, Secure outside development), and keyed HMAC-SHA256 token hashes separate from regular session hashes. All `/api/admin` routes require an active Admin (`users.account_status='active'` and `admin_users.is_active=TRUE`) and return `Cache-Control: private, no-store`; private file responses add `X-Content-Type-Options: nosniff`. Admin review requires an active Admin reviewer and forbids self-review. Approved and rejected decisions remain final for now; revocation/suspension and reopening are deferred.
- Options considered: public/Admin signup, an HTTP invite flow, or CLI-only provisioning; sharing Customer/Partner sessions versus a separate Admin cookie/session store; final decisions versus immediate revocation/reopening controls.
- User-approved choice: CLI-only Admin provisioning with separate Admin authentication/session, protected Admin application review APIs/UI, and approved/rejected decisions final for now; approved by the user on 2026-12-23.
- Date: 2026-12-23
- Documents/tasks affected: `02-business-rules.md`, `05-data-model-planning.md`, `06-api-and-ui-planning.md`, `07-development-roadmap.md`, `backend/migrations/003_admin_access.sql`, `backend/create_admin.py`, backend Admin/authorization services/routes, frontend Admin routes/pages, `backend/README.md`, Stage 3 T03.3–T03.7 and associated tests.


### Delivery marketplace Stages 4-9 (2026-12-23)
- Decision: The product owner asked for the remaining roadmap to be completed without further questions, so the following working defaults were chosen and implemented. Each is configurable or isolated so it can be changed later.
  - **Availability:** stored states are `offline` and `online`; `busy` is derived from an active job and never stored. `Temporarily Unavailable` and `Available Soon` are deferred. Going online needs an approved Partner with an active partner role and a location; going offline is blocked during an active delivery. Location is considered fresh for 10 minutes (`LOCATION_FRESH_MINUTES`) and stale partners are not discoverable. The browser refreshes the location every 2 minutes while the dashboard is open.
  - **Distance/radius:** straight-line haversine distance in SQL (PostGIS is not installed on the development machine); default radius 10 km, maximum 50 km. Discovery shows first name and distance rounded to 0.1 km only, never coordinates or contact data.
  - **Matching:** selected mode invites 1-5 online partners within 50 km; open mode notifies the nearest 10 within the radius. Offers are simultaneous (not sequential). Offers expire after 15 minutes (24 hours for scheduled requests). The Customer can invite more partners or broadcast later. Open requests expire after 60 minutes (now), the chosen window (within) or the scheduled time. A Customer may hold at most 5 active requests; a Partner at most one active job (enforced by a partial unique index).
  - **Acceptance/reservation:** acceptance locks the request row inside a transaction; the first acceptance wins and others get `request_no_longer_available`. A reservation lasts 30 minutes (`RESERVATION_MINUTES`) and lapses back to open if not mutually confirmed. Either party can withdraw/release before pickup; the request reopens and closed offers are revived.
  - **Pricing:** currency INR, `NUMERIC(10,2)`, range 10-50000. Fixed mode: Partner accepts the Customer amount or withdraws. Negotiable mode: parties alternate counter-offers (maximum 6, `NEGOTIATION_MAX_ROUNDS`); the party that did not make the latest proposal confirms it, which locks the agreed price. Product details are immutable after creation; a different item needs a new request.
  - **Communication:** in-app polling chat (no phone numbers are shared), sending available only while a delivery/request thread is active, 1000-character limit, 20 messages/minute per user. Each Partner has a Messages inbox (`/partner/messages`) listing only their own conversations; chat history stays readable after completion. In-app notifications only; email/SMS/push delivery providers are deferred.
  - **Execution:** at confirmation two 6-digit codes are generated. The Customer sees both; the Partner enters the pickup code to mark picked up and the delivery code to complete. Ten wrong attempts lock further code entry. The Partner may report a failed delivery with a reason.
  - **Not implemented (still open):** payments, commission and settlement (delivery charge is settled directly between the parties; no simulated payments exist), refunds/compensation, disputes, cancellation fees after pickup, suspension/appeals, third-party maps/geocoding, push/SMS/email notification providers, WebSockets (HTTP polling is used), Redis.
- Options considered: sequential vs simultaneous offers, PostGIS vs haversine, WebSockets vs polling, platform payments vs direct settlement.
- User-approved choice: Delegated to the engineer by the user on 2026-12-23 ("implement everything without asking questions"); review these defaults.
- Date: 2026-12-23
- Documents/tasks affected: `06-api-and-ui-planning.md`, `07-development-roadmap.md`, `backend/migrations/004_partner_availability.sql`, `backend/migrations/005_delivery_requests.sql`, delivery services/routes, frontend Customer/Partner delivery pages, Stages 4-9.

### Operational hardening (2026-12-23)
- Decision: failed logins are throttled per identifier (5 failures / 15 minutes, HTTP 429 `too_many_login_attempts`); responses carry baseline security headers and `X-Request-ID`; API requests are logged as method/path/status/duration only; `/api/health` and `/api/health/ready` probes; Docker, Nginx and CI configuration added. IP-based and distributed rate limiting (needs a proxy/Redis) and a WAF are not implemented.
- User-approved choice: delegated by the user ("make it professional"), 2026-12-23.

### Location search and Google Maps (2026-12-24)
- Decision: Customer booking and assigned-delivery views use Google Maps Platform in the browser: Maps JavaScript API for the route preview, Places API (New) Autocomplete plus Place Details with the Essentials fields `formattedAddress` and `location`, and Geocoding API only for current-location lookup or marker drag-end reverse geocoding. Autocomplete queries are debounced (~350 ms), limited to India region codes, started at 3 characters, and use a fresh `AutocompleteSessionToken` per selection session. The browser API key is supplied only through `VITE_GOOGLE_MAPS_API_KEY` (never a server secret), with HTTP referrer restrictions, API restrictions to those three APIs, quotas and billing/budget alerts; keys are not committed or shown in chat. A missing key, rejected key or failed map load shows a clear setup/error message; no fake or simulated map is rendered.
- Booking requires both pickup and drop-off coordinates in the UI and submits both pairs to the existing `delivery_requests` columns. The backend API keeps drop-off coordinates optional as a pair for backward compatibility with existing clients. Assigned Partners receive the delivery coordinates through the existing shared delivery-detail API (non-participants still receive 404), see both points on the read-only map and get external Google Maps directions links for pickup and drop-off. Customer detail also shows the read-only map. No database migration or schema change was needed (existing `delivery_requests` columns and pair/range constraints are reused).
- Google India pricing (official pricing page checked 2026-12-16) is pay-as-you-go with separate monthly per-SKU free usage caps, not unlimited free usage: 70,000 events each for Dynamic Maps, Autocomplete Requests, Place Details Essentials and Geocoding on India-eligible billing accounts, after which per-1,000 rates apply; Autocomplete Session Usage is unlimited when session tokens are used correctly. Quotas and budget alerts are required because usage beyond the caps is billable.
- Options considered: Google Maps Platform versus another provider/manual coordinates only; browser key versus server proxy; new columns versus reusing existing address/coordinate columns; making drop coordinates mandatory in the backend API versus keeping them optional as a pair.
- User-approved choice: User approved the 8-part plan with "yes start kar do" on 2026-12-24, including Google Maps Platform in the browser, existing columns, and frontend-enforced pickup + drop coordinates. Real key provisioning remains an operator setup step.
- Date: 2026-12-24
- Documents/tasks affected: `06-api-and-ui-planning.md`, `09-open-decisions.md`, `frontend/src/pages/customer/CreateRequestPage.tsx`, `frontend/src/pages/shared/DeliveryDetailPage.tsx`, `frontend/src/components/maps/`, `frontend/src/utils/googleMaps.ts`, `frontend/src/utils/deliveryPresentation.ts`, `frontend/.env.example`, `backend/tests/test_delivery_flow.py`; no migration/schema change.

### Customer to Delivery Partner role acquisition (P3-14, 2026-12-25)
- Decision: An authenticated active account whose `active_role` is `customer` can add the assigned `partner` role through `POST /api/auth/add-partner-role` and the Account panel's "Become a Delivery Partner" action. The endpoint does not require a new OTP, does not switch `active_role` away from `customer`, does not create a partner profile or approval, and is idempotent when the partner role is already assigned. Non-customer active accounts receive `403 customer_role_required`. Existing Partner profile/KYC onboarding and Admin review apply unchanged; switching `active_role` to `partner` still requires approval. No schema migration was needed because `user_roles` already supports multiple role capabilities. Other accounts with partner capability can use /api/auth/switch-role; partner role activation remains manual after approval.
- Options considered: OTP re-verification during upgrade versus using the existing authenticated active customer session; auto-switching active role versus keeping customer active until manual switch; automatic partner approval versus existing Admin review. The conservative default was approved.
- User-approved choice: User selected the proposed default with "P3-14 default se karo" on 2026-12-25.
- Date: 2026-12-25
- Documents/tasks affected: `backend/app/services/auth_service.py`, `backend/app/routes/auth_routes.py`, `backend/tests/test_authorization.py`, `frontend/src/AccountPanel.tsx`, `frontend/src/api.ts`, `backend/README.md`.

### Multi-service Customer–Partner connection (2026-12-25)
- Decision: The product direction changes from a delivery-only marketplace to a **Multi-Service Partner Platform** built around Requirement → qualified Partner discovery → connection → communication → mutual agreement → execution → completion → feedback. Existing delivery behaviour is preserved as the `delivery` (instant) category. Approved defaults for the Phase 2 questions:
  - Q1 v1 categories: Delivery (instant, pickup + drop) plus Electrician, Plumber, Carpenter and General help (quote, single work site). Construction/multi-partner projects later.
  - Q2 Identity KYC/approval stays account-wide and one-time; skills and experience are shown as *self-declared*; certificate verification later.
  - Q3 Errand/purchase-on-behalf is not in v1 until its money flow is decided.
  - Q4 Custom requirements go to the `general_help` category; only Partners who add that service receive them.
  - Q5 Customers can browse and invite only matched (qualified) Partners.
  - Q6 Quote availability = per-service "accepting new work" toggle + working hours text; no live GPS. Delivery keeps online/offline with live location.
  - Q7 Quote capacity is set per service profile, default 3, maximum 10.
  - Q8 Open quote requests last 7 days (or until the preferred start); agreement window after selection 72 hours (`QUOTE_REQUEST_DAYS`, `QUOTE_AGREEMENT_HOURS`).
  - Q9 At most 10 live responses per request (auto-match cap counts only pending/interested/standby/accepted).
  - Q10 Price limits per category: Delivery 10–50,000; quote categories 50–5,000,000 INR.
  - Q11 No automatic completion; the Customer confirms or reports an issue (rework loop); either party can report a problem.
  - Q12 No dispute mediation in v1; "Report a problem" creates a record reviewed in the Admin console.
  - Q13 Chat retention: kept (no deletion endpoint); a formal retention period is still open.
  - Q14 Ratings are Customer → Partner only, once per completed request, no edits.
  - Q15 Releasing/withdrawing/cancelling after terms are agreed (status `confirmed`) requires a reason, recorded on the timeline; no fees.
  - Additional implementation choices: quote selection keeps other interested Partners on *standby* until agreement; agreement versions are numbered per request and accepting requires the exact pending version; there is no in-place requirement edit (cancel and re-create before connection; amend terms after agreement); existing Partners were given a Delivery service profile (radius 50 km) by migration 009, and delivery matching now requires an active Delivery profile.
- Options considered: separate tables per service vs generalizing the existing request tables (generalized, names kept); first-accept-wins for all vs quote/compare for skilled work (both, per category); AI ranking vs rule-based (rule-based).
- User-approved choice: User approved the Phase 1 audit direction and selected "Haan, defaults theek" for Q1–Q15 and "Sab kuch bina ruke" (implement all tasks without stopping) on 2026-12-25.
- Date: 2026-12-25
- Documents/tasks affected: the nine multi-service documents listed in `README.md`, `01`, `02`, `06`, `11`, `backend/migrations/009_multi_service_connection.sql`, `schema.sql`, catalog/service-request/review services and routes, frontend service pages, `tests/test_service_requests.py`.

Still open from this direction: certificate/skill verification, on-hold state and milestones for long projects, multi-partner requests, request attachments and partner portfolio uploads, Partner → Customer ratings, chat retention period, dispute mediation, cancellation fees, payments.

### Partner-created services and dynamic matching (2026-12-25, supersedes the seeded catalogue)
- Decision: Services are **created by Partners**, not predefined by Admin. The seeded catalogue from migration 009 (`service_categories`/`service_skills`: delivery, electrician, plumber, carpenter, general_help) is retired from every customer- and partner-facing flow. Approved rules:
  - **One service per Partner account.** A Partner account can create and offer exactly one service (name, description, mode, experience, pricing information, service area, availability). Different Partners may offer the same type of service. A Partner manages only their own service.
  - **Admin approval per service.** A new service is `pending` until an active Admin approves it; Admin can reject (reason required) or suspend an approved service. Only approved services of KYC-approved, active Partners are matchable. Review decisions are append-only.
  - **D4 editing:** changing the service name, description or service mode sends the service back to `pending` (not matchable until re-approved). Changing price information, service area or availability does not need re-approval.
  - **Customer request without category cards:** the Customer describes the work (title, description, pickup-drop or on-site, location, timing, optional budget), submits it, then sees matching eligible Partners.
  - **Dynamic matching:** approved service + text relevance between the request and the Partner's service name/description/keywords (PostgreSQL full-text search, no AI) + service area + availability + existing approval/eligibility/capacity rules. Never all Partners.
  - **D1 selection — both options, chosen by the Customer:** (1) send the request to **one** chosen Partner, who accepts or declines; on decline the Customer can choose another; (2) send it to **up to 5** chosen matched Partners, each of whom accepts or declines. The existing price-agreement workflow continues after acceptance.
  - **D2 broadcast:** for pickup-drop services the Customer may optionally broadcast to nearby eligible online Partners; the first eligible acceptance wins under the existing reservation and locking rules.
  - **D3:** the three Delivery service rows created by the migration 009 backfill in the development database are deleted, not converted. Partner accounts, profiles, KYC, requests and history are preserved. Deletion requires explicit user confirmation after the dependency report.
  - **D5:** no new Partner profile or portfolio feature in this version; the existing Partner profile stays unchanged. Customers compare Partners using the existing match information (service name and description, self-declared experience, pricing information, distance, KYC-verified flag, platform reviews and completed-job count).
- Options considered: Admin catalogue vs Partner-created services; multiple services per account vs one; re-approval on every edit vs only on name/description/mode; converting vs deleting the backfilled rows; a new profile/portfolio page vs existing information.
- User-approved choice: Decisions D1–D5 and the one-service-per-account rule stated by the user on 2026-12-25.
- Date: 2026-12-25
- Documents/tasks affected: `customer_partner_connection_vision.md`, `customer_workflow.md`, `partner_workflow.md`, `matching_system_design.md`, `connection_and_agreement_lifecycle.md`, `database_gap_analysis.md`, `api_design.md`, `ui_ux_workflow.md`, `implementation_roadmap.md` (tasks PS-1…PS-9), migration `010_partner_created_services` (planned).

Confirmations (2026-12-25, user: "delete kar do  D1 b"):
- **D1 multi-send acceptance rule — option (b):** when a request is sent to several Partners, those who accept are listed (`interested`) and the Customer confirms one before the price agreement starts; the others wait on standby and close when terms are agreed. Requests sent to one Partner are reserved on acceptance; broadcasts keep first-acceptance-wins.
- **D3 deletion — approved:** migration `010_partner_created_services` deleted `partner_services` ids 1, 2, 3 (Partners 4, 7, 1; no dependent rows) in the development database. No other data was removed.
- Implementation details chosen: relevance = PostgreSQL full-text search (`english`) over the service name (weight A) and description (weight B) with a small generic-word list (English/Hinglish) removed from requirements; no separate keyword field (Partners put customer words in the description); suspended services can be reinstated by an Admin; the retired catalogue tables are kept inactive (non-destructive).
- Confirmations (2026-12-27): **combined KYC + service approval** — the Partner can add/update the service only after KYC is submitted (draft/not_submitted/rejected block it); Admin reviews KYC and service together on the application detail page; approving KYC approves a pending service atomically in the same transaction; service approval is blocked until KYC is approved (`kyc_approval_required`); after approval, non-reviewed service edits stay approved and reviewed-field edits re-submit separately. **Always-visible dashboard maps** — both Customer and Partner dashboards always render the Google Map (using real API data only): Customer shows active delivery route pins, active service work-location pin, or default India overview with a message; Partner shows active route/work pin, otherwise fresh live location when online, else service base location, else default India overview.

## Decision discipline
For each decision, record:
- Decision:
- Options considered:
- User-approved choice:
- Date:
- Documents/tasks affected:
