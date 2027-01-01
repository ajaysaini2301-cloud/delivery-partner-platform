# Delivery Partner Platform API

## Local development startup

Use two terminals from the project root. The backend loads `backend/.env` during application import; keep that file private and do not paste its contents into logs or support messages.

Terminal 1 (PowerShell):

```powershell
Set-Location backend
.\.venv\Scripts\python.exe run.py
```

Terminal 2 (PowerShell):

```powershell
Set-Location frontend
npm.cmd run dev
```

The Vite development server listens on `http://127.0.0.1:5173` and proxies `/api` to `http://127.0.0.1:5000` by default. Set `VITE_API_TARGET` in `frontend/.env.local` only if the backend uses a different address, then restart Vite. The browser API client uses relative `/api` requests and credentialed cookies.

## API errors

API errors use JSON with a stable machine-readable code, for example `{"error":"unauthenticated"}`. Expected route and validation errors keep their specific codes. Flask HTTP errors are returned as JSON codes such as `not_found`; unexpected failures return `{"error":"internal_server_error"}` without database or provider details. Clients should use the HTTP status and error code rather than display internal exception text.

Multipart requests have a global 11 MB request ceiling (`MAX_CONTENT_LENGTH`) and tighter per-file limits in the upload services; oversized request bodies return `413`, with upload validation-specific codes such as `file_too_large` or `request_entity_too_large`.

For a quick unauthenticated API check, request `http://127.0.0.1:5000/api/auth/me` directly or `http://127.0.0.1:5173/api/auth/me` through the Vite proxy. A `401 unauthenticated` response is expected without a session. The root `/` route is not an API health endpoint and may return 404.

## Database setup

Configure `backend/.env` with PostgreSQL settings and a random `SECRET_KEY` of at least 32 characters. Keep `.env` private. Apply `migrations/schema.sql` to a new database before starting the app, and apply numbered migrations in order to existing databases as described in `migrations/README.md`. The ledger versions `001_account_active_role`, `002_partner_profile_kyc` and `003_admin_access` have been applied to the local development and isolated `delivery_partner_test` databases. A clean install from `migrations/schema.sql` includes the Partner profile/KYC and Admin tables and records all three versions in `schema_migrations`.

The application uses `psycopg2` with a `ThreadedConnectionPool`; connections are committed or rolled back and returned to the pool when their context exits. The pool closes when `run.py` exits.

Set `FRONTEND_ORIGINS` to a comma-separated list of trusted browser origins. The default allows `http://127.0.0.1:5173` and `http://localhost:5173` for local development. Credentialed CORS is enabled for `/api/*`, with `GET`, `POST`, `PUT` and `OPTIONS` methods.

Partner upload configuration:

- `PRIVATE_UPLOAD_ROOT` is the private file storage root (default `private_uploads`, relative to the backend directory). It must be outside public web trees; the storage helper rejects configured roots inside `frontend/public`, `frontend/dist`, or `backend/app/static`. Never expose this directory through a web server.
- `KYC_REQUIRED_DOCUMENT_TYPES` is a non-empty comma-separated subset of `aadhaar,pan,address_proof` (default all three). Configuration is normalized in supported order and fails closed if empty or containing an unsupported type.

## Authentication

The API exposes registration, email/mobile OTP verification, OTP resend, login, logout, current user, and role switching under `/api/auth`. Passwords use Argon2id; OTP and session values are stored only as keyed hashes. Session tokens are held in HttpOnly cookies. Cookies use `Secure` outside `APP_ENV=development`.

