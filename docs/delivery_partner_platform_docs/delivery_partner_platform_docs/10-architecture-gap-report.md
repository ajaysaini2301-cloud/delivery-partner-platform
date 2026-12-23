# Architecture Gap Report and Implementation Plan

**Audit date:** 2026-12-21  
**Scope:** Existing repository, local runtime, PostgreSQL schema, authentication and role foundation.  
**Method:** Read-only inspection and non-destructive runtime checks. No application or database changes were made for this audit.

## 1. Executive summary

The repository already has a working React/Vite frontend, a Flask backend, a PostgreSQL schema, and a basic registration/OTP/session foundation. The database is reachable and contains the four current identity tables. The frontend build passes. Backend tests pass when run with provider delivery disabled, but three tests fail under the current local development environment because they assume development OTP mode is disabled and the provider-unavailable path is active.

The project is a foundation, not yet the full Delivery Partner Platform. The largest product gaps are Partner approval and authorization, account-level active-role enforcement, and all delivery request, matching, negotiation and delivery domains. Provider-dependent OTP delivery is also incomplete because no real SMS provider has been selected or integrated.

No seller, product catalogue, payment, matching, availability, location, chat or delivery lifecycle functionality should be added until its roadmap task and relevant open decisions are addressed.

## 2. Verified repository and runtime baseline

- Repository folders present: `backend/`, `frontend/`, `docs/` and `infrastructure/`.
- Git metadata was not found at the workspace root during the audit.
- Frontend: `http://127.0.0.1:5173/` returned HTTP 200. `npm.cmd run build` passed.
- Backend: port 5000 responded; `GET /` returned HTTP 404. This confirms an HTTP response, not API health.
- PostgreSQL: port 5432 was reachable, and a read-only pooled query connected to `delivery_partner_db`.
- Database `public` schema contains `users`, `user_roles`, `user_sessions` and `otp_verifications`.
- No `schema_migrations` table or migration history was found. `backend/migrations/schema.sql` is the only SQL schema/migration file found.
- Live constraints and indexes matched the current SQL file, including the case-insensitive email unique index and `user_sessions.active_role`.
- PostGIS is not installed. There are no geospatial tables/columns in the current schema, so no geospatial dependency is needed for the current identity foundation.

## 3. Current authentication and role capabilities

### Present

- Registration validates and normalizes user input, hashes passwords with Argon2id, creates the user and initial role transactionally, and stores OTP hashes.
- Email and mobile verification checks OTP expiry and attempt limits. The account becomes active only after both contacts are verified.
- OTP resend enforces a server-side cooldown and replaces the previous unverified code.
- Login accepts email or mobile and password, rejects unverified/suspended/disabled accounts, and creates a random session token. Only its HMAC hash is stored.
- Session cookie uses `HttpOnly`, `SameSite=Lax`, and the configured secure setting. Logout revokes the database session; `/me` validates expiry and revocation.
- SQL uses parameters for values, and public registration accepts only customer or partner roles.
- A local OTP terminal path exists behind the explicit development-mode gate. It does not return OTP values in the API contract.
- Frontend has registration and OTP screens and an Axios client with credentialed requests. It does not yet have login, current-account or role-selection screens.

### Gaps and risks to address in the roadmap

