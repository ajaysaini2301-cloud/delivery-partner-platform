"""On-site work requests, Partner responses to chosen-Partner requests, Customer selection,
versioned agreements and on-site work execution.

Shared lifecycle pieces (sweep, reopen, serialization, sending, cancellation) live in
`delivery_service`; rules are documented in
`docs/.../connection_and_agreement_lifecycle.md` and the 2026-12-25 decision
"Partner-created services and dynamic matching".
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from app.services import catalog_service, delivery_service
from app.services.authorization import AccountContext
from app.services.delivery_common import (
    DeliveryError,
    clean_text,
    money,
    negotiation_max_rounds,
    notify,
    parse_coordinate,
    parse_price,
    quote_agreement_hours,
    quote_request_days,
    record_event,
    reservation_minutes,
)
from app.utils.db_connection import get_db_connection

MATERIALS = ("customer", "partner", "shared")


# --------------------------------------------------------------------------- creation
def _parse_quote_timing(data: dict) -> tuple[str, datetime | None, datetime]:
    now = datetime.now(timezone.utc)
    window_end = now + timedelta(days=quote_request_days())
    mode = data.get("timing_mode") or "flexible"
    if mode == "flexible":
        return mode, None, window_end
    if mode == "scheduled":
        try:
            scheduled = datetime.fromisoformat(str(data.get("scheduled_at")).replace("Z", "+00:00"))
        except ValueError as exc:
            raise DeliveryError("invalid_timing", 400) from exc
        if scheduled.tzinfo is None or not now + timedelta(hours=1) <= scheduled <= now + timedelta(days=60):
            raise DeliveryError("invalid_timing", 400)
        return mode, scheduled, min(window_end, scheduled)
    raise DeliveryError("invalid_timing", 400)


def create_quote_request(account: AccountContext, data: dict) -> dict:
    """On-site work described in the Customer's own words; no category is chosen."""
    title = clean_text(data.get("title"), min_len=3, max_len=120, code="invalid_title")
    details = clean_text(data.get("details"), min_len=10, max_len=3000, code="invalid_details")
    work_address = clean_text(data.get("work_address"), min_len=5, max_len=300, code="invalid_address")
    locality = clean_text(data.get("work_locality"), min_len=2, max_len=120, code="invalid_locality")
    lat = parse_coordinate(data.get("work_latitude"), "lat")
    lon = parse_coordinate(data.get("work_longitude"), "lon")
    timing_mode, scheduled_at, expires_at = _parse_quote_timing(data)
    low, high = catalog_service.price_bounds("work_site")
    budget_raw = data.get("budget")
    budget = None if budget_raw in (None, "") else parse_price(budget_raw, minimum=low, maximum=high)
    service_key = catalog_service.parse_service_key(data.get("service_key"))
    if service_key is not None:
        if data.get("assignment_mode") not in (None, "") or data.get("partner_ids") not in (None, []):
            raise DeliveryError("service_auto_send_only", 409)
        send_mode = None
    else:
        send_mode = delivery_service.parse_create_send_mode(data)
        if send_mode == "broadcast":
            raise DeliveryError("broadcast_not_available", 409)
    radius = catalog_service.parse_radius(data.get("radius_km"))

    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            delivery_service.lock_customer_and_check_limit(conn, account.user_id)
            selected = None
            if service_key is not None:
                selected = catalog_service.resolve_selected_service(conn, service_key, "on_site")
            request_id = conn.execute(
                """INSERT INTO delivery_requests
                       (customer_id, engagement_mode, location_model, title, details,
                        work_address, work_locality, work_latitude, work_longitude, timing_mode, scheduled_at,
                        pricing_mode, initial_price, current_price, broadcast_radius_km, expires_at,
                        service_key, service_name, assignment_mode)
                   VALUES (%s,'quote','work_site',%s,%s,%s,%s,%s,%s,%s,%s,'negotiable',%s,%s,%s,%s,%s,%s,%s)
                   RETURNING id""",
                (account.user_id, title, details, work_address, locality, lat, lon,
                 timing_mode, scheduled_at, budget, budget, radius, expires_at,
                 None if selected is None else selected["service_key"],
                 None if selected is None else selected["service_name"],
                 "single" if selected is not None else None),
            ).fetchone()[0]
            record_event(conn, request_id, account.user_id, "request_created", {})
            if selected is None and send_mode is not None:
                delivery_service.send_in_transaction(
                    conn, account, delivery_service.load(conn, request_id, lock=True), send_mode,
                    data.get("partner_ids"), data.get("radius_km"),
                )
        return delivery_service._serialize(conn, delivery_service.load(conn, request_id), "customer")