Email OTP uses the standard-library SMTP client with TLS: ports other than 465 use STARTTLS, while port 465 uses implicit TLS. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASSWORD`; `SMTP_FROM` is optional and defaults to `SMTP_USER`. The SMTP password is only read by the backend.

SMS delivery is an adapter interface only because no SMS provider has been selected. Registration therefore continues to return `503 otp_delivery_unavailable` before writing an account until both SMTP settings are complete and a real SMS adapter is selected and installed. `/resend-otp` remains unavailable while SMS is not configured. No OTP is returned in API responses. Do not mark the SMS adapter ready until its real provider integration and credentials are in place.

`DEV_MODE` defaults to `false`. For local-only terminal OTPs, set `DEV_MODE=true` and both `FLASK_ENV=development` and `APP_ENV=development`. When enabled, real provider delivery is skipped and generated codes are printed only by the backend process; they are never returned to the frontend/API. The flag is ignored unless all three conditions match, so production settings cannot enable this path. Never set `DEV_MODE=true` in production.

The active role is account-wide (`users.active_role`) and must be one of the account's assigned roles; switching a role updates it for every session of that account. Verified customer registrations start with `active_role=customer`. Partner-only registrations keep `active_role` empty until KYC approval, but an active account with an assigned `partner` role can access the Partner onboarding workspace to complete its profile and KYC. Switching the active role to `partner` remains blocked with `403 partner_approval_required` until the KYC application is approved. Approval never switches the active role automatically and does not represent delivery availability or Online status. An authenticated active account with active role `customer` can add the assigned `partner` role via `POST /api/auth/add-partner-role`; this is idempotent, keeps `active_role=customer`, and does not create a profile or approval. Partner onboarding uses the existing profile/KYC flow, and approval is still required before switching the active role.

## Admin authentication and provisioning

Admin access is separate from Customer/Partner accounts and is never created through public registration or `/api/auth`. Admin accounts are provisioned only from the backend CLI with hidden password prompts:

```powershell
Set-Location backend
.\.venv\Scripts\python.exe create_admin.py
```

The CLI asks for full name, email, mobile and password (12–256 characters) with `getpass`, never accepts the password as an argument, and never prints the password or hash. It creates an active, verified `users` identity with no `user_roles` rows plus an active `admin_users` capability row linked to that user id. Duplicate email/mobile addresses and invalid fields fail without creating anything. Do not expose this command through any HTTP endpoint.

Admin sessions use the separate HttpOnly `dpp_admin_session` cookie scoped to `/api/admin` (SameSite=Lax, Secure outside `APP_ENV=development`, 12-hour max age). Tokens are stored only as keyed HMAC-SHA256 hashes in `admin_sessions`; logout revokes the session and clears the cookie. Admin auth endpoints live under `/api/admin/auth`: `POST /login` (`{"email_or_mobile": "...", "password": "..."}` → `{"admin": {...}}`), `POST /logout` and `GET /me`. Invalid credentials return `401 invalid_admin_credentials`; inactive Admin capability or unavailable account status returns `403 admin_access_denied`; a missing, expired or revoked Admin session returns `401 admin_authentication_required`. The Admin cookie cannot authenticate `/api/auth` or Partner APIs, and Customer/Partner session cookies cannot authenticate `/api/admin` routes. `@require_admin` in `app/utils/route_guards.py` authenticates the Admin cookie via `load_admin_for_session()` and sets `g.admin` (`AdminContext`); it never falls back to Customer/Partner sessions.

## Authorization

Reusable backend primitives live in `app/services/authorization.py`. `authenticate()` loads an active session and fresh server-side account state (roles, account-wide active role, partner approval status). Partner approval is read from `partner_profiles.approval_status`; an account without a profile has no approval status.

- `require_customer()` requires the active role `customer` and does not depend on partner approval.
- `require_partner_onboarding()` requires an active account with the `partner` role assigned, regardless of the current active role or approval status. This lets pending partner-only accounts complete onboarding.
- `require_approved_partner()` requires the `partner` role, active role `partner`, and `approval_status=approved`. Pending, submitted, under-review, resubmission-required, rejected, and profile-less partner accounts remain blocked from partner operations.

Flask routes use the decorators in `app/utils/route_guards.py`: `@require_authenticated`, `@require_customer`, `@require_partner_onboarding`, and `@require_approved_partner`. They set `flask.g.account` to the loaded `AccountContext` and return JSON errors with HTTP status codes: `401 unauthenticated`, `403 account_unavailable`, `403 active_role_required`, `403 role_not_assigned`, `403 partner_approval_required`, and `400 invalid_role`. `@require_admin` authenticates the separate Admin session cookie via `load_admin_for_session()`, sets `g.admin` to `AdminContext`, and returns `401 admin_authentication_required` or `403 admin_access_denied`. `/api/auth/me` uses `@require_authenticated`. Frontend-supplied roles or statuses are never accepted as authorization input.

## Partner profile and KYC onboarding

All endpoints below require an active account with the assigned `partner` role and only operate on the authenticated account's own data. Cross-account document IDs return `404 document_not_found`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/partner/profile` | Account summary, partner profile or `null`, completion, KYC summary |
| `PUT` | `/api/partner/profile` | Create or update partner details and recompute completion |
| `POST` | `/api/partner/profile/photo` | Upload or replace the private profile photo (multipart field `photo`) |
| `GET` | `/api/partner/profile/photo` | Fetch the private profile photo as a blob |
| `GET` | `/api/partner/kyc` | KYC status, current documents, requirements, review summary and capabilities |
| `POST` | `/api/partner/kyc/documents` | Upload or replace a KYC document (multipart `document_type`, `document`, optional `document_number`) |
| `GET` | `/api/partner/kyc/documents/<document_id>/file` | Download an owned KYC document with attachment headers |
| `POST` | `/api/partner/kyc/submit` | Submit a complete draft or resubmission for review |