1. **Partner approval is not modelled.** There is no partner profile, approval state, reviewer identity, review history or admin operation. A partner role switch is currently rejected unconditionally; it cannot distinguish pending from approved.
2. **Active role scope differs from the product rule.** `active_role` is stored per session. Multiple concurrent sessions could therefore select different roles, while the product rule says one active role per account.
3. **OTP delivery is incomplete.** SMTP is available as an integration path, but the SMS provider remains an adapter boundary with no selected real adapter. Non-development registration must fail closed unless both channels are configured.
4. **Provider delivery can fail after registration commits.** The user and OTP rows are committed before external delivery. If a real delivery call fails partway through, the API can report 503 while leaving a pending account and OTP rows. A retry/recovery design is needed before production provider rollout; do not fake delivery or claim success.
5. **Test setup is environment-sensitive.** Current local dev OTP mode makes provider-readiness tests return a different result. Observed backend result: 13 passed and 3 failed with current process environment; all 16 passed when the process environment temporarily set `DEV_MODE=false`. No `.env` values were changed.
6. **No isolated test-database workflow is established.** Existing tests are mostly unit tests. Database integration tests need a separately configured test database before adding integration coverage.
7. **API error consistency needs an explicit foundation task.** Expected application errors use JSON codes, but uncaught database/runtime failures may still result in Flask's generic 500 response. Internal details must not be returned to clients.
8. **Rate limits are absent.** Login, OTP verification and resend currently need a defined rate-limiting strategy before production exposure.
9. **No versioned migration workflow exists.** The current schema file is repeatable in parts (`IF NOT EXISTS`) but is not a migration history. New schema changes need manual, ordered SQL migration files, tested against an isolated database with documented rollback implications.

## 4. Implementation plan aligned to the roadmap

The following sequence keeps each roadmap task as a separate review unit. Do not combine stages or start the next task until the current task is reviewed and accepted.

### Stage 1 — Project foundation

1. **T01.1:** Verify frontend/backend startup commands, environment loading and current runtime. Document expected local commands and observed results.
2. **T01.2:** Verify PostgreSQL connection configuration and pool lifecycle without printing secrets.
3. **T01.3:** Establish a manual SQL migration convention: ordered migration filenames, application instructions, tracking policy and rollback notes. Preserve existing `schema.sql` and inspect before any schema edit.
4. **T01.4:** Define and implement consistent JSON API error handling for expected and unexpected failures without exposing database details.
5. **T01.5:** Configure a dedicated test database and test settings; confirm tests cannot target the normal development/production database accidentally.

### Stage 2 — Identity and authorization

1. **T02.1:** Finalize the account, role and partner-approval data model. Resolve whether active role is account-wide and how an approved partner role is represented.
2. **T02.2–T02.4:** Complete registration, session and contact-verification behavior. Select and configure real email/SMS providers before claiming delivery or enabling production registration.
3. **T02.5:** Enforce the approved active-role policy on the backend and add matching UI only after the contract is settled.
4. **T02.6:** Add reusable backend authorization checks and tests, including customer access independent of partner approval and partner-only access after approval.

### Stage 3 — Partner onboarding and Admin approval

Do not implement approval routes before settling Admin provisioning, partner onboarding fields, rejection reasons and re-application policy. Then add the partner profile/review model, auditable decisions, protected Admin APIs, UI, and tests proving pending/rejected partners cannot use partner operations and approved partners start Offline.

### Later stages

Implement availability/location, delivery requests, matching, negotiation, communication, delivery execution and payment only in their roadmap order. Before each stage, resolve the related entries in `09-open-decisions.md`. Enforce critical transitions in PostgreSQL transactions and backend authorization. Do not introduce simulated payments, provider success, or client-authoritative state.

## 5. Open decisions that block later tasks

Resolve these when the corresponding task begins, not by silently choosing defaults:

- **Identity/Admin:** approval revocation/suspension policy and whether approved/rejected decisions can later be reopened. Onboarding fields, rejection/resubmission rules and CLI-only Admin provisioning/authentication are resolved; see sections 17–18.
- **Role policy:** active role at account or session scope; exact behavior for an account with both customer and partner roles.
- **Providers/operations:** SMS provider; production email configuration; maps/geocoding provider; hosting and deployment target.
- **Availability/location:** availability state meanings/transitions, location consent/update rate, radius and distance calculation.
- **Matching:** recipient order/limit, offer expiry, reservation timeout and behavior after a reservation is not confirmed.
- **Pricing/communication/delivery:** currency precision, negotiation limits/timeouts, payment and commission policy, chat vs phone, pickup/delivery proof, cancellations and disputes.

## 6. Immediate next task

The next task is **T01.1 — Verify frontend/backend startup and environment configuration**. Its acceptance criteria should record reproducible commands and distinguish an HTTP response from a successful health/API check. No product feature should be built until the Stage 1 foundation tasks pass their review gates.

