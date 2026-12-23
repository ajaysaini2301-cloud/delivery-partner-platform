# 05 — Data Model Planning

This is a planning document, not an instruction to create every table immediately. Inspect the current schema before adding or modifying anything.

## Candidate domain entities
| Entity | Purpose |
|---|---|
| users/accounts | Shared identity and credentials |
| user_roles or account role capabilities | Customer/Partner role membership and active role |
| partner_profiles | Partner-specific profile, onboarding data, KYC/approval status and private photo metadata |
| partner_kyc_documents | Versioned metadata for privately stored KYC document uploads |
| partner_approval_reviews | Append-only internal Admin review history and decisions |
| admin_users / admin_sessions | Trusted internal Admin capability linked to a user and separately hashed Admin session tokens |
| partner_availability | Online/offline and availability state |
| delivery_requests | Customer delivery request and lifecycle |
| delivery_offers / request_targets | Which Partners receive an offer |
| delivery_assignments | Winning Partner assignment/reservation |
| price_negotiations | Offers, counteroffers and accepted price |
| delivery_events | Lifecycle/audit timeline |
| notifications | In-app or provider-backed notifications, if selected |

## Finalized identity/role model (T02.1, 2026-12-22)
- **Account-wide active role:** `users.active_role` stores the single active role for an account (nullable, `customer` or `partner`). A composite foreign key `(id, active_role) -> user_roles(user_id, role)` ensures any non-null active role is an assigned role. `user_sessions` no longer stores an active role.
- **Role membership:** `user_roles` remains the capability list. Verified customer registration assigns the customer role and starts with `active_role='customer'`. Partner-only accounts start without an active role; an active account with the assigned partner role can use the onboarding workspace before approval, while switching `active_role` to `partner` still requires KYC approval.
- **Partner approval and KYC:** `partner_profiles` holds one onboarding row per partner-role account with profile fields, private photo metadata, `kyc_status`, `approval_status` and submission timestamp. `partner_kyc_documents` stores versioned current/historical document metadata with current-document uniqueness and keyed document-number hashes. `partner_approval_reviews` stores append-only internal review history with reviewer, transition, reason and required document types; a database trigger blocks updates and deletes. Admin identities are linked through `admin_users` to fresh internal `users` rows with no public `user_roles`; Admin sessions live in `admin_sessions` with keyed hashes, expiry and revocation. Admin access is CLI-provisioned and separate from Customer/Partner sessions. Revocation/suspension policy remains open in `09-open-decisions.md`.
- **Availability:** remains a separate live operating state to be modelled in Stage 4, never collapsed into approval or account status.
- **Migration:** `migrations/001_account_active_role.sql` creates the `schema_migrations` ledger and applies the active-role change; `migrations/002_partner_profile_kyc.sql` adds the Partner profile/KYC/review schema; `migrations/003_admin_access.sql` adds `admin_users` and `admin_sessions` with ledger entry `003_admin_access`. `migrations/schema.sql` reflects the clean-install schema and records all three versions.

## Implemented Partner profile and KYC schema (migration 002, 2026-12-22)
- `partner_profiles`: primary key `user_id → users(id)`, required profile fields with database checks for gender, adult/valid date range is enforced by the service and 1900 lower bound in SQL, pincode format, photo metadata consistency, and `approval_status` alignment with `kyc_status` (`approved`/`rejected`/otherwise `pending`). Storage keys are private relative keys with randomized names.
- `partner_kyc_documents`: identity `id`, `partner_profile_id`, document type `aadhaar|pan|address_proof`, optional `document_number_hash` (required for Aadhaar/PAN, null for address proof), private storage key, SHA-256 file hash, MIME type, byte size, version, `is_current`/`superseded_at` consistency, unique `(partner_profile_id, document_type, version)`, partial unique current type index, and partial unique current document-number hash index.
- `partner_approval_reviews`: identity `id`, profile, reviewer user (`reviewer_user_id <> partner_profile_id`), allowed transition shape (`submitted→under_review`, `under_review→approved|rejected|resubmission_required`), reason length rules, supported required-document types, and append-only trigger `partner_approval_reviews_append_only`.
- Private files live outside PostgreSQL under `PRIVATE_UPLOAD_ROOT`; database rows store only relative randomized keys, never raw document numbers or public URLs. Admin HTTP APIs and the React Admin console are implemented against protected Admin routes; review transitions are recorded in `partner_approval_reviews` through the active-Admin-checked review flow.

## Implemented Admin access schema (migration 003, 2026-12-23)
- `admin_users`: primary key `user_id → users(id) ON DELETE CASCADE` with `is_active` and timestamps. An Admin is an existing active user identity with this capability row; provisioning creates a fresh verified internal user with no public `user_roles`, and public signup never writes `admin_users`.
- `admin_sessions`: identity `id`, `admin_user_id → admin_users(user_id) ON DELETE CASCADE`, unique 64-hex `session_token_hash`, `expires_at`, nullable `revoked_at`, `created_at`, and an index on `(admin_user_id, expires_at DESC)`. Sessions last 12 hours; tokens are stored only as keyed HMAC-SHA256 hashes separate from regular session hashes.

## Important modelling distinctions
- Account activation is not the same as Partner approval.
- Partner approval is not the same as Partner availability.
- An offer being accepted is not the same as delivery confirmation.
- Product price, delivery price and commission must be separate values.
- Request state and negotiation state may need separate modelling.
- Keep timestamps and actor IDs for critical transitions.

## Critical integrity requirements
- Unique account identifiers according to the chosen registration policy.
- Foreign keys for account, Partner and Admin references.
- Check constraints for finite status values where appropriate.
- Indexes for common status, ownership and matching queries.
- Geospatial indexes for supported PostGIS queries.
- Atomic winning acceptance: only one Partner can win a request.
- Transactional mutual confirmation and price locking.
- Store negotiation history rather than overwriting the only record of previous offers.
- Audit important administrative and delivery actions.

## Before a migration
1. Inspect actual schema and migration history.
2. Identify existing reusable tables/columns.
3. Propose exact SQL changes.
4. Explain rollback implications.
5. Run migration against an isolated test database first.

## Implemented delivery schema (migrations 004-005, 2026-12-23)
- `partner_availability` (stored `offline|online`, last location with freshness timestamp). `busy` is derived.
- `delivery_requests` (lifecycle status, pricing fields kept separate: `initial_price`, `current_price`, `agreed_price`; handover codes; partial unique index `delivery_requests_one_active_job_per_partner_idx` guarantees one active job per partner).
- `delivery_offers` (unique per request/partner), `price_negotiations` (append-only history), `delivery_messages`, `delivery_events` (audit timeline), `notifications`.
- Product price and platform commission are intentionally not modelled yet (Stage 10).