Profile data rules:

- `account.full_name`, `account.email` and `account.mobile` are read-only here and returned under `account`. `PUT` accepts exactly `date_of_birth`, `gender`, `address_line`, `city`, `state` and `pincode`; sending account identity fields returns `400 account_fields_read_only`.
- `date_of_birth` is an ISO date from 1900-01-01 through the date 18 years before today. `gender` is `male`, `female` or `other`. `address_line` is 5–255 characters with at least three letters/digits and no control characters. `city` and `state` are 2–100 letters with limited punctuation (` .'-&`). `pincode` is a 6-digit Indian pincode starting with 1–9.
- Completion covers the six profile fields plus `profile_photo`. No saved profile row is 0%; a saved profile without a photo is 86%; a saved profile with a photo is 100%. Profile photo and KYC uploads require a saved profile row (`409 profile_required`).
- Profile and photo edits are allowed only in `not_submitted`, `draft`, and `resubmission_required`; `submitted`, `under_review`, `approved`, and `rejected` return `409 kyc_locked`.

File validation and privacy:

- Profile photos accept JPEG, PNG, or WebP up to 2 MB. KYC documents accept PDF, JPEG, or PNG up to 5 MB.
- Validation checks the filename extension, declared MIME type, size, binary signature, and actual parsed content. PDFs must be unencrypted with 1–20 valid pages. Images must be non-animated, parse fully, and stay within 10,000 px per side and decompression limits. Empty, truncated, mismatched, or unsupported files are rejected.
- Accepted bytes are stored privately under randomized 48-hex-character names in `PRIVATE_UPLOAD_ROOT/kyc/` or `PRIVATE_UPLOAD_ROOT/profile-photos/`. Database rows store only relative storage keys; keys, hashes, and file paths are never returned or logged.
- Superseded profile photos are deleted after a successful replacement. Replaced KYC documents remain as non-current version history and their private files are retained.
- File responses use `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. KYC downloads use `Content-Disposition: attachment` with `{document_type}-{document_id}-v{version}{ext}`.
- Aadhaar numbers are normalized to 12 digits starting 2–9 (spaces/hyphens stripped); PANs are normalized to uppercase and validated as `ABCDE1234F`. Only a keyed HMAC-SHA256 digest (`SECRET_KEY`) is stored in `document_number_hash`, and the raw number is never returned or logged. Address proof takes no document number. A duplicate current document type/number pair returns `409 duplicate_document_number`.

KYC statuses and transitions:

- Statuses are `not_submitted`, `draft`, `submitted`, `under_review`, `approved`, `rejected`, and `resubmission_required`.
- The first document upload moves `not_submitted` to `draft`. Uploading replacements keeps `draft` or `resubmission_required`. Submission requires a complete profile and all required current documents (including requested replacements), and transitions `draft` or `resubmission_required` to `submitted`; failures return `409 profile_incomplete`, `409 required_documents_missing`, or `409 kyc_locked`.
- Admin review transitions are implemented in `partner_kyc_service.review_transition()` and exposed through the protected Admin review API below. Allowed transitions are `submitted → under_review` and `under_review → approved | rejected | resubmission_required`. The reviewer must be an active Admin capability account and self-review is forbidden; rejection and resubmission require a trimmed reason of 1–1000 characters, and `resubmission_required` requires at least one supported document type to replace. `approved` and `rejected` are final under the current model.
- `partner_profiles.approval_status` is kept aligned with KYC status by a database check constraint: `approved → approved`, `rejected → rejected`, otherwise `pending`. Review history in `partner_approval_reviews` is append-only, enforced by a database trigger.
- Revocation/suspension policy and reopening approved/rejected decisions remain deferred; production object storage and real SMS delivery also remain open.

Expected onboarding error codes include `invalid_profile_data`, `account_fields_read_only`, `kyc_locked`, `profile_required`, `profile_incomplete`, `required_documents_missing`, `invalid_document_type`, `invalid_document_number`, `document_number_not_supported`, `unsupported_file_type`, `invalid_file_content`, `file_too_large`, `request_entity_too_large`, `document_required`, `file_required`, `duplicate_document_number`, `profile_photo_not_found`, `document_not_found`, and `document_file_unavailable`.

## Admin partner application review

All routes below require an active Admin session (`@require_admin`). Missing/expired sessions return `401 admin_authentication_required`; inactive Admin capability or unavailable account status returns `403 admin_access_denied`. Every response includes `Cache-Control: private, no-store`. File responses also include `X-Content-Type-Options: nosniff`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/partner-applications` | List, filter, search and paginate Partner applications |
| `GET` | `/api/admin/partner-applications/summary` | Per-status application counts (optional `search` filter) |
| `GET` | `/api/admin/partner-applications/<user_id>` | Detail, current KYC document metadata, review history and allowed actions |
| `GET` | `/api/admin/partner-applications/<user_id>/photo` | Fetch the private profile photo inline |
| `GET` | `/api/admin/partner-applications/<user_id>/documents/<document_id>/file` | Download a private KYC document with attachment headers |
| `POST` | `/api/admin/partner-applications/<user_id>/review` | Record a review transition |

