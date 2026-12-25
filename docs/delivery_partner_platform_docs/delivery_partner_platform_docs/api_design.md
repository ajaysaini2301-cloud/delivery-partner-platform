# API Design — Partner-Created Services and Dynamic Matching

Existing contracts: `06-api-and-ui-planning.md`, `backend/README.md`. Failures are `{"error": "<code>"}`; non-participants get `404 request_not_found`.

## Partner: own service (`require_partner_onboarding`)
- `GET /api/partner/service` → `{service|null, history[], reviews{rating_avg, rating_count, recent[]}, completed_jobs}`.
- `PUT /api/partner/service` — create or update the single service. Body: `service_name`, `description`, `service_mode`, `experience_years?`, `price_amount?` + `price_unit?`, `service_radius_km`, `base_address/base_latitude/base_longitude` (required for on_site), `working_hours?`, `max_concurrent_jobs?`, `accepting_work?`, `capabilities?` (pickup_drop: `vehicle_type`, `max_load_kg`). New → `pending`; name/description/mode change → `pending`. Errors: `partner_profile_required` 409; `invalid_service_mode`, `invalid_service_name`, `invalid_description`, `invalid_experience`, `invalid_price`, `invalid_radius`, `invalid_address`, `invalid_location`, `invalid_working_hours`, `invalid_capacity`, `invalid_capabilities`, `invalid_service_data` 400.

## Admin: service approval (`require_admin`)
- `GET /api/admin/services?status=&q=&limit&offset` — oldest submitted first.
- `GET /api/admin/services/<id>` — details, Partner name/contact/KYC status, history, `allowed_actions`.
- `POST /api/admin/services/<id>/review` `{action: approve|reject|suspend, reason}` — reason required for reject/suspend; transitions pending→approved|rejected, approved→suspended, suspended→approved; self-review forbidden; Partner notified. Errors: `invalid_review_action`, `invalid_reason` 400; `self_review_forbidden` 403; `service_not_found` 404; `invalid_review_transition` 409.

## Customer requests (`require_customer`)
- `POST /api/customer/requests` — `service_mode: "on_site"` (title, details, work_address, work_locality, work_latitude/longitude, timing_mode flexible|scheduled, scheduled_at?, budget?, radius_km?) or pickup-drop (existing fields; `service_mode` omitted or `pickup_drop`). No category. Optional immediate send with `assignment_mode` (`single` | `selected` + `partner_ids`, or `open` for pickup-drop).
- `GET /api/customer/requests/<id>/matches?radius_km=` → `{radius_km, service_mode, send_limits, partners[]}`; each partner: `partner_id, display_name, distance_km, matched_words, service_name, service_description, service_mode, experience_years, price_amount, price_unit, working_hours, capabilities, rating_avg, rating_count, completed_jobs, kyc_verified, offer_status`. Errors: `request_not_open` 409.
- `POST /api/customer/requests/<id>/send` `{mode: single|multiple|broadcast, partner_ids?, radius_km?}` → `{offers_sent, request}`. Errors: `invalid_send_mode`, `invalid_partner_selection` 400; `send_mode_locked`, `live_offer_exists`, `too_many_partners`, `broadcast_not_available`, `partner_not_available`, `request_not_open` 409.
- `POST /requests/<id>/offers` and `/broadcast` remain as compatibility wrappers of `/send`.
- `POST /requests/<id>/select` `{offer_id}` — confirm one Partner who accepted (both request types). Errors: `offer_not_available`, `partner_not_available`, `partner_not_online`, `partner_busy`, `partner_at_capacity` 409.
- Detail `GET /api/deliveries/<id>` adds `service_mode`, `service_label`, `assignment_mode`, `send_limits`, `partner_service` (connected Partner's card) and offer `partner` cards.

## Partner responses (`require_approved_partner`)
- `GET /api/partner/offers` items add `service_mode`, `service_label`, `assignment_mode`, `accept_behaviour` (`reserve` | `interest`).
- `GET /api/partner/offers/<id>` adds `can_accept`, `can_decline`, `can_withdraw_interest`, `can_message`, `is_connected`.
- `POST /api/partner/offers/<id>/accept` `{amount?, message?}` — `single`/`open`: reserves and returns the request detail; `selected`: returns the offer as `interested`. `amount` only for on-site (`amount_not_supported` otherwise). Errors also: `service_not_active`, `partner_not_online`, `partner_busy`, `partner_at_capacity`, `request_no_longer_available`.
- `POST /offers/<id>/decline`, `POST /offers/<id>/withdraw-interest` (accepted but not yet confirmed).
- `POST /offers/<id>/interest` was removed (merged into accept).

## Unchanged from the previous iteration
Agreements (`/api/deliveries/<id>/agreement`, `/agreement/accept`), on-site execution (`start`, `progress`, `submit-completion`, `confirm-completion`, `report-issue`), threaded messages, reviews, problem reports and `/api/admin/reports` (items now carry `service_label`).

Removed: `GET /api/services/categories`, `/api/partner/services/<category>`, `/api/customer/services/<category>/partners`.
