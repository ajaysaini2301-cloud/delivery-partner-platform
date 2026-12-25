# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`AGENTS.md` (repo root) holds the general repo guidelines; the product source of truth is `docs/delivery_partner_platform_docs/delivery_partner_platform_docs/` (start with its `README.md`). Unsettled product rules live in `09-open-decisions.md` — do not invent them silently; record decisions there.

## Commands (Windows / PowerShell)

Backend (run from `backend/`, venv at `.venv`):
```powershell
.\.venv\Scripts\python.exe run.py                       # API on 127.0.0.1:5000
.\.venv\Scripts\python.exe -m pytest -q                 # full suite
.\.venv\Scripts\python.exe -m pytest tests/test_delivery_flow.py::test_first_acceptance_wins_and_others_see_closed -q   # single test
.\.venv\Scripts\python.exe create_admin.py              # interactive Admin provisioning (only way to create an Admin)
```
Frontend (run from `frontend/`): `npm.cmd run dev` (Vite on 5173, proxies `/api` to the backend), `npm.cmd run build` (`tsc -b` + bundle; the only frontend check — there is no test framework or linter). `dist/` is generated.

Production-like stack: `docker-compose.yml` (Postgres + waitress via `backend/wsgi.py` + Nginx serving the SPA and proxying `/api`; see root `README.md`). CI is `.github/workflows/ci.yml` (backend suite against Postgres + frontend build). Probes: `GET /api/health`, `GET /api/health/ready`.

Config lives in private `backend/.env` (see `.env.example`). Integration tests need `TEST_DATABASE_URL` pointing at a database whose name ends in `_test` and differs from `DB_NAME`; without it they are skipped, not failed, so an "all green" run can hide that. Tests use a rollback-only connection and never touch the dev DB.

## Hard constraints

- Raw SQL with psycopg2 via `app/utils/db_connection.py` only. No SQLAlchemy/Alembic/Flask-Migrate. Parameterized queries; named `%(x)s` params when a fragment (e.g. the haversine expression) repeats placeholders.
- Migrations are manual, forward-only SQL in `backend/migrations/NNN_name.sql`, each recording its version in `schema_migrations` in the same transaction. `schema.sql` must stay the clean-install equivalent of all migrations (tests assert the ledger list — update `test_partner_kyc_transitions.py` when adding one). Apply to the `_test` DB first.
- PostGIS is not installed locally; proximity uses haversine SQL over plain lat/lng columns.
- The dev PostgreSQL server (Windows service `postgresql-x64-18`) is shared with other projects' databases. If connections fail with "in recovery mode" it is a hung postmaster, not an app bug: restart via `pg_ctl stop -m immediate` then start the service, and ask the user before touching it.
- No fake OTP/payment/success paths. Payments/commission (Stage 10) are intentionally unimplemented.

## Architecture

Flask modular monolith: `routes/` (thin HTTP) → `services/` (all business rules, SQL) → pooled psycopg2. Errors are `{"error": "<code>"}` with an HTTP status; services raise `AuthError` / `DeliveryError` / `PartnerProfileError` etc., which routes (or `_respond` in `delivery_routes.py`) translate.

**Auth model (`services/authorization.py`, `utils/route_guards.py`):** server-side session cookie `dpp_session` (HMAC-hashed token in `user_sessions`); Admin uses a fully separate `dpp_admin_session` cookie/tables scoped to `/api/admin`. Authorization is re-derived from fresh DB state on every request — never trust client role/approval. Three distinct concepts must not be merged: Partner *approval* (KYC, `partner_profiles.approval_status`), Partner *availability* (`partner_availability`, `online/offline`; `busy` is derived from an active job), and delivery *request status*. One account-wide `users.active_role`; guards: `require_customer`, `require_partner_onboarding` (assigned role, pre-approval), `require_approved_partner` (active role + approved).