List rules:

- Query parameters: optional `status` (one of the KYC statuses), `search` (max 100 characters; case-insensitive substring over full name, email and mobile, or exact user ID), `limit` (1–50, default 20) and `offset` (0–1,000,000, default 0). Invalid filters return `400 invalid_filter`; invalid pagination returns `400 invalid_pagination`.
- Response: `{"items": [...], "pagination": {"total", "limit", "offset", "has_more"}, "filters": {"status", "search"}}`. Items include applicant contact summary, city/state, KYC and approval statuses, submission/update timestamps and `has_profile_photo`. Ordering is most recently submitted first, then most recently updated. Storage keys are never returned.
- Summary endpoint accepts optional `search` using the same validation; invalid search returns `400 invalid_filter`. Response: `{"status_counts": {...all KYC statuses...}, "total", "search"}` with zero counts included for every status.

Detail and file rules:

- Detail exposes the account summary, partner profile fields, current document metadata (`id`, `document_type`, `version`, `mime_type`, `file_size_bytes`, `has_document_number`, `uploaded_at`), append-only review history (`reviewer_full_name`, transition, reason, required document types, timestamp), `allowed_review_targets` computed from the current KYC status, and timestamps. Raw document numbers, document-number hashes, file hashes and storage keys are never returned.
- Missing applications return `404 partner_application_not_found`; unknown documents return `404 document_not_found`; a missing profile photo returns `404 profile_photo_not_found`; missing files on disk return `404 document_file_unavailable` or `404 profile_photo_unavailable`.
- Photo responses are inline; document downloads use `Content-Disposition: attachment` with filename `{document_type}-{document_id}-v{version}{ext}`.

Review rules:

- Body accepts `{"target_status": "...", "reason": "...", "required_document_types": [...]}`. Allowed transitions are `submitted → under_review` and `under_review → approved | rejected | resubmission_required`. Sending `reviewer_user_id` or `reviewer_id` in the body returns `400 invalid_review_data`; the reviewer is always the authenticated Admin from `g.admin`.
- Reviewer self-review returns `403 self_review_forbidden`. Rejection and resubmission require a trimmed reason of 1–1000 characters; resubmission requires at least one supported unique document type; approval takes no required documents. Invalid input returns `400 invalid_review_data`; illegal state transitions return `409 invalid_kyc_transition`.
- Success returns `{"review": {...}, "application": {...updated detail...}}`. `approval_status` stays aligned via the database constraint. `approved` and `rejected` are final under the current model; revocation/suspension and reopening decisions remain deferred.
- Approval unlocks the Partner's manual switch to the `partner` role; it does not auto-switch the active role or set Online availability.

Admin error codes include `admin_authentication_required`, `admin_access_denied`, `invalid_admin_credentials`, `invalid_filter`, `invalid_pagination`, `partner_application_not_found`, `profile_photo_not_found`, `profile_photo_unavailable`, `document_not_found`, `document_file_unavailable`, `self_review_forbidden`, `reviewer_not_authorized`, `invalid_review_data`, and `invalid_kyc_transition`.

## Partner onboarding frontend

The React app uses `BrowserRouter` with the existing account/login screen at `/` and protected onboarding routes:

- `/partner/profile` — profile summary, completion, read-only account details, profile photo preview/upload with progress.
- `/partner/profile/edit` — create/edit partner details, or a locked-state explanation.
- `/partner/kyc` — KYC status, required/current documents, upload/replace/download flows with progress, resubmission notes, and submit confirmation.
- `/partner/kyc/status` — approval summary, latest review, progress checklist, required-document summary, and refresh.

