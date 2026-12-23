# 07 — Development Roadmap and Task Strategy

Development proceeds stage by stage. Each numbered task is a separate unit of work. Do not ask Codex to implement the entire roadmap in one run.

## Stage 0 — Product and repository baseline
**Goal:** establish the source of truth and understand the existing codebase.

- T00.1 — Review and approve product documentation.
- T00.2 — Inspect repository structure and current runtime.
- T00.3 — Audit current database schema and migrations.
- T00.4 — Audit current authentication, roles and registration.
- T00.5 — Produce architecture gap report and agreed implementation plan.

**Exit gate:** product scope and actual project baseline are documented; no coding assumptions remain hidden.

## Stage 1 — Project foundation
**Goal:** reliable local development and shared application foundations.

- T01.1 — Verify frontend/backend startup and environment configuration.
- T01.2 — Verify PostgreSQL connection and safe configuration loading.
- T01.3 — Establish/verify manual migration workflow.
- T01.4 — Establish consistent API response and error handling.
- T01.5 — Establish test configuration and isolated test database.

**Exit gate:** clean, repeatable startup and test workflow.

## Stage 2 — Identity, authentication and roles
**Goal:** secure accounts and role access.

- T02.1 — Audit and finalize account/role data model.
- T02.2 — Registration validation and account creation.
- T02.3 — Password hashing and login/logout/session handling.
- T02.4 — Email/mobile verification integration and failure handling.
- T02.5 — Active role selection/switching (one active role at a time).
- T02.6 — Backend authorization primitives and tests.

**Exit gate:** Customer and Partner identities work; role access is server-enforced.

## Stage 3 — Partner onboarding and Admin approval
**Progress (2026-12-23):** Partner profile/KYC onboarding, migration `002_partner_profile_kyc.sql`, approval-status authorization integration, Partner onboarding API/UI, secure Admin provisioning/authentication with migration `003_admin_access.sql`, protected Admin application list/detail/review APIs, and the React Admin console are implemented. Approved/rejected decisions are final for now; revocation/suspension and reopening remain deferred. Manual Online/availability behavior is part of Stage 4 and is not implemented yet; see `10-architecture-gap-report.md` section 18.

**Goal:** approved Partners only can use Partner services.

- T03.1 — Define Partner profile and required onboarding information.
- T03.2 — Create pending approval state and migration.
- T03.3 — Define secure Admin provisioning/authentication.
- T03.4 — Build Admin Partner application list API.
- T03.5 — Build Partner application detail API.
- T03.6 — Implement approve/reject transaction and audit history.
- T03.7 — Build Admin application list/review UI.
- T03.8 — Integrate approval status into Partner access control.
- T03.9 — Test pending/approved/rejected access and manual Online rule.

**Exit gate:** no pending/rejected Partner can perform Partner operations; approved Partner starts Offline.

## Stage 4 — Partner availability and location
**Progress (2026-12-23):** T04.1-T04.5 implemented (migration `004_partner_availability`, haversine discovery). T04.6 real-time presence is replaced by polling.

**Goal:** make eligible Partners discoverable safely.

- T04.1 — Finalize availability state definitions and transitions.
- T04.2 — Implement manual Online/Offline.
- T04.3 — Define location permission and update policy.
- T04.4 — Implement location storage and PostGIS proximity query.
- T04.5 — Implement nearby Partner discovery and privacy controls.
- T04.6 — Add real-time presence updates if needed.

**Exit gate:** Customer sees only eligible, appropriately available Partners with controlled location exposure.

## Stage 5 — Delivery request creation
**Progress (2026-12-23):** Implemented (migration `005_delivery_requests`, Customer create/list/detail UI). Draft/edit is intentionally omitted: details are immutable after creation.

**Goal:** Customer can create a valid request.

- T05.1 — Finalize request fields and validation.
- T05.2 — Design request state machine and transition permissions.
- T05.3 — Create request database migration.
- T05.4 — Implement create/view request APIs.
- T05.5 — Build Customer create-request UI.
- T05.6 — Implement timing selection and validation.
- T05.7 — Implement request history/details UI.

**Exit gate:** request data and lifecycle are consistent end-to-end.

## Stage 6 — Matching and offer delivery
**Progress (2026-12-23):** Implemented with atomic first-acceptance-wins and lazy expiry; real-time offer updates use polling.