## 7. Audit verification record

- PostgreSQL read-only catalog inspection: completed; four expected tables, constraints and indexes observed.
- Backend `python -m pytest -q` with the current development-mode process environment: **13 passed, 3 failed** (provider-readiness assumptions and a route test that reached an uninitialized test pool).
- Backend tests with process-only `DEV_MODE=false`: **16 passed**. The `.env` file was not modified.
- Frontend `npm.cmd run build`: **passed** (`tsc -b` and Vite production build completed).
- Python compilation: previously passed as part of the immediately preceding DEV_MODE change verification.

## 8. Scope and change record

This report records audit findings and proposes roadmap order; it does not approve unresolved product decisions. No backend/frontend logic, database schema, credentials or runtime configuration were changed as part of T00.5.

## 9. Roadmap progress update — T01.1

**Status: complete (2026-12-22).** Startup commands and environment configuration were checked against the current backend entry point, Vite proxy configuration, example environment files and local README.

- Frontend: `cd frontend; npm.cmd run dev`; production build via `npm.cmd run build` passed (`tsc -b` and Vite build).
- Backend: `cd backend; .\.venv\Scripts\python.exe run.py`; its app initializes the database pool on startup and closes it on exit.
- Vite binds to `127.0.0.1:5173`; `/api` proxies to `http://127.0.0.1:5000`, overridable with `frontend/.env.local` using `VITE_API_TARGET`.
- Local smoke checks returned frontend `/` HTTP 200 and `/api/auth/me` HTTP 401 without a session, as expected. The latter confirms a live auth route, not authenticated access.
- Backend tests with the ambient environment: 13 passed, 3 failed because local development-mode settings enabled OTP delivery and the standalone route test had no initialized database pool. With process-only `DEV_MODE=false` (no `.env` edit), all 16 passed.

**Next task:** T01.2 — verify PostgreSQL connection configuration and pool lifecycle without exposing secrets.

## 10. Roadmap progress update — T01.2

**Status: complete (2026-12-22).** Backend configuration loads from the explicit `backend/.env` path; required DB settings are validated, integer pool settings are range checked, and connection failures are wrapped without logging connection settings. The backend `.gitignore` excludes `.env`.

Runtime verification initialized the configured pool, successfully ran `SELECT 1`, returned the connection, and called pool shutdown twice. Output contained only status markers; no configuration values were printed. No source, database or environment files were changed.

**Next task:** T01.3 — document ordered manual SQL migration workflow and rollback notes.

## 11. Roadmap progress update — T01.3

**Status: complete (2026-12-22).** Added `backend/migrations/README.md` with the clean-install baseline, ordered migration naming, manual `psql` application, version-ledger policy, isolated-database verification, and forward-only recovery guidance. The existing `schema.sql` and database were not changed. The first numbered migration will establish and record the ledger; no numbered migration has been applied yet.

**Next task:** T01.4 — define and implement consistent JSON API error handling without exposing internal details.

## 12. Roadmap progress update — T01.4

**Status: complete (2026-12-22).** The Flask app now serializes HTTP exceptions and unexpected exceptions as JSON. Expected application errors keep their existing codes; uncaught failures return only `internal_server_error` and log a generic server-side message. Added focused tests for 404 and unexpected 500 responses, and documented the client contract in `backend/README.md`.

Verification: backend pytest passed (18 tests) with process-only `DEV_MODE=false`; Python compilation passed. No database changes were made.

**Next task:** T01.5 — establish dedicated test database configuration that cannot accidentally target development or production.

## 13. Roadmap progress update — T01.5

**Status: complete (2026-12-22).** Added a `test_db_connection` fixture that requires `TEST_DATABASE_URL`, accepts only database names ending in `_test`, rejects a target equal to configured `DB_NAME`, and rolls back/closes each connection. `tests/conftest.py` now loads the private `backend/.env` without overriding process variables, so `TEST_DATABASE_URL` can live there; `.env.example` documents the variable. Provider-readiness unit tests now clear development-mode and provider environment variables explicitly, so the suite no longer depends on local `.env` flags.