# --------------------------------------------------------------------------- partner responses
def _offer_for_partner(conn, offer_id: int, partner_id: int, *, lock: bool = False):
    row = conn.execute(
        "SELECT request_id, status FROM delivery_offers WHERE id = %s AND partner_id = %s"
        + (" FOR UPDATE" if lock else ""),
        (offer_id, partner_id),
    ).fetchone()
    if row is None:
        raise DeliveryError("offer_not_found", 404)
    return row


def get_partner_offer(account: AccountContext, offer_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
        rows = conn.execute(
            f"{delivery_service.OFFER_SELECT} WHERE o.id = %s AND o.partner_id = %s",
            (offer_id, account.user_id),
        ).fetchall()
        if not rows:
            raise DeliveryError("offer_not_found", 404)
        item = delivery_service.partner_offer_items(conn, rows)[0]
        item["attachments"] = delivery_service.request_attachments(conn, item["request_id"])
    status, request_status = item["offer_status"], item["request_status"]
    if item["accept_behaviour"] == "interest":
        item["can_accept"] = request_status in ("open", "reserved") and status in ("pending", "interested", "standby")
    else:
        item["can_accept"] = request_status == "open" and status == "pending"
    item["can_decline"] = status == "pending" and request_status in ("open", "reserved")
    item["can_withdraw_interest"] = status in ("interested", "standby")
    item["can_message"] = status in ("interested", "standby") and request_status in ("open", "reserved")
    item["is_connected"] = status == "accepted" and request_status not in ("open", "expired", "cancelled")
    return item


def _parse_response(data: object, location_model: str):
    data = data if isinstance(data, dict) else {}
    message = clean_text(data.get("message"), max_len=1000, code="invalid_message", required=False)
    amount_raw = data.get("amount")
    if amount_raw in (None, ""):
        return None, message
    if location_model == "route":
        # Pickup-drop price negotiation starts from the Customer's offer after connection.
        raise DeliveryError("amount_not_supported", 400)
    low, high = catalog_service.price_bounds(location_model)
    return parse_price(amount_raw, minimum=low, maximum=high), message


def respond_interest(account: AccountContext, offer_id: int, data: object) -> dict:
    """D1 option 2: the Partner accepts a request sent to several Partners; the Customer then confirms one."""
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request_id, _ = _offer_for_partner(conn, offer_id, account.user_id)
            request = delivery_service.load(conn, request_id, lock=True)
            _, offer_status = _offer_for_partner(conn, offer_id, account.user_id, lock=True)
            if request["status"] not in ("open", "reserved"):
                raise DeliveryError("request_no_longer_available", 409)
            if offer_status not in ("pending", "interested", "standby"):
                raise DeliveryError("offer_not_available", 409)
            amount, message = _parse_response(data, request["location_model"])
            error = catalog_service.eligibility_error(
                conn, account.user_id, request["location_model"], request["service_key"]
            )
            if error is not None:
                raise DeliveryError(error, 409)
            new_status = "interested" if request["status"] == "open" else "standby"
            conn.execute(
                """UPDATE delivery_offers SET status = %s, quote_amount = %s, message = %s,
                       interested_at = COALESCE(interested_at, NOW()), responded_at = NOW()
                   WHERE id = %s""",
                (new_status, amount, message, offer_id),
            )
            first = offer_status == "pending"
            record_event(conn, request_id, account.user_id, "interest_sent" if first else "quote_updated",
                         {"amount": money(amount)} if amount is not None else {})
            quote_text = f" with a quote of Rs {money(amount)}" if amount is not None else ""
            notify(conn, request["customer_id"], request_id, "interest_sent",
                   "A partner accepted" if first else "Partner updated the response",
                   f"A partner accepted request #{request_id}{quote_text}. Confirm a partner to continue.")
    return get_partner_offer(account, offer_id)


def withdraw_interest(account: AccountContext, offer_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request_id, _ = _offer_for_partner(conn, offer_id, account.user_id)
            delivery_service.load(conn, request_id, lock=True)
            _, status = _offer_for_partner(conn, offer_id, account.user_id, lock=True)
            if status not in ("interested", "standby"):
                raise DeliveryError("offer_not_available", 409)
            conn.execute(
                "UPDATE delivery_offers SET status = 'withdrawn', responded_at = NOW() WHERE id = %s", (offer_id,)
            )
            record_event(conn, request_id, account.user_id, "interest_withdrawn")
    return get_partner_offer(account, offer_id)


def _connect(conn, request: dict, partner_id: int, quote) -> None:
    """Reserve the request for a Partner (eligibility already checked under the Partner lock)."""
    if request["engagement_mode"] == "quote":
        conn.execute(
            """UPDATE delivery_requests SET status = 'reserved', partner_id = %s, reserved_at = clock_timestamp(),
                   reservation_expires_at = NOW() + make_interval(hours => %s),
                   current_price = COALESCE(%s, initial_price), negotiation_rounds = %s,
                   last_proposed_by = %s, updated_at = NOW()
               WHERE id = %s""",
            (partner_id, quote_agreement_hours(), quote, 1 if quote is not None else 0,
             "partner" if quote is not None else "customer", request["id"]),
        )
        if quote is not None:
            _insert_version(conn, request["id"], partner_id, partner_id, "partner", quote, request["details"],
                            request["scheduled_at"], None, None, None)
    else:
        conn.execute(
            """UPDATE delivery_requests SET status = 'reserved', partner_id = %s, reserved_at = NOW(),
                   reservation_expires_at = NOW() + make_interval(mins => %s), current_price = initial_price,
                   last_proposed_by = 'customer', negotiation_rounds = 0, updated_at = NOW()
               WHERE id = %s""",
            (partner_id, reservation_minutes(), request["id"]),
        )
        delivery_service.seed_price_history(conn, request)


def reserve_offer(account: AccountContext, offer_id: int, data: object) -> dict:
    """D1 option 1 for on-site work: the single chosen Partner accepts and the request is reserved."""
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request_id, _ = _offer_for_partner(conn, offer_id, account.user_id)
            request = delivery_service.load(conn, request_id, lock=True)
            _, offer_status = _offer_for_partner(conn, offer_id, account.user_id, lock=True)
            if request["status"] != "open" or offer_status != "pending":
                raise DeliveryError("request_no_longer_available", 409)
            amount, message = _parse_response(data, request["location_model"])
            conn.execute("SELECT user_id FROM partner_profiles WHERE user_id = %s FOR UPDATE", (account.user_id,)).fetchone()
            error = catalog_service.eligibility_error(
                conn, account.user_id, request["location_model"], request["service_key"]
            )
            if error is not None:
                raise DeliveryError(error, 409)
            _connect(conn, request, account.user_id, amount)
            conn.execute(
                """UPDATE delivery_offers SET status = 'accepted', quote_amount = %s, message = %s,
                       interested_at = NOW(), responded_at = NOW() WHERE id = %s""",
                (amount, message, offer_id),
            )
            record_event(conn, request_id, account.user_id, "offer_accepted",
                         {"amount": money(amount)} if amount is not None else {})
            notify(conn, request["customer_id"], request_id, "offer_accepted", "The partner accepted",
                   f"The partner accepted request #{request_id}. Agree on the terms to book the work.")
    return delivery_service.get_delivery(account, request_id)


# --------------------------------------------------------------------------- customer selection
def select_partner(account: AccountContext, request_id: int, data: object) -> dict:
    """D1 option 2: the Customer confirms one of the Partners who accepted or is still pending."""
    offer_id = data.get("offer_id") if isinstance(data, dict) else None
    if isinstance(offer_id, bool) or not isinstance(offer_id, int):
        raise DeliveryError("invalid_request", 400)
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request = delivery_service.load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != "open":
                raise DeliveryError("request_not_open", 409)
            offer = conn.execute(
                "SELECT partner_id, status, quote_amount FROM delivery_offers WHERE id = %s AND request_id = %s FOR UPDATE",
                (offer_id, request_id),
            ).fetchone()
            if offer is None or offer[1] not in ("interested", "pending"):
                raise DeliveryError("offer_not_available", 409)
            partner_id, _, quote = offer
            # Serialize capacity/availability checks for this Partner across concurrent selections.
            conn.execute("SELECT user_id FROM partner_profiles WHERE user_id = %s FOR UPDATE", (partner_id,)).fetchone()
            error = catalog_service.eligibility_error(
                conn, partner_id, request["location_model"], request["service_key"]
            )
            if error is not None:
                raise DeliveryError("partner_not_available" if error == "service_not_active" else error, 409)
            _connect(conn, request, partner_id, quote)
            conn.execute(
                "UPDATE delivery_offers SET status = 'accepted', responded_at = NOW() WHERE id = %s", (offer_id,)
            )
            conn.execute(
                "UPDATE delivery_offers SET status = 'standby' WHERE request_id = %s AND id <> %s AND status = 'interested'",
                (request_id, offer_id),
            )
            record_event(conn, request_id, account.user_id, "partner_selected",
                         {"amount": money(quote)} if quote is not None else {})
            notify(conn, partner_id, request_id, "partner_selected", "You were selected",
                   f"The customer confirmed you for request #{request_id}. Agree on the price to book it.")
    return delivery_service.get_delivery(account, request_id)


def remove_pending_offer(account: AccountContext, request_id: int, offer_id: int) -> dict:
    """The Customer withdraws an invitation that the Partner has not answered yet."""
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request = delivery_service.load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != "open":
                raise DeliveryError("request_not_open", 409)
            offer = conn.execute(
                "SELECT partner_id, status FROM delivery_offers WHERE id = %s AND request_id = %s FOR UPDATE",
                (offer_id, request_id),
            ).fetchone()
            if offer is None or offer[1] != "pending":
                raise DeliveryError("offer_not_available", 409)
            partner_id = offer[0]
            conn.execute(
                "UPDATE delivery_offers SET status = 'declined', responded_at = NOW() WHERE id = %s",
                (offer_id,),
            )
            record_event(conn, request_id, account.user_id, "offer_removed")
            notify(conn, partner_id, request_id, "offer_removed", "Invitation withdrawn",
                   f"The customer removed you from request #{request_id}.")
    return delivery_service.get_delivery(account, request_id)


# --------------------------------------------------------------------------- agreements
def _insert_version(conn, request_id, partner_id, proposer_id, role, price, scope, start_at, completion,
                    materials, extra_terms) -> int:
    version = conn.execute(
        "SELECT COALESCE(MAX(version), 0) + 1 FROM service_agreements WHERE request_id = %s", (request_id,)
    ).fetchone()[0]
    conn.execute(
        """INSERT INTO service_agreements
               (request_id, partner_id, version, proposer_user_id, proposer_role, price, scope, start_at,
                expected_completion_date, materials, extra_terms)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (request_id, partner_id, version, proposer_id, role, price, scope[:3000], start_at, completion,
         materials, extra_terms),
    )
    return version


def _parse_start(value) -> datetime | None:
    if value in (None, ""):
        return None
    try:
        start = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError as exc:
        raise DeliveryError("invalid_start_at", 400) from exc
    now = datetime.now(timezone.utc)
    if start.tzinfo is None or not now - timedelta(days=365) <= start <= now + timedelta(days=365):
        raise DeliveryError("invalid_start_at", 400)
    return start


def _parse_completion(value, start: datetime | None) -> date | None:
    if value in (None, ""):
        return None
    try:
        completion = date.fromisoformat(str(value))
    except ValueError as exc:
        raise DeliveryError("invalid_completion_date", 400) from exc
    today = datetime.now(timezone.utc).date()
    if completion > today + timedelta(days=730) or (start is not None and completion < start.date()):
        raise DeliveryError("invalid_completion_date", 400)
    return completion


def _pending_version(conn, request_id: int):
    return conn.execute(
        """SELECT id, version, proposer_role, price FROM service_agreements
           WHERE request_id = %s AND status = 'proposed' FOR UPDATE""",
        (request_id,),
    ).fetchone()


def _editable_request(conn, account: AccountContext, request_id: int) -> tuple[dict, str]:
    delivery_service.sweep(conn)
    request = delivery_service.load(conn, request_id, lock=True)
    role = delivery_service.require_party(request, account)
    if request["engagement_mode"] != "quote":
        raise DeliveryError("quote_mode_only", 409)
    if request["status"] not in ("reserved", "confirmed", "in_progress"):
        raise DeliveryError("agreement_not_editable", 409)
    return request, role


def propose_terms(account: AccountContext, request_id: int, data: object) -> dict:
    data = data if isinstance(data, dict) else {}
    scope = clean_text(data.get("scope"), min_len=10, max_len=3000, code="invalid_scope")
    start_at = _parse_start(data.get("start_at"))
    completion = _parse_completion(data.get("expected_completion_date"), start_at)
    materials = data.get("materials")
    if materials in ("", None):
        materials = None
    elif materials not in MATERIALS:
        raise DeliveryError("invalid_materials", 400)
    extra_terms = clean_text(data.get("extra_terms"), max_len=2000, code="invalid_terms", required=False)
    with get_db_connection() as conn:
        with conn.transaction():
            request, role = _editable_request(conn, account, request_id)
            low, high = catalog_service.price_bounds(request["location_model"])
            price = parse_price(data.get("price"), minimum=low, maximum=high)
            pending = _pending_version(conn, request_id)
            if pending is not None and pending[2] == role:
                raise DeliveryError("not_your_turn", 409)
            if request["negotiation_rounds"] >= negotiation_max_rounds():
                raise DeliveryError("negotiation_limit_reached", 409)
            if pending is not None:
                conn.execute("UPDATE service_agreements SET status = 'countered' WHERE id = %s", (pending[0],))
            version = _insert_version(conn, request_id, request["partner_id"], account.user_id, role, price, scope,
                                      start_at, completion, materials, extra_terms)
            conn.execute(
                """UPDATE delivery_requests SET negotiation_rounds = negotiation_rounds + 1,
                       last_proposed_by = %s, updated_at = NOW() WHERE id = %s""",
                (role, request_id),
            )
            record_event(conn, request_id, account.user_id, "terms_proposed",
                         {"amount": money(price), "version": version, "role": role})
            other = request["partner_id"] if role == "customer" else request["customer_id"]
            notify(conn, other, request_id, "terms_proposed", "New terms proposed",
                   f"Version {version} of the agreement for request #{request_id}: Rs {money(price)}.")
    return delivery_service.get_delivery(account, request_id)


def accept_terms(account: AccountContext, request_id: int, data: object) -> dict:
    version = data.get("version") if isinstance(data, dict) else None
    if isinstance(version, bool) or not isinstance(version, int):
        raise DeliveryError("invalid_request", 400)
    with get_db_connection() as conn:
        with conn.transaction():
            request, role = _editable_request(conn, account, request_id)
            pending = _pending_version(conn, request_id)
            if pending is None:
                raise DeliveryError("no_pending_agreement", 409)
            agreement_id, pending_version, proposer_role, price = pending
            if pending_version != version:
                raise DeliveryError("agreement_version_mismatch", 409)
            if proposer_role == role:
                raise DeliveryError("not_your_turn", 409)
            other = request["partner_id"] if role == "customer" else request["customer_id"]
            if request["status"] == "reserved":
                conn.execute(
                    """UPDATE service_agreements SET status = 'accepted', accepted_by_user_id = %s,
                           accepted_at = clock_timestamp() WHERE id = %s""",
                    (account.user_id, agreement_id),
                )
                conn.execute(
                    """UPDATE delivery_requests SET status = 'confirmed', agreed_price = %s, current_price = %s,
                           confirmed_at = NOW(), reservation_expires_at = NULL, negotiation_rounds = 0,
                           updated_at = NOW() WHERE id = %s""",
                    (price, price, request_id),
                )
                conn.execute(
                    """UPDATE delivery_offers SET status = 'closed', responded_at = NOW()
                       WHERE request_id = %s AND status IN ('pending', 'interested', 'standby')""",
                    (request_id,),
                )
                record_event(conn, request_id, account.user_id, "agreement_confirmed",
                             {"amount": money(price), "version": version, "role": role})
                notify(conn, other, request_id, "agreement_confirmed", "Agreement confirmed",
                       f"Request #{request_id} is confirmed at Rs {money(price)}.")
            else:
                conn.execute(
                    "UPDATE service_agreements SET status = 'superseded' WHERE request_id = %s AND status = 'accepted'",
                    (request_id,),
                )
                conn.execute(
                    """UPDATE service_agreements SET status = 'accepted', accepted_by_user_id = %s,
                           accepted_at = clock_timestamp() WHERE id = %s""",
                    (account.user_id, agreement_id),
                )
                conn.execute(
                    """UPDATE delivery_requests SET agreed_price = %s, current_price = %s, negotiation_rounds = 0,
                           updated_at = NOW() WHERE id = %s""",
                    (price, price, request_id),
                )
                record_event(conn, request_id, account.user_id, "agreement_amended",
                             {"amount": money(price), "version": version, "role": role})
                notify(conn, other, request_id, "agreement_amended", "Agreement amended",
                       f"The amended terms (version {version}) for request #{request_id} were accepted.")
    return delivery_service.get_delivery(account, request_id)


# --------------------------------------------------------------------------- execution
def start_work(account: AccountContext, request_id: int) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'in_progress', started_at = NOW(), updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "work_started")
        notify(conn, request["customer_id"], request["id"], "work_started", "Work started",
               f"The partner started work on request #{request['id']}.")
    return delivery_service.partner_step(account, request_id, "confirmed", None, None, apply, mode="quote")


def post_progress(account: AccountContext, request_id: int, data: object) -> dict:
    note = clean_text(data.get("note") if isinstance(data, dict) else None, min_len=3, max_len=1000, code="invalid_note")

    def apply(conn, request):
        conn.execute("UPDATE delivery_requests SET updated_at = NOW() WHERE id = %s", (request["id"],))
        record_event(conn, request["id"], account.user_id, "progress_update", {"note": note})
        notify(conn, request["customer_id"], request["id"], "progress_update", "Progress update",
               f"Request #{request['id']}: {note[:150]}")
    return delivery_service.partner_step(account, request_id, "in_progress", None, None, apply, mode="quote")


def submit_completion(account: AccountContext, request_id: int, data: object) -> dict:
    note = clean_text(data.get("note") if isinstance(data, dict) else None, max_len=1000, code="invalid_note",
                      required=False)

    def apply(conn, request):
        conn.execute(
            """UPDATE delivery_requests SET status = 'completion_submitted', completion_submitted_at = NOW(),
                   completion_note = %s, updated_at = NOW() WHERE id = %s""",
            (note, request["id"]),
        )
        record_event(conn, request["id"], account.user_id, "completion_submitted", {"note": note} if note else {})
        notify(conn, request["customer_id"], request["id"], "completion_submitted", "Work marked complete",
               f"The partner marked request #{request['id']} complete. Please confirm or report an issue.")
    return delivery_service.partner_step(account, request_id, "in_progress", None, None, apply, mode="quote")


def _customer_step(account: AccountContext, request_id: int, expected: str, apply) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request = delivery_service.load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["engagement_mode"] != "quote" or request["status"] != expected:
                raise DeliveryError("invalid_state_transition", 409)
            apply(conn, request)
    return delivery_service.get_delivery(account, request_id)


def confirm_completion(account: AccountContext, request_id: int) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "completed")
        notify(conn, request["partner_id"], request["id"], "completed", "Completion confirmed",
               f"The customer confirmed completion of request #{request['id']}.")
    return _customer_step(account, request_id, "completion_submitted", apply)


def report_issue(account: AccountContext, request_id: int, data: object) -> dict:
    reason = clean_text(data.get("reason") if isinstance(data, dict) else None, min_len=3, max_len=1000,
                        code="invalid_reason")

    def apply(conn, request):
        conn.execute(
            """UPDATE delivery_requests SET status = 'in_progress', completion_submitted_at = NULL,
                   completion_note = NULL, updated_at = NOW() WHERE id = %s""",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "completion_issue", {"reason": reason})
        notify(conn, request["partner_id"], request["id"], "completion_issue", "Customer reported an issue",
               f"Request #{request['id']}: {reason[:150]}")
    return _customer_step(account, request_id, "completion_submitted", apply)