**Login throttling (`services/login_throttle.py`):** failed Customer/Partner and Admin logins are counted per HMAC-hashed identifier (`LOGIN_MAX_ATTEMPTS`/`LOGIN_ATTEMPT_WINDOW_MINUTES`) → 429 `too_many_login_attempts`. It uses its own short transactions on purpose: the failure row must commit even though the caller then raises. `create_app` also adds security headers, `X-Request-ID` and method/path/status request logging (never query strings or bodies).

**Partner-created services (migrations 009–010, `services/catalog_service.py`, `service_request_service.py`, `review_service.py`):** there is no Admin catalogue (`service_categories`/`service_skills` are retired and inactive). Each Partner account owns exactly one `partner_services` row (name, description, `service_mode` `on_site`|`pickup_drop`, price info, area, capacity) that an Admin must approve (`approval_status`, append-only `partner_service_reviews`); name/description/mode edits return it to `pending`. Customers create requests without a category (`delivery_requests`/`delivery_offers` are historical names for all requests/responses; `location_model` `route` = pickup-drop/instant, `work_site` = on-site/quote), see matches (`find_matching_partners`: approved service + full-text relevance + area + availability + capacity) and send via `assignment_mode` `single` (accept reserves), `selected` (≤5, accepting Partners become `interested`, Customer confirms) or `open` (pickup-drop broadcast, first accept wins). The one-active-job unique index is scoped to instant jobs; on-site capacity is checked under a `partner_profiles` row lock. Product docs: `customer_partner_connection_vision.md` and siblings.

**Delivery lifecycle (`services/delivery_service.py`):** `open → reserved → confirmed → picked_up → completed`, terminals `cancelled/expired/failed`; `reserved/confirmed → open` on withdraw/release/reservation lapse. Key invariants:
- First-acceptance-wins is the `FOR UPDATE` lock on the request row plus the partial unique index `delivery_requests_one_active_job_per_partner_idx` (one active job per partner).
- Expiry is lazy: `sweep(conn)` runs at the start of nearly every operation (no scheduler). New operations must call it inside their transaction.
- Price: parties alternate proposals (`last_proposed_by`); the party that did *not* propose confirms, which locks `agreed_price` and generates pickup/delivery codes (shown to the customer only; partner enters them). Failed code attempts must commit before raising (see `_partner_step`).
- `conn.transaction()` in the real pool commits/rolls back the whole connection, so never nest it; the test adapter uses savepoints but production does not.
- Non-participants get `404 request_not_found`, never 403, to avoid leaking existence.

**Private files:** profile photos/KYC documents go through `utils/upload_validation.py` + `upload_storage.py` under `PRIVATE_UPLOAD_ROOT` with randomized keys; document numbers stored only as keyed hashes; served only via authenticated endpoints.

**Tests:** `tests/partner_test_helpers.py` monkeypatches `get_db_connection` in every service module with a savepoint adapter — a **new service module that opens DB connections must be added to `patch_database`** (currently includes `login_throttle`, `delivery_service`, `availability_service`, `message_service`, `catalog_service`, `service_request_service`, `review_service`). Migrations are at `010_partner_created_services`; the ledger list is asserted in `test_partner_kyc_transitions.py`. Helpers create accounts/sessions directly in SQL.

**Frontend (`frontend/src`):** React 19 + TS + Vite + Tailwind 4, React Router, axios (`api.ts`; `uploadApi` for multipart). Three separate areas guarded client-side only (backend is authoritative): `/partner/*` (`PartnerRoute`/`PartnerLayout`), `/customer/*` (`CustomerRoute`/`CustomerLayout`), `/admin/*`. `App.tsx` also hosts the register/login/OTP flow at `/`. Pages are `React.lazy` code-split under one `Suspense` in `App.tsx`, wrapped by `ErrorBoundary` in `main.tsx`, with a catch-all `NotFoundPage`. Data fetching is plain `services/*` + the `usePolling` hook (no TanStack Query/sockets); `DeliveryDetailPage` is shared by both roles and renders from the server's `allowed_actions` list rather than recomputing rules.