The dedicated local `delivery_partner_test` database was provisioned and initialized from `migrations/schema.sql` (the four identity tables `users`, `user_roles`, `user_sessions` and `otp_verifications` were verified). Added `tests/test_test_db_integration.py`, which uses the fixture to assert the connection targets a `_test` database containing the baseline identity tables. `backend/README.md` documents provisioning and test invocation; the private `backend/.env` holds `TEST_DATABASE_URL` for local runs (no secret is recorded in repository files).

Verification: backend `python -m pytest -q` in the ambient local environment passed (22 tests), including the database integration test against `delivery_partner_test`. The safety-helper tests cover non-test naming, configured-database collision, and a distinct test database name. The Stage 1 exit gate is met locally.

**Next task:** T02.5 — active-role selection/switching contract and matching UI.

## 14. Roadmap progress update — T02.1

**Status: complete (2026-12-22).** The account/role/partner-approval model was finalized with the user-approved account-wide active-role policy (Option A), recorded in `09-open-decisions.md` and `05-data-model-planning.md`.

- Added the first numbered migration, `backend/migrations/001_account_active_role.sql`. It creates the `schema_migrations` ledger and records `001_account_active_role`, adds `users.active_role` with a finite-value check and a composite foreign key to assigned `user_roles`, backfills from the most recent assigned session role (defaulting customer-role accounts to `customer`, leaving partner-only accounts empty), and drops `user_sessions.active_role`. `backend/migrations/schema.sql` was updated for clean installs; `backend/migrations/README.md` documents the ledger and recovery path.
- Updated `auth_service`: customer registration sets account `active_role='customer'`; login and `/me` read `users.active_role`; role switching updates the account-level role for all sessions (partner switching remains blocked with `partner_approval_required` until Stage 3). Sessions no longer carry an active role.
- Documented the planned partner-approval representation: a separate `partner_profiles.approval_status` (`pending`/`approved`/`rejected`) plus append-only `partner_approval_reviews` audit, distinct from account activation and future availability. Exact onboarding fields, rejection/resubmission policy, and Admin provisioning remain open for T03.x.
- Applied the migration to the isolated `delivery_partner_test` database first, then to the local development database. Dev backfill result: 1 customer account with `active_role='customer'`, 3 partner-only accounts with `active_role IS NULL`, 0 mismatches against `user_roles`, and the ledger version recorded in both databases.

Verification: backend `python -m pytest -q` passed (**25 passed**), including new `tests/test_account_role_model.py` checks for the schema, ledger, foreign key, and unknown-role check constraints. Manual service smoke against the test database confirmed login returns the stored active role, `switch-role` propagates to a second session, partner switching stays blocked, and logout revokes the session.

**Next task:** T02.5 — active-role selection/switching UI and contract (backend account-wide policy is now enforced).

## 15. Roadmap progress update — T02.5

**Status: complete (2026-12-22).** Added frontend login, session restore (`GET /api/auth/me` on load), account summary, active-role display/switching, and logout. No new frontend dependency was added; the existing React/Tailwind/Axios pattern is retained.

- `frontend/src/App.tsx`: Login/Create-account tabs, loading state while checking the session, login form validation and error mapping (`invalid_credentials`, `account_not_verified`, `account_unavailable`, network errors), and return to login with a message after logout or an expired session. The existing registration/OTP verification flow is preserved, with a "Continue to login" action after verification.
- `frontend/src/AccountPanel.tsx`: shows account details, the current account-wide active role, assigned roles, and a switch action calling `POST /api/auth/switch-role`. The returned active role is applied as server-authoritative state; messages explain that the role applies to every session and map `partner_approval_required`, `role_not_assigned`, invalid-role and session errors. Partner switching remains blocked until Stage 3 approval exists.

Verification: `npm.cmd run build` passed (`tsc -b` and Vite production build). Backend `python -m pytest -q` passed (25 passed). No database changes were made in this task.

**Next task:** T02.6 — reusable backend authorization primitives and tests.

## 16. Roadmap progress update — T02.6

