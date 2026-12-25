# Database and Product Gap Analysis

## Gap analysis (against the Partner-created-service model)
| Requirement | Before (009) | After (010) |
|---|---|---|
| Services created by Partners | Partner picked an Admin-seeded category | Partner's own name, description, mode, price, area |
| One service per account | Several category profiles possible | `UNIQUE (partner_id)` |
| Admin service approval | None | `approval_status` + append-only `partner_service_reviews` |
| Customer describes work | Category cards first | Free-text request; no category |
| Dynamic relevance matching | Category + skill ids | Full-text search on approved services |
| Send to one / up to five / broadcast | Selected = first accept wins; open broadcast | `assignment_mode` single / selected / open |
| Customer confirms one of several | Only for quote categories | Any request sent to several Partners |
| Partner profile/portfolio page | — | Not built (D5); existing profile unchanged |

## Migration 010 — `010_partner_created_services`
- **Data:** deletes every pre-010 `partner_services` row (all were catalogue-based; in development the three Delivery rows backfilled by 009, confirmed by the user) and their `partner_service_skills` rows (cascade, none existed). Accounts, profiles, KYC, requests, offers and history untouched.
- **`partner_services`:** `category_id` nullable; new `service_name`, `service_mode` (`on_site`/`pickup_drop`), `price_amount` + `price_unit` (pair), `approval_status`, `submitted_at`, `reviewed_at`, `reviewed_by_admin_id`, `review_reason`, stored generated `search_vector`; `description` NOT NULL (≥ 20 chars); `UNIQUE (partner_id)`; on-site requires a base location; indexes for matchable services, GIN search and status.
- **`partner_service_reviews`:** service, reviewing Admin, from/to status, reason (required for reject/suspend); updates blocked by trigger.
- **`delivery_requests`:** `category_id` and `assignment_mode` nullable; `assignment_mode ∈ {single, selected, open}`.
- **`delivery_offers`:** `partner_service_id` (the matched service).
- **Catalogue:** `service_categories`/`service_skills` set inactive and unused (rows kept for historical requests; no longer seeded by `schema.sql`). `partner_service_skills` and `delivery_request_skills` are unused and kept (non-destructive).

## Reused unchanged
Users/roles/sessions/OTP, Admin, KYC, `partner_availability`, request lifecycle columns, `price_negotiations`, `service_agreements`, `delivery_messages` threads, `delivery_events`, `notifications`, `service_reviews`, `problem_reports`.

## Verification
Applied to the `_test` DB first, then development. `schema.sql` compared with the migrated test DB: columns, constraints and indexes identical. Ledger test lists `010_partner_created_services`.
