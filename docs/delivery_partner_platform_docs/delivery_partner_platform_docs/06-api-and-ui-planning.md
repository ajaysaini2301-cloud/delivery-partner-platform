# 06 — API and UI Planning

Endpoint names below are domain planning examples, not finalized contracts. Inspect existing routes and naming before implementation.

## API domains
### Authentication and accounts
- Registration
- Login/logout
- Contact verification and resend
- Current account/profile
- Active role selection/switching

### Admin and Partner onboarding
- List/filter Partner applications
- View Partner application
- Approve/reject application
- Review history

Partner-facing onboarding endpoints and the protected Admin authentication/application review APIs and React Admin console are implemented (see the implemented contracts below).

### Partner availability and location
- Set Online/Offline
- Update supported availability state
- Share/update location under controlled permissions
- Nearby eligible Partner discovery

### Customer delivery requests
- Create/edit draft request
- Submit request
- Select Partners or open request
- View request and status
- Cancel request subject to agreed rules

### Partner offers
- List received offers
- Accept/decline offer
- View offer/reservation status

### Negotiation
- Submit offer/counteroffer
- Accept/reject offer
- Retrieve negotiation history
- Mutual confirmation

### Delivery
- Pickup progression
- In-progress updates
- Delivery completion
- Exception/dispute flow after rules are finalized

## Frontend screen domains
### Shared
- Registration
- Login
- Contact verification
- Account/role state
- Profile and settings

### Customer
- Customer home
- Create delivery request
- Select timing and pricing mode
- Nearby Partner discovery/selection
- Request tracking
- Negotiation/confirmation
- Delivery details/history

### Partner
- Partner onboarding/status
- Partner home/dashboard
- Manual Online/Offline control
- Incoming offers
- Request details
- Negotiation/confirmation
- Active delivery and history

### Admin
- Admin login using secure existing/provisioned Admin identity
- Partner application list
- Partner application detail/review
- Approval/rejection actions
- Review history

## API contract rules
- Define request/response schemas before coding each feature.
- Use consistent error format and HTTP status codes.
- Enforce permissions and state transitions on the backend.
- Paginate list endpoints.
- Do not return unnecessary personal data.
- Use idempotency or safe duplicate handling for critical actions where needed.

## Implemented Partner onboarding contracts (2026-12-22)
Partner-facing endpoints (active account with assigned `partner` role; own records only):
- `GET /api/partner/profile` — account summary, partner profile or `null`, completion, KYC summary.
- `PUT /api/partner/profile` — partner fields only; account identity fields rejected as `account_fields_read_only`.
- `POST /api/partner/profile/photo` — multipart `photo`; private preview via `GET /api/partner/profile/photo` (blob).
- `GET /api/partner/kyc` — status, required/supported types, current documents, outstanding/replacement lists, latest review, capabilities.
- `POST /api/partner/kyc/documents` — multipart `document_type`, `document`, optional `document_number`; uploads/replacements return updated KYC payload.
- `GET /api/partner/kyc/documents/<document_id>/file` — authenticated owner-only blob with attachment disposition.
- `POST /api/partner/kyc/submit` — submit draft or resubmission when profile and required documents are complete.

Frontend routes (navigation guard only; backend authoritative):
- `/partner/profile` — profile summary and photo management.
- `/partner/profile/edit` — profile create/edit form with locked state.
- `/partner/kyc` — KYC document upload/replace/download and submission.
- `/partner/kyc/status` — status, review updates, progress checklist and refresh.
- `/` — existing auth/account screen; partner-role accounts see the workspace link.

## Implemented Admin contracts (2026-12-23)

Admin authentication uses a separate `dpp_admin_session` HttpOnly cookie scoped to `/api/admin` and CLI-provisioned accounts only:

- `POST /api/admin/auth/login` — `{"email_or_mobile": "...", "password": "..."}` → `{"admin": {...}}`.
- `POST /api/admin/auth/logout` — revokes the Admin session and clears the Admin cookie.
- `GET /api/admin/auth/me` — current active Admin account.

Protected Admin application review APIs (all require an active Admin session, always return `Cache-Control: private, no-store`, and never expose storage keys, raw document numbers/hashes or file hashes):

- `GET /api/admin/partner-applications` — filter by KYC status, search full name/email/mobile/user ID and paginate with `limit` and `offset`.
- `GET /api/admin/partner-applications/<user_id>` — account/profile summary, current KYC document metadata, append-only review history and allowed review targets.
- `GET /api/admin/partner-applications/<user_id>/photo` — private profile photo loaded inline through an authenticated request.
- `GET /api/admin/partner-applications/<user_id>/documents/<document_id>/file` — private attachment download.
- `POST /api/admin/partner-applications/<user_id>/review` — `{"target_status": "...", "reason": "...", "required_document_types": [...]}`. Transitions are `submitted→under_review` and `under_review→approved|rejected|resubmission_required`; reviewer identity always comes from the authenticated Admin, with active-Admin and self-review checks.

Frontend routes (navigation guards only; backend authoritative):

- `/admin/login` — separate Admin sign-in; no public Admin registration.
- `/admin/applications` — URL-synced status/search/offset list with loading, error, empty and pagination states.
- `/admin/applications/:partnerId` — profile/photo, private KYC document preview/download, review history and allowed review actions.
- `/` and `/partner/*` remain separate from the Admin console; Customer/Partner cookies never authenticate Admin APIs.

Exact validation rules, cookie options and error codes are documented in `backend/README.md`. Revocation/suspension and reopening approved/rejected decisions remain deferred.

## Multi-service contracts (2026-12-25)
New and changed endpoints (catalog, Partner service profiles, quote requests, interest/selection, agreements, quote execution, reviews, problem reports, Admin reports) are specified in `api_design.md`.

## Implemented delivery contracts (2026-12-23)
All responses use `{"error": "<code>"}` for failures and `Cache-Control: private, no-store`. Participation is enforced server-side; non-participants receive `404 request_not_found`.

Partner (approved, active partner role): `GET/PUT /api/partner/availability` (`{status: online|offline, latitude, longitude}`), `PUT /api/partner/location`, `GET /api/partner/offers?status=pending|all`, `POST /api/partner/offers/<id>/accept|decline`, `GET /api/partner/deliveries?status=`, `POST /api/partner/deliveries/<id>/withdraw|pickup|complete|fail`.

Customer (active customer role): `GET /api/customer/partners/nearby`, `POST/GET /api/customer/requests`, `POST /api/customer/requests/<id>/offers|broadcast|cancel|release`.

Shared by both parties: `GET /api/deliveries/<id>` (detail, `allowed_actions`, price history, timeline), `POST /api/deliveries/<id>/price` (counter-offer), `POST /api/deliveries/<id>/confirm`, `GET/POST /api/deliveries/<id>/messages`; `GET /api/notifications`, `POST /api/notifications/read`.

Request lifecycle: `open -> reserved -> confirmed -> picked_up -> completed`, with `cancelled`, `expired` and `failed` terminals; `reserved/confirmed -> open` on withdraw/release/reservation expiry.

Frontend routes: `/customer/requests`, `/customer/requests/new`, `/customer/requests/:requestId`, `/customer/notifications`, `/partner/dashboard`, `/partner/offers`, `/partner/deliveries`, `/partner/deliveries/:requestId`, `/partner/notifications`.
