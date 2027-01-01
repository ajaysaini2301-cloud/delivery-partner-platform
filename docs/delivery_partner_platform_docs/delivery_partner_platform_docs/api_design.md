# API Design — Partner-Created Services and Dynamic Matching

Existing contracts: `06-api-and-ui-planning.md`, `backend/README.md`. Failures are `{"error": "<code>"}`; non-participants get `404 request_not_found`.

## Partner: own service (`require_partner_onboarding`)
- `GET /api/partner/service` → `{service|null, history[], reviews{rating_avg, rating_count, recent[]}, completed_jobs, kyc_status}`.
- `PUT /api/partner/service` — create or update the single service. Body: `service_name`, `description`, `service_mode`, `experience_years?`, `price_amount?` + `price_unit?`, `service_radius_km`, `base_address/base_latitude/base_longitude` (required for on_site), `working_hours?`, `max_concurrent_jobs?`, `accepting_work?`, `capabilities?` (pickup_drop: `vehicle_type`, `max_load_kg`). Allowed after KYC is submitted (`submitted`, `under_review`, `resubmission_required`, `approved`); blocked while KYC is `not_submitted`, `draft`, or `rejected`. New → `pending`; name/description/mode change → `pending`. The Partner can add or update the service while KYC is under review; the Admin reviews KYC and service together. Errors: `partner_profile_required`, `kyc_submission_required`, `kyc_rejected` 409; `invalid_service_mode`, `invalid_service_name`, `invalid_description`, `invalid_experience`, `invalid_price`, `invalid_radius`, `invalid_address`, `invalid_location`, `invalid_working_hours`, `invalid_capacity`, `invalid_capabilities`, `invalid_service_data` 400.

## Admin: service approval (`require_admin`)
- `GET /api/admin/services?status=&q=&limit&offset` — oldest submitted first.
- `GET /api/admin/services/<id>` — details, Partner name/contact/KYC status, history, `allowed_actions`. `approve` is omitted from `allowed_actions` until the Partner's KYC is approved.
- `POST /api/admin/services/<id>/review` `{action: approve|reject|suspend, reason}` — reason required for reject/suspend; transitions pending→approved|rejected, approved→suspended, suspended→approved; self-review forbidden; Partner notified. Approving a service requires the Partner's KYC to be `approved` (`kyc_approval_required` 409). Errors: `invalid_review_action`, `invalid_reason` 400; `self_review_forbidden` 403; `service_not_found` 404; `invalid_review_transition`, `kyc_approval_required` 409.
- **Combined approval:** approving the Partner's KYC application (`/api/admin/applications/<id>/review`) approves their pending service in the same transaction, records a `partner_service_reviews` row, notifies the Partner, and returns `service_review` (`{id, from_status, to_status, reason}` or `null`). Admin application list items include `service_approval_status`; application detail includes `service` (with `history` and `allowed_actions`). A service added after KYC approval is reviewed separately. After approval, non-reviewed service edits stay approved; name/description/mode edits return to `pending` for separate approval.

## Customer requests (`require_customer`)
- `GET /api/customer/services?service_mode=` → `{service_mode, items: [{service_key, service_name, service_mode, service_mode_label}]}`. Lists every approved service ever added by an approved Partner (includes paused/offline Partners; excludes pending/rejected). Used for the On-site required dropdown.
- `POST /api/customer/requests` — `service_mode: "on_site"` (required `service_key`; title, details, work_address, work_locality, work_latitude/longitude, timing_mode flexible|scheduled, scheduled_at?, budget?, radius_km?) or pickup-drop (optional `service_key`; existing fields). Creating a service-linked request contact no Partners immediately; the Customer chooses one from the request detail page after posting. Errors also: `service_not_available` 409.
- `GET /api/customer/requests/<id>/partners?max_distance_km=&sort=` → `{request_id, service_mode, service_label, service_key, service_name, radius_km, sort, active_offer, partners[]}`. Lists all approved Partners for the request's service. Each partner item: `selectable: boolean` (Online + Available + not busy), `ineligible_reason`, `offer_status`, `display_name`, `distance_km`, and a privacy-safe `PartnerCard`. `active_offer`: details of the current pending/interested selection. Sorts: `nearby` (default), `fee_asc`, `fee_desc`, `best_profile`, `best_reviews`.
- `POST /api/customer/requests/<id>/select-partner` `{partner_id}` → `{offer_id, request}`. Send a service-linked request to exactly one chosen Partner. Blocked if an offer is already active or the Partner is ineligible. Errors: `invalid_partner_selection` 400; `offer_already_active`, `partner_not_available`, `partner_busy`, `partner_at_capacity`, `request_not_open`, `service_not_selected` 409.
- `GET /api/customer/requests/<id>/matches?radius_km=` → `{radius_km, service_mode, send_limits, partners[]}`. For non-service requests.
- `POST /api/customer/requests/<id>/send` — compatibility for non-service requests. Blocked for service requests (`service_auto_send_only` 409).
- `POST /requests/<id>/offers` and `/broadcast` — compatibility wrappers of `/send`.
- `POST /requests/<id>/select` `{offer_id}` — confirm one Partner who accepted (broadcast/multiple-send).
- `POST /requests/<id>/offers/<offer_id>/remove` — withdraw a `pending` invitation.
- Detail `GET /api/deliveries/<id>` adds `service_mode`, `service_label`, `assignment_mode`, `send_limits`, `partner_service` (connected Partner's card) and offer `partner` cards.

## Partner responses (`require_approved_partner`)
- `GET /api/partner/offers` items add `service_mode`, `service_label`, `assignment_mode`, `accept_behaviour` (`reserve` | `interest`).
- `GET /api/partner/offers/<id>` adds `can_accept`, `can_decline`, `can_withdraw_interest`, `can_message`, `is_connected`.
- `POST /api/partner/offers/<id>/accept` `{amount?, message?}` — `single`/`open`: reserves and returns the request detail; `selected`: returns the offer as `interested`. `amount` only for on-site (`amount_not_supported` otherwise). Errors also: `service_not_active`, `partner_not_online`, `partner_busy`, `partner_at_capacity`, `request_no_longer_available`.
- `POST /offers/<id>/decline`, `POST /offers/<id>/withdraw-interest` (accepted but not yet confirmed).
- `POST /offers/<id>/interest` was removed (merged into accept).
- `GET /api/partner/conversations` → `{items[]}`: this Partner's own threaded chats (active and completed), newest first, with `request_id, customer_id, customer_name, title, status, engagement_mode, last_message, last_message_at, last_message_mine, can_send, has_job_access`. Completed threads remain readable via the existing `/api/deliveries/<id>/messages` with `can_send: false`.

## Unchanged from the previous iteration
Agreements (`/api/deliveries/<id>/agreement`, `/agreement/accept`), on-site execution (`start`, `progress`, `submit-completion`, `confirm-completion`, `report-issue`), threaded messages, reviews, problem reports and `/api/admin/reports` (items now carry `service_label`).

Removed: `GET /api/services/categories`, `/api/partner/services/<category>`, `/api/customer/services/<category>/partners`.
