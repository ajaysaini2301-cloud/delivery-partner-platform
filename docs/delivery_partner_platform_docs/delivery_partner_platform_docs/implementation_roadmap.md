# Implementation Roadmap — Customer–Partner Connection

Branch: `feature/multi-service-connection` (uncommitted until the user asks). "Done" means the listed checks were actually run.

## Iteration 1 — multi-service connection (MS-1 … MS-12)
Done earlier on 2026-12-25: migration 009, quote/agreement/execution flows, threaded chat, reviews, problem reports, Admin reports. Its seeded category catalogue was replaced by iteration 2.

## Iteration 2 — Partner-created services and dynamic matching (PS-1 … PS-9)
Decision: `09-open-decisions.md` → "Partner-created services and dynamic matching" (D1 = both send options with Customer confirmation for multi-Partner requests, D2 broadcast for pickup-drop, D3 delete backfilled rows, D4 re-approval rules, D5 no new profile/portfolio).

| Task | Status | Evidence |
|---|---|---|
| PS-1 Migration 010 + `schema.sql` + ledger | Done | Applied to `_test` then dev DB; schema comparison identical; dev DB: 3 catalogue rows deleted, users/profiles/requests/offers unchanged |
| PS-2 Partner service API (one per account, D4) | Done | `test_partner_owns_one_service_with_review_rules` |
| PS-3 Admin service review | Done | same test (reject/approve/suspend/history/notifications/authorization) |
| PS-4 Matching (approved + relevance + area + availability + capacity) | Done | `test_matching_uses_approved_relevant_services_in_area`, `test_on_site_capacity_is_rechecked_when_accepting`, delivery tests |
| PS-5 Category-free requests + matches endpoint | Done | matching and flow tests |
| PS-6 Send one / up to five / broadcast; accept; confirm | Done | `test_single_partner_flow_…`, `test_multiple_partners_accept_…`, `test_pickup_drop_multiple_send_…`, existing broadcast tests |
| PS-7 Frontend | Done (build-verified) | `npm.cmd run build` passes; not clicked through in a browser |
| PS-8 Tests | Done | `pytest -q`: 118 passed, no skips |
| PS-9 Docs | Done | this document set, `09`, README, `CLAUDE.md` |

Intentional behaviour changes: requests are created without sending; creating with `assignment_mode: "selected"` now means "several Partners, Customer confirms one" (use `single` for direct reservation); Partners need an Admin-approved service to be matched (including pickup-drop); `/offers/<id>/interest` merged into `/accept`.

## Next (not started)
Request photo attachments; Partner portfolio/profile page (deferred by D5); synonym support for matching (e.g. curated keyword lists); on-hold and multi-partner projects; payments (Stage 10).