**Status: complete (2026-12-22).** Added reusable backend authentication/authorization primitives in `backend/app/services/authorization.py`: `AccountContext`, `token_hash`, `load_partner_approval_status`, `load_account_for_session`, `authenticate`, `ensure_role_assigned`, `require_active_role`, `require_customer`, and `require_approved_partner`. Added Flask route guards in `backend/app/utils/route_guards.py` (`require_authenticated`, `require_customer`, `require_approved_partner`) that load fresh server-side account state, attach `g.account`, and return consistent JSON error codes. `AuthError` and session-token hashing moved to the shared authorization module while `auth_service.AuthError` remains importable.

Refactored `auth_service.current_user`, `auth_service.switch_role`, and `/api/auth/me` onto the shared loader. `switch_role` now permits switching to partner only when the server-side approval status is `approved`; partner approval storage remains planned for T03.2/T03.8, so `load_partner_approval_status` currently returns no status and partner operations/switch stay fail-closed. Documented the primitives and error codes in `backend/README.md`.

Tests: added `backend/tests/test_authorization.py` covering customer access independent of partner approval (`None`/`pending`/`rejected`/`approved`), approved-partner gating, unassigned/inactive/invalid roles, route guard responses (401/403/200), isolated test-database session loading (revoked, expired, suspended accounts), role-switch approval gating, and real `/api/auth/me` + `/api/auth/switch-role` route integration. Being DB integration tests, the new tests use `test_db_connection`. `python -m pytest -q` passed (**38 passed**).

Stage 2 status: account-wide active-role policy (T02.1), active-role switching UI (T02.5), and server-enforced authorization primitives (T02.6) are complete. Real SMS/email production delivery integration (T02.2–T02.4 provider path) remains blocked on selecting/configuring an SMS provider and production email credentials per `09-open-decisions.md`.

**Next task:** Stage 3 (T03.1/T03.3 decisions, then T03.2) requires user decisions on partner onboarding/profile fields, secure Admin provisioning/authentication, and rejection/resubmission/revocation policy before approval routes or migrations are implemented.

## 17. Roadmap progress update — Stage 3 Partner profile and KYC onboarding (partial)

**Status: Partner-facing onboarding implemented (2026-12-22); Admin tasks remain pending.**

- **T03.1:** Partner onboarding fields and rules were defined with user approval and recorded in `09-open-decisions.md`: profile identity fields (date of birth 18+, gender, address, city, state, pincode), private profile photo, configurable required KYC document types (default Aadhaar, PAN, address proof), private randomized file storage, content validation, and keyed HMAC-SHA256 storage for Aadhaar/PAN numbers.
- **T03.2:** Added forward-only `backend/migrations/002_partner_profile_kyc.sql` with `partner_profiles`, `partner_kyc_documents`, and append-only `partner_approval_reviews` (constraints, partial unique current-document indexes, append-only trigger, ledger entry). Applied to the isolated test database first, then the local development database; both show ledger versions `001_account_active_role` and `002_partner_profile_kyc`. Updated `backend/migrations/schema.sql` so clean installs create the ledger/entries and current tables.
- **Partner API and UI:** Implemented profile/photo/KYC HTTP routes, services, validation/storage helpers, and React onboarding routes (`/partner/profile`, `/partner/profile/edit`, `/partner/kyc`, `/partner/kyc/status`) using real API calls with validation, loading/error states, upload progress, private blob previews/downloads, locked states and 401 handling. Added `react-router-dom` as the only new frontend dependency. Added a Partner workspace link in `AccountPanel`.
- **T03.6 (internal only):** `partner_kyc_service.review_transition()` enforces `submitted→under_review` and `under_review→approved|rejected|resubmission_required`, rejects self-review, requires reasons for rejection/resubmission, requires document types for resubmission, and keeps append-only review history. No Admin HTTP route or UI exists.
- **T03.8:** `load_partner_approval_status()` now reads `partner_profiles.approval_status`; `require_approved_partner()` and Partner role switching gate on `approved`. Added `require_partner_onboarding()` (assigned Partner role on an active account) so pending partner-only accounts can complete onboarding while Partner operations stay blocked. Approval remains separate from manual active-role switching and future Online availability.
- **Verification:** `python -m pytest -q` from `backend/` passed with **76 passed** (including migration ledger, authorization, login-cookie path, upload validation, private storage confinement, KYC lifecycle, resubmission and private file access tests). `npm.cmd run build` from `frontend/` passed (`tsc -b` and Vite production build). No production database was touched.
- **Still open/pending:** T03.3 secure Admin provisioning/authentication; T03.4/T03.5 Admin application list/detail APIs; T03.7 Admin UI; HTTP Admin review endpoint and reviewer authorization; revocation/suspension policy; T03.9 availability/manual Online rule (Stage 4 availability is not implemented); SMS/email production provider integration; production file storage provider.