`PartnerRoute` only gates navigation; every backend endpoint re-checks authorization. `AccountPanel` links partner-role accounts to the onboarding workspace. API access goes through `src/services/partnerService.ts`, using the shared cookie-authenticated `api` client and a separate `uploadApi` client (no default JSON `Content-Type`, for multipart boundaries and upload progress). Blob errors are decoded to retain stable API codes.

## Admin frontend

The React app exposes a separate Admin console whose session check and routes are independent of the account screen:

- `/admin/login` — Admin sign-in form using email/mobile and password, with hidden-password toggle, error mapping and a safe return path after login.
- `/admin/applications` — paginated application queue with KYC-status filter, search over name/email/mobile/user ID (URL query params preserve filters), loading/error/empty states and links to application detail.
- `/admin/applications/:partnerId` — application summary, partner profile and private photo preview, current KYC documents with authenticated preview modal and download, append-only review history, and review actions (start review; approve, reject, or request resubmission with reason, required document checkboxes and final-decision confirmation).

`src/routes/AdminRoute.tsx` checks `GET /api/admin/auth/me` separately from the Customer/Partner session; unauthenticated visitors are redirected to `/admin/login`, inactive Admin accounts see an access-unavailable screen, and network failures show a retry state. `src/layouts/AdminLayout.tsx` handles Admin logout and session-expiry navigation. `src/services/adminService.ts` wraps the Admin auth, list/detail, private file and review APIs and decodes blob error bodies to retain stable API codes. Private photos/documents are loaded as blobs through authenticated requests only; object URLs are revoked when replaced, closed or unmounted, and no private file data or credentials are stored in browser storage. Route guards are navigation-only; every backend Admin endpoint enforces authorization and `no-store` responses.

## Multi-service connection and Partner-created services (migrations 009–010)

Apply `migrations/010_partner_created_services.sql` after 009 (test database first). It replaces the seeded catalogue with Partner-created services (one per Partner account, Admin approval via `/api/admin/services`), deletes the catalogue-based `partner_services` rows created by 009, and lets Customers create requests without a category and send them to one Partner, up to five, or (pickup-drop) broadcast. Restart running API processes after applying it.


Apply `migrations/009_multi_service_connection.sql` to the `_test` database first, then to the development database. It adds the service catalog (`service_categories`, `service_skills`), per-category Partner service profiles (`partner_services`, `partner_service_skills`), generalizes `delivery_requests`/`delivery_offers` for quote-based services, adds message threads, versioned `service_agreements`, `service_reviews` and `problem_reports`, and gives every existing Partner a Delivery service profile. Restart running API processes after applying it: older code cannot insert requests once `category_id` is mandatory.

Optional settings: `QUOTE_REQUEST_DAYS` (default 7) and `QUOTE_AGREEMENT_HOURS` (default 72). Contracts, validation rules and error codes are in `docs/.../api_design.md`; business rules in `connection_and_agreement_lifecycle.md`.

## Tests

Run tests from this directory with `python -m pytest` (or `.\.venv\Scripts\python.exe -m pytest -q`). Provider-readiness tests clear development-mode and provider environment variables explicitly, so they do not depend on local `.env` flags. Upload tests override `PRIVATE_UPLOAD_ROOT` with temporary directories.

Integration tests can request the `test_db_connection` fixture. Set `TEST_DATABASE_URL` in the test process (or in the private `backend/.env`, which `tests/conftest.py` loads without overriding process variables) to a dedicated PostgreSQL database whose name ends in `_test` (for example, `delivery_partner_test`). Provision it once and apply the current baseline schema:

```powershell
psql -h localhost -U postgres -d postgres -c "CREATE DATABASE delivery_partner_test;"
psql -h localhost -U postgres -d delivery_partner_test -v ON_ERROR_STOP=1 -f .\migrations\schema.sql
```

The fixture rejects missing, non-test, or `DB_NAME`-matching targets before connecting, and rolls back and closes its connection after each test. If `TEST_DATABASE_URL` is unset, integration tests are skipped. Unit tests do not require this variable. Keep the URL private and create/prepare the test database separately; no test fixture creates or drops databases. On 2026-12-23 the full suite passed with 86 tests, including the migration ledger check for all three versions, Admin provisioning/CLI/session/review tests, and the login-cookie partner-route check.