**Goal:** route requests to chosen or eligible Partners safely.

- T06.1 — Finalize selected Partner, multi-Partner and open-request behaviour.
- T06.2 — Define broadcast strategy, recipient limit and offer expiry.
- T06.3 — Implement offer/target records.
- T06.4 — Implement Partner offer list and notifications.
- T06.5 — Implement atomic first-acceptance-wins transaction.
- T06.6 — Handle competing acceptance and closed offers.
- T06.7 — Add real-time offer updates where justified.

**Exit gate:** only one Partner can win; all competing attempts are safe and explainable.

## Stage 7 — Pricing and negotiation
**Progress (2026-12-23):** Implemented (fixed/negotiable, history, mutual confirmation, price lock).

**Goal:** agree and lock delivery charges.

- T07.1 — Finalize price fields and currency/precision rules.
- T07.2 — Implement fixed-price accept/reject.
- T07.3 — Finalize negotiation limits and timeout rules.
- T07.4 — Implement negotiable offer/counteroffer history.
- T07.5 — Implement mutual price confirmation.
- T07.6 — Lock confirmed product details and delivery charge.
- T07.7 — Enforce mutually approved changes and new-request rule.

**Exit gate:** backend is authoritative for final agreed price and locked details.

## Stage 8 — Communication and notifications
**Progress (2026-12-23):** In-app chat and in-app notifications implemented; external notification providers deferred.

**Goal:** support Customer–Partner coordination.

- T08.1 — Decide in-app chat, phone or both.
- T08.2 — Define message privacy, retention and abuse controls.
- T08.3 — Implement chosen communication mechanism.
- T08.4 — Implement notification events and delivery provider.
- T08.5 — Test reconnect, retries and notification failures.

**Exit gate:** parties can coordinate using the approved communication design.

## Stage 9 — Delivery execution and completion
**Progress (2026-12-23):** Code-verified pickup/delivery, failed-delivery report, cancel/withdraw implemented. Disputes/refunds (T09.6 policy part) deferred.

**Goal:** take a confirmed request through delivery completion.

- T09.1 — Finalize pickup/delivery verification requirements.
- T09.2 — Implement delivery state transitions.
- T09.3 — Implement Partner active-delivery UI.
- T09.4 — Implement Customer tracking/status UI.
- T09.5 — Implement completion evidence and completion rules.
- T09.6 — Implement cancellation, failed delivery and dispute flows after policy approval.

**Exit gate:** delivery can be completed and exceptions are handled according to approved rules.

## Stage 10 — Payments, commission and settlement
**Status:** Not started on purpose: needs policy decisions and a provider. No simulated payments exist.

**Goal:** implement financial flows only after policy decisions.

- T10.1 — Finalize product payment proof/handling (Customer pays product price directly).
- T10.2 — Finalize delivery charge payment method.
- T10.3 — Finalize commission payer, rate/basis and settlement timing.
- T10.4 — Select payment provider if platform payment is required.
- T10.5 — Implement payment records, reconciliation and failure handling.
- T10.6 — Implement refund/compensation policy if applicable.

**Exit gate:** no simulated payment success; financial records reconcile with actual provider outcomes.

## Stage 11 — Quality, security and launch
**Progress (2026-12-23):** Backend integration tests cover the delivery flow, race/first-wins, authorization and expiry. Browser E2E, load tests, monitoring and deployment configuration are not done.

- T11.1 — End-to-end Customer journey tests.
- T11.2 — End-to-end Partner journey tests.
- T11.3 — Authorization and abuse/security tests.
- T11.4 — Concurrency and matching tests.
- T11.5 — Performance and location-query checks.
- T11.6 — Logging, monitoring, backup and recovery.
- T11.7 — Deployment configuration and release checklist.

**Exit gate:** release criteria and operational readiness are met.

## Task execution policy
- Work on one task only.
- A task may have a small number of subtasks, but must have one clear outcome.
- First inspect relevant files and current behaviour.
- Before code: provide task understanding, acceptance criteria, flow, impacted files and risks.
- Implement only after the plan is accepted.
- Run focused tests, then relevant regression tests.
- Report actual results and update documentation.
- Mark a task complete only after review.