**Next task:** T03.3 — define and implement secure Admin provisioning/authentication before exposing Admin review APIs or UI.

## 18. Roadmap progress update — Stage 3 Admin provisioning, authentication and review console (2026-12-23)

**Status: Admin phase implemented; approved/rejected decisions are final for now and revocation/suspension remains open.**

- **T03.3:** Added forward-only `backend/migrations/003_admin_access.sql` with `admin_users` (one-to-one capability linked to `users`) and `admin_sessions` (keyed-hash tokens, expiry, revocation and Admin/expiry index), plus `schema.sql`/ledger updates. Applied to the isolated `delivery_partner_test` database first, then local `delivery_partner_db`; the ledger now records `001_account_active_role`, `002_partner_profile_kyc` and `003_admin_access`. Production was not touched.
- **Admin auth/provisioning:** Added interactive CLI-only `backend/create_admin.py` using hidden `getpass` password input and confirmation; no public or HTTP Admin registration exists. Admin sessions use a separate HttpOnly `dpp_admin_session` cookie scoped to `/api/admin` (12-hour TTL, SameSite=Lax, Secure outside development) and never share Customer/Partner authentication. Added Admin auth endpoints under `/api/admin/auth`; every `/api/admin` response is `private, no-store`. Missing, expired, revoked or inactive Admin states fail closed.
- **T03.4/T03.5/T03.6:** Added protected Admin application APIs: filtered/searchable/paginated list; detail with profile, current KYC metadata, append-only review history and allowed targets; private profile photo and document download endpoints without storage-key/raw-document-number leakage; and a review endpoint routing through `partner_kyc_service.review_transition()`. Review requires an active Admin capability, forbids self-review, rejects spoofed reviewer fields and keeps `approved`/`rejected` final. Approval unlocks the Partner's manual role switch but never auto-switches the role or sets Online.
- **T03.7:** Added responsive React Admin console: `/admin/login`, `/admin/applications` (URL-synced status/search/offset filters and pagination) and `/admin/applications/:partnerId` (profile/photo, authenticated blob preview/download for KYC documents, review history, start-review/approve/reject/resubmission actions with validation and final-decision confirmation). Added `src/routes/AdminRoute.tsx`, `src/layouts/AdminLayout.tsx`, `src/services/adminService.ts`, Admin types/helpers and components. Private file object URLs are revoked on cleanup and no private file data or credentials are stored in browser storage.
- **Verification:** `python -m pytest -q` from `backend/` passed with **86 passed**, including `test_admin_module.py` (provisioning, public-signup isolation, login/logout cookie isolation, inactive/expired sessions, no-store headers, hashed token storage, filters/search escaping/pagination, private file authorization/no leakage, review transitions/self-review/active-Admin checks and CLI hidden-password behavior) plus updated ledger and KYC reviewer tests. `npm.cmd run build` from `frontend/` passed (`tsc -b` and Vite production build); the existing non-fatal react-router `"use client"` directive warning remains.
- **Still open/pending:** approval revocation/suspension and reopening final decisions; full Partner operations dashboard pages and manual Online/availability (Stage 4); production email/SMS providers; production private file/object storage.
- **Next task:** review/accept Stage 3, resolve the revocation/suspension policy when needed, then proceed to Stage 4 availability/location planning (remaining Partner operations pages should follow their approved stages).
