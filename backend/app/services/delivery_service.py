"""Delivery request lifecycle: creation, matching, atomic acceptance, price
negotiation, mutual confirmation and delivery execution.

Every state change is validated and persisted here; the frontend never decides
assignment, price agreement or request status. Lazy expiry (`sweep`) runs at the
start of each operation so no background scheduler is required.
"""

from __future__ import annotations

import hmac
import secrets
from datetime import datetime, timedelta, timezone

from psycopg2 import errors as pg_errors

from app.services import availability_service
from app.services.authorization import AccountContext
from app.services.delivery_common import (
    ACTIVE_JOB_STATUSES,
    DeliveryError,
    clean_text,
    first_name,
    haversine,
    iso,
    money,
    negotiation_max_rounds,
    notify,
    offer_expiry_minutes,
    parse_coordinate,
    parse_price,
    record_event,
    reservation_minutes,
)
from app.utils.db_connection import get_db_connection

MAX_SELECTED_PARTNERS = 5
MAX_BROADCAST_PARTNERS = 10
MAX_ACTIVE_REQUESTS = 5
MAX_CODE_ATTEMPTS = 10
LIST_PAGE_MAX = 50
ALL_STATUSES = ("open", "reserved", "confirmed", "picked_up", "completed", "cancelled", "expired", "failed")

REQUEST_COLUMNS = (
    "id, customer_id, partner_id, product_description, product_notes, pickup_address, "
    "pickup_latitude, pickup_longitude, drop_address, drop_latitude, drop_longitude, "
    "timing_mode, within_minutes, scheduled_at, pricing_mode, initial_price, current_price, "
    "agreed_price, last_proposed_by, negotiation_rounds, assignment_mode, broadcast_radius_km, "
    "status, expires_at, "
    "reserved_at, reservation_expires_at, confirmed_at, picked_up_at, completed_at, cancelled_at, "
    "cancel_reason, failure_reason, pickup_code, delivery_code, code_attempts, created_at, updated_at"
)
_COLUMN_NAMES = [name.strip() for name in REQUEST_COLUMNS.split(",")]


def _row(db_row) -> dict | None:
    return None if db_row is None else dict(zip(_COLUMN_NAMES, db_row))


def _load(conn, request_id: int, *, lock: bool = False) -> dict:
    row = conn.execute(
        f"SELECT {REQUEST_COLUMNS} FROM delivery_requests WHERE id = %s" + (" FOR UPDATE" if lock else ""),
        (request_id,),
    ).fetchone()
    if row is None:
        raise DeliveryError("request_not_found", 404)
    return _row(row)


def _offer_ttl(timing_mode: str) -> timedelta:
    return timedelta(hours=24) if timing_mode == "scheduled" else timedelta(minutes=offer_expiry_minutes())


# --------------------------------------------------------------------------- expiry
def _reopen(conn, request_id: int, released_partner_id: int | None, released_offer_status: str) -> str:
    """Return a reserved/confirmed request to the open pool and revive closed offers."""
    status = conn.execute(
        """UPDATE delivery_requests SET
               status = CASE WHEN expires_at <= NOW() THEN 'expired' ELSE 'open' END,
               partner_id = NULL, reserved_at = NULL, reservation_expires_at = NULL,
               confirmed_at = NULL, agreed_price = NULL, pickup_code = NULL, delivery_code = NULL,
               code_attempts = 0, current_price = initial_price, last_proposed_by = 'customer',
               negotiation_rounds = 0, updated_at = NOW()
           WHERE id = %s RETURNING status""",
        (request_id,),
    ).fetchone()[0]
    if released_partner_id is not None:
        conn.execute(
            "UPDATE delivery_offers SET status = %s, responded_at = NOW() WHERE request_id = %s AND partner_id = %s",
            (released_offer_status, request_id, released_partner_id),
        )
    if status == "open":
        conn.execute(
            """UPDATE delivery_offers SET status = 'pending', responded_at = NULL,
                   expires_at = NOW() + make_interval(mins => %s)
               WHERE request_id = %s AND status = 'closed'""",
            (offer_expiry_minutes(), request_id),
        )
    else:
        conn.execute(
            "UPDATE delivery_offers SET status = 'expired' WHERE request_id = %s AND status IN ('closed', 'pending')",
            (request_id,),
        )
    return status


def sweep(conn) -> None:
    expired = conn.execute(
        """UPDATE delivery_requests SET status = 'expired', updated_at = NOW()
           WHERE status = 'open' AND expires_at <= NOW() RETURNING id, customer_id"""
    ).fetchall()
    for request_id, customer_id in expired:
        conn.execute(
            "UPDATE delivery_offers SET status = 'expired', responded_at = NOW() WHERE request_id = %s AND status = 'pending'",
            (request_id,),
        )
        record_event(conn, request_id, None, "request_expired")
        notify(conn, customer_id, request_id, "request_expired", "Request expired",
               f"Delivery request #{request_id} expired before a partner confirmed it.")
    conn.execute("UPDATE delivery_offers SET status = 'expired' WHERE status = 'pending' AND expires_at <= NOW()")
    lapsed = conn.execute(
        """SELECT id, customer_id, partner_id FROM delivery_requests
           WHERE status = 'reserved' AND reservation_expires_at <= NOW() FOR UPDATE SKIP LOCKED"""
    ).fetchall()
    for request_id, customer_id, partner_id in lapsed:
        status = _reopen(conn, request_id, partner_id, "expired")
        record_event(conn, request_id, None, "reservation_expired")
        notify(conn, customer_id, request_id, "reservation_expired", "Reservation expired",
               f"The partner did not confirm request #{request_id} in time. It is {status} again.")
        notify(conn, partner_id, request_id, "reservation_expired", "Reservation expired",
               f"Your reservation for request #{request_id} lapsed without mutual confirmation.")


# --------------------------------------------------------------------------- serialization
def _party_role(request: dict, user_id: int) -> str | None:
    if request["customer_id"] == user_id:
        return "customer"
    if request["partner_id"] == user_id:
        return "partner"
    return None


def _allowed_actions(request: dict, role: str) -> list[str]:
    status, mode = request["status"], request["pricing_mode"]
    last, rounds = request["last_proposed_by"], request["negotiation_rounds"]
    can_counter_round = rounds < negotiation_max_rounds()
    actions: list[str] = []
    if status in ACTIVE_JOB_STATUSES:
        actions.append("send_message")
    if role == "customer":
        if status == "open":
            actions += ["add_offers", "broadcast"]
        if status in ("open", "reserved", "confirmed"):
            actions.append("cancel")
        if status in ("reserved", "confirmed"):
            actions.append("release_partner")
        if status == "reserved" and last == "partner":
            actions.append("confirm_price")
            if mode == "negotiable" and can_counter_round:
                actions.append("propose_price")
    else:
        if status in ("reserved", "confirmed"):
            actions.append("withdraw")
        if status == "reserved" and last == "customer":
            actions.append("confirm_price")
            if mode == "negotiable" and can_counter_round:
                actions.append("propose_price")
        if status == "confirmed":
            actions.append("verify_pickup")
        if status == "picked_up":
            actions += ["complete", "report_failure"]
    return actions


def _timing(request: dict) -> dict:
    return {
        "mode": request["timing_mode"],
        "within_minutes": request["within_minutes"],
        "scheduled_at": iso(request["scheduled_at"]),
    }


def _serialize(conn, request: dict, role: str) -> dict:
    counterpart = None
    other_id = request["partner_id"] if role == "customer" else request["customer_id"]
    if other_id is not None:
        row = conn.execute("SELECT full_name FROM users WHERE id = %s", (other_id,)).fetchone()
        counterpart = {"id": other_id, "name": row[0] if row else "User"}
    payload = {
        "id": request["id"],
        "status": request["status"],
        "viewer_role": role,
        "product_description": request["product_description"],
        "product_notes": request["product_notes"],
        "pickup_address": request["pickup_address"],
        "drop_address": request["drop_address"],
        "timing": _timing(request),
        "pricing_mode": request["pricing_mode"],
        "assignment_mode": request["assignment_mode"],
        "initial_price": money(request["initial_price"]),
        "current_price": money(request["current_price"]),
        "agreed_price": money(request["agreed_price"]),
        "last_proposed_by": request["last_proposed_by"],
        "negotiation_rounds": request["negotiation_rounds"],
        "max_negotiation_rounds": negotiation_max_rounds(),
        "expires_at": iso(request["expires_at"]),
        "reservation_expires_at": iso(request["reservation_expires_at"]),
        "confirmed_at": iso(request["confirmed_at"]),
        "picked_up_at": iso(request["picked_up_at"]),
        "completed_at": iso(request["completed_at"]),
        "cancelled_at": iso(request["cancelled_at"]),
        "cancel_reason": request["cancel_reason"],
        "failure_reason": request["failure_reason"],
        "created_at": iso(request["created_at"]),
        "updated_at": iso(request["updated_at"]),
        "counterpart": counterpart,
        "allowed_actions": _allowed_actions(request, role),
    }
    show_coordinates = role == "customer" or request["status"] in ACTIVE_JOB_STATUSES + ("completed", "failed")
    if show_coordinates:
        payload["pickup_latitude"] = request["pickup_latitude"]
        payload["pickup_longitude"] = request["pickup_longitude"]
        payload["drop_latitude"] = request["drop_latitude"]
        payload["drop_longitude"] = request["drop_longitude"]
    if role == "customer":
        if request["status"] in ("confirmed", "picked_up", "completed"):
            # Handover codes are shown to the Customer only and given to the Partner in person.
            payload["pickup_code"] = request["pickup_code"]
            payload["delivery_code"] = request["delivery_code"]
        offers = conn.execute(
            """SELECT o.id, o.partner_id, u.full_name, o.status, o.source, o.distance_km, o.expires_at
               FROM delivery_offers o JOIN users u ON u.id = o.partner_id
               WHERE o.request_id = %s ORDER BY o.id""",
            (request["id"],),
        ).fetchall()
        payload["offers"] = [
            {"id": oid, "partner_id": pid, "partner_name": first_name(name), "status": status,
             "source": source, "distance_km": None if dist is None else float(dist), "expires_at": iso(exp)}
            for oid, pid, name, status, source, dist, exp in offers
        ]
    return payload


def _summary(request: dict, role: str) -> dict:
    return {
        "id": request["id"], "status": request["status"], "viewer_role": role,
        "product_description": request["product_description"],
        "pickup_address": request["pickup_address"], "drop_address": request["drop_address"],
        "pricing_mode": request["pricing_mode"], "initial_price": money(request["initial_price"]),
        "current_price": money(request["current_price"]), "agreed_price": money(request["agreed_price"]),
        "timing": _timing(request), "created_at": iso(request["created_at"]),
        "updated_at": iso(request["updated_at"]),
    }


def _page(limit, offset) -> tuple[int, int]:
    try:
        limit = int(limit) if limit not in (None, "") else 20
        offset = int(offset) if offset not in (None, "") else 0
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_pagination", 400) from exc
    if not 1 <= limit <= LIST_PAGE_MAX or offset < 0:
        raise DeliveryError("invalid_pagination", 400)
    return limit, offset


def _status_clause(column_clause: str, params: list, status) -> str:
    if not status:
        return column_clause
    if status == "active":
        return column_clause + " AND status IN ('open','reserved','confirmed','picked_up')"
    if status in ALL_STATUSES:
        params.append(status)
        return column_clause + " AND status = %s"
    raise DeliveryError("invalid_status_filter", 400)


def _public_details(details: dict) -> dict:
    # Events are visible to both parties; keep only non-sensitive keys.
    allowed = {"amount", "reason", "offers_sent", "assignment_mode", "role"}
    return {k: v for k, v in (details or {}).items() if k in allowed}


# --------------------------------------------------------------------------- customer: create / list / offers
def _parse_timing(data: dict) -> tuple[str, int | None, datetime | None, datetime]:
    now = datetime.now(timezone.utc)
    mode = data.get("timing_mode")
    if mode == "now":
        return mode, None, None, now + timedelta(minutes=60)
    if mode == "within":
        minutes = data.get("within_minutes")
        if isinstance(minutes, bool) or not isinstance(minutes, int) or not 15 <= minutes <= 720:
            raise DeliveryError("invalid_timing", 400)
        return mode, minutes, None, now + timedelta(minutes=minutes)
    if mode == "scheduled":
        try:
            scheduled = datetime.fromisoformat(str(data.get("scheduled_at")).replace("Z", "+00:00"))
        except ValueError as exc:
            raise DeliveryError("invalid_timing", 400) from exc
        if scheduled.tzinfo is None:
            raise DeliveryError("invalid_timing", 400)
        if not now + timedelta(minutes=30) <= scheduled <= now + timedelta(days=14):
            raise DeliveryError("invalid_timing", 400)
        return mode, None, scheduled, scheduled
    raise DeliveryError("invalid_timing", 400)


def _id_list(value, code: str = "invalid_partner_selection") -> list[int]:
    if (not isinstance(value, list) or not 1 <= len(value) <= MAX_SELECTED_PARTNERS
            or any(isinstance(i, bool) or not isinstance(i, int) for i in value)):
        raise DeliveryError(code, 400)
    return list(dict.fromkeys(value))


def _insert_offers(conn, request: dict, rows, source: str) -> int:
    count = 0
    for partner_id, _name, distance in rows:
        inserted = conn.execute(
            """INSERT INTO delivery_offers (request_id, partner_id, source, distance_km, expires_at)
               VALUES (%s, %s, %s, %s, LEAST(%s, NOW() + %s))
               ON CONFLICT (request_id, partner_id) DO UPDATE SET
                   status = 'pending', source = EXCLUDED.source,
                   distance_km = EXCLUDED.distance_km, expires_at = EXCLUDED.expires_at,
                   responded_at = NULL
               WHERE delivery_offers.status = 'expired'
               RETURNING id""",
            (request["id"], partner_id, source, round(float(distance), 2),
             request["expires_at"], _offer_ttl(request["timing_mode"])),
        ).fetchone()
        if inserted is not None:
            count += 1
            notify(conn, partner_id, request["id"], "new_offer", "New delivery offer",
                   f"{request['product_description'][:120]} - Rs {money(request['initial_price'])}")
    return count


def match_open_requests_for_partner(conn, partner_id: int, latitude: float, longitude: float) -> int:
    """Offer nearby open broadcast requests to a Partner who just became available."""
    busy = conn.execute(
        "SELECT 1 FROM delivery_requests WHERE partner_id = %s AND status = ANY(%s) LIMIT 1",
        (partner_id, list(ACTIVE_JOB_STATUSES)),
    ).fetchone()
    if busy is not None:
        return 0
    distance = haversine("%(lat)s", "%(lon)s", "r.pickup_latitude", "r.pickup_longitude")
    rows = conn.execute(
        f"""SELECT r.id, r.timing_mode, r.expires_at, r.product_description,
                   r.initial_price, {distance} AS distance_km
            FROM delivery_requests r
            WHERE r.assignment_mode = 'open'
              AND r.status = 'open'
              AND r.expires_at > NOW()
              AND r.customer_id <> %(partner)s
              AND {distance} <= r.broadcast_radius_km
              AND NOT EXISTS (
                  SELECT 1 FROM delivery_offers o
                  WHERE o.request_id = r.id AND o.partner_id = %(partner)s
                    AND o.status <> 'expired'
              )
              AND (SELECT COUNT(*) FROM delivery_offers o2 WHERE o2.request_id = r.id) < %(limit)s
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT %(limit)s""",
        {"lat": latitude, "lon": longitude, "partner": partner_id, "limit": MAX_BROADCAST_PARTNERS},
    ).fetchall()
    sent = 0
    for request_id, timing_mode, expires_at, description, price, distance_km in rows:
        inserted = conn.execute(
            """INSERT INTO delivery_offers (request_id, partner_id, source, distance_km, expires_at)
               VALUES (%s, %s, 'broadcast', %s, LEAST(%s, NOW() + %s))
               ON CONFLICT (request_id, partner_id) DO UPDATE SET
                   status = 'pending', source = 'broadcast',
                   distance_km = EXCLUDED.distance_km, expires_at = EXCLUDED.expires_at,
                   responded_at = NULL
               WHERE delivery_offers.status = 'expired'
               RETURNING id""",
            (request_id, partner_id, round(float(distance_km), 2), expires_at, _offer_ttl(timing_mode)),
        ).fetchone()
        if inserted is None:
            continue
        sent += 1
        notify(conn, partner_id, request_id, "new_offer", "New delivery offer",
               f"{description[:120]} - Rs {money(price)}")
        record_event(conn, request_id, None, "offers_sent", {"offers_sent": 1})
    return sent


def create_request(account: AccountContext, data: object) -> dict:
    if not isinstance(data, dict):
        raise DeliveryError("invalid_request_data", 400)
    description = clean_text(data.get("product_description"), min_len=3, max_len=500, code="invalid_product")
    notes = clean_text(data.get("product_notes"), max_len=1000, code="invalid_product", required=False)
    pickup_address = clean_text(data.get("pickup_address"), min_len=5, max_len=300, code="invalid_address")
    drop_address = clean_text(data.get("drop_address"), min_len=5, max_len=300, code="invalid_address")
    pickup_lat = parse_coordinate(data.get("pickup_latitude"), "lat")
    pickup_lon = parse_coordinate(data.get("pickup_longitude"), "lon")
    drop_lat = parse_coordinate(data.get("drop_latitude"), "lat", required=False)
    drop_lon = parse_coordinate(data.get("drop_longitude"), "lon", required=False)
    if (drop_lat is None) != (drop_lon is None):
        raise DeliveryError("invalid_location", 400)
    timing_mode, within, scheduled_at, expires_at = _parse_timing(data)
    pricing_mode = data.get("pricing_mode")
    if pricing_mode not in ("fixed", "negotiable"):
        raise DeliveryError("invalid_pricing_mode", 400)
    price = parse_price(data.get("price"))
    assignment_mode = data.get("assignment_mode")
    if assignment_mode not in ("selected", "open"):
        raise DeliveryError("invalid_assignment_mode", 400)
    partner_ids = _id_list(data.get("partner_ids")) if assignment_mode == "selected" else []
    radius = availability_service.parse_radius(data.get("radius_km"))

    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (account.user_id,)).fetchone()
            active = conn.execute(
                "SELECT COUNT(*) FROM delivery_requests WHERE customer_id = %s AND status IN ('open','reserved','confirmed','picked_up')",
                (account.user_id,),
            ).fetchone()[0]
            if active >= MAX_ACTIVE_REQUESTS:
                raise DeliveryError("too_many_active_requests", 409)
            if assignment_mode == "selected":
                rows = availability_service.find_eligible_partners(
                    conn, pickup_lat, pickup_lon, availability_service.MAX_RADIUS_KM,
                    only_ids=partner_ids, exclude_customer_id=account.user_id,
                )
                if len(rows) != len(partner_ids):
                    raise DeliveryError("partner_not_available", 409)
                source = "selected"
            else:
                rows = availability_service.find_eligible_partners(
                    conn, pickup_lat, pickup_lon, radius, limit=MAX_BROADCAST_PARTNERS,
                    exclude_customer_id=account.user_id,
                )
                source = "broadcast"
            request_id = conn.execute(
                """INSERT INTO delivery_requests
                       (customer_id, product_description, product_notes, pickup_address, pickup_latitude,
                        pickup_longitude, drop_address, drop_latitude, drop_longitude, timing_mode,
                        within_minutes, scheduled_at, pricing_mode, initial_price, current_price,
                        assignment_mode, broadcast_radius_km, expires_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                (account.user_id, description, notes, pickup_address, pickup_lat, pickup_lon, drop_address,
                 drop_lat, drop_lon, timing_mode, within, scheduled_at, pricing_mode, price, price,
                 assignment_mode, radius, expires_at),
            ).fetchone()[0]
            offers = _insert_offers(conn, _load(conn, request_id), rows, source)
            record_event(conn, request_id, account.user_id, "request_created",
                         {"assignment_mode": assignment_mode, "offers_sent": offers})
        return _serialize(conn, _load(conn, request_id), "customer")


def list_customer_requests(account: AccountContext, status, limit, offset) -> dict:
    limit, offset = _page(limit, offset)
    params: list = [account.user_id]
    clause = _status_clause("customer_id = %s", params, status)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        total = conn.execute(f"SELECT COUNT(*) FROM delivery_requests WHERE {clause}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT {REQUEST_COLUMNS} FROM delivery_requests WHERE {clause} ORDER BY created_at DESC, id DESC LIMIT %s OFFSET %s",
            params + [limit, offset],
        ).fetchall()
    return {"items": [_summary(_row(r), "customer") for r in rows], "total": total, "limit": limit, "offset": offset}


def get_delivery(account: AccountContext, request_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        request = _load(conn, request_id)
        role = _party_role(request, account.user_id)
        if role is None:
            # Do not reveal that a request exists to non-participants.
            raise DeliveryError("request_not_found", 404)
        payload = _serialize(conn, request, role)
        start = request["reserved_at"] or request["created_at"]
        history = conn.execute(
            """SELECT id, proposer_role, amount, created_at FROM price_negotiations
               WHERE request_id = %s AND created_at >= %s ORDER BY id""",
            (request_id, start),
        ).fetchall()
        payload["price_history"] = [
            {"id": i, "proposer_role": r, "amount": money(a), "created_at": iso(c)} for i, r, a, c in history
        ]
        events = conn.execute(
            "SELECT id, event_type, details, created_at FROM delivery_events WHERE request_id = %s ORDER BY id",
            (request_id,),
        ).fetchall()
        payload["events"] = [
            {"id": i, "event_type": t, "details": _public_details(d), "created_at": iso(c)}
            for i, t, d, c in events
        ]
        return payload


def add_offers(account: AccountContext, request_id: int, data: object) -> dict:
    ids = _id_list(data.get("partner_ids") if isinstance(data, dict) else None)
    return _send_offers(account, request_id, only_ids=ids, radius=None)


def broadcast(account: AccountContext, request_id: int, data: object) -> dict:
    radius = availability_service.parse_radius(data.get("radius_km") if isinstance(data, dict) else None)
    return _send_offers(account, request_id, only_ids=None, radius=radius)


def _send_offers(account: AccountContext, request_id: int, *, only_ids, radius) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != "open":
                raise DeliveryError("request_not_open", 409)
            if only_ids is not None:
                rows = availability_service.find_eligible_partners(
                    conn, request["pickup_latitude"], request["pickup_longitude"],
                    availability_service.MAX_RADIUS_KM, only_ids=only_ids,
                    exclude_customer_id=account.user_id,
                )
                if len(rows) != len(only_ids):
                    raise DeliveryError("partner_not_available", 409)
                source = "selected"
            else:
                conn.execute(
                    "UPDATE delivery_requests SET broadcast_radius_km = %s, updated_at = NOW() WHERE id = %s",
                    (radius, request_id),
                )
                rows = availability_service.find_eligible_partners(
                    conn, request["pickup_latitude"], request["pickup_longitude"], radius,
                    limit=MAX_BROADCAST_PARTNERS, exclude_customer_id=account.user_id,
                )
                source = "broadcast"
            sent = _insert_offers(conn, request, rows, source)
            record_event(conn, request_id, account.user_id, "offers_sent", {"offers_sent": sent})
        return {"offers_sent": sent, "request": _serialize(conn, _load(conn, request_id), "customer")}


def cancel_request(account: AccountContext, request_id: int, data: object) -> dict:
    reason = clean_text(data.get("reason") if isinstance(data, dict) else None,
                        max_len=500, code="invalid_reason", required=False)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("open", "reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            conn.execute(
                """UPDATE delivery_requests SET status = 'cancelled', cancelled_at = NOW(),
                       cancel_reason = %s, updated_at = NOW() WHERE id = %s""",
                (reason, request_id),
            )
            conn.execute(
                "UPDATE delivery_offers SET status = 'closed', responded_at = NOW() WHERE request_id = %s AND status IN ('pending', 'accepted')",
                (request_id,),
            )
            record_event(conn, request_id, account.user_id, "request_cancelled", {"reason": reason, "role": "customer"})
            if request["partner_id"]:
                notify(conn, request["partner_id"], request_id, "request_cancelled", "Delivery cancelled",
                       f"The customer cancelled request #{request_id}.")
        return _serialize(conn, _load(conn, request_id), "customer")


def release_partner(account: AccountContext, request_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            partner_id = request["partner_id"]
            _reopen(conn, request_id, partner_id, "withdrawn")
            record_event(conn, request_id, account.user_id, "partner_released", {"role": "customer"})
            notify(conn, partner_id, request_id, "partner_released", "Reservation released",
                   f"The customer released you from request #{request_id}.")
        return _serialize(conn, _load(conn, request_id), "customer")


# --------------------------------------------------------------------------- partner: offers
def list_partner_offers(account: AccountContext, status, limit, offset) -> dict:
    limit, offset = _page(limit, offset)
    if status not in (None, "", "pending", "all"):
        raise DeliveryError("invalid_status_filter", 400)
    only_pending = status in (None, "", "pending")
    clause = "o.partner_id = %s" + (" AND o.status = 'pending' AND r.status = 'open'" if only_pending else "")
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        total = conn.execute(
            f"SELECT COUNT(*) FROM delivery_offers o JOIN delivery_requests r ON r.id = o.request_id WHERE {clause}",
            (account.user_id,),
        ).fetchone()[0]
        rows = conn.execute(
            f"""SELECT o.id, o.request_id, o.status, o.source, o.distance_km, o.expires_at, o.created_at,
                       r.status, r.product_description, r.pickup_address, r.drop_address, r.pricing_mode,
                       r.initial_price, r.timing_mode, r.within_minutes, r.scheduled_at, u.full_name
                FROM delivery_offers o
                JOIN delivery_requests r ON r.id = o.request_id
                JOIN users u ON u.id = r.customer_id
                WHERE {clause} ORDER BY o.created_at DESC, o.id DESC LIMIT %s OFFSET %s""",
            (account.user_id, limit, offset),
        ).fetchall()
    items = [
        {
            "offer_id": oid, "request_id": rid, "offer_status": ostatus, "source": source,
            "distance_km": None if dist is None else float(dist), "expires_at": iso(exp),
            "created_at": iso(created), "request_status": rstatus, "product_description": desc,
            "pickup_address": pickup, "drop_address": drop, "pricing_mode": mode,
            "price": money(price),
            "timing": {"mode": tmode, "within_minutes": within, "scheduled_at": iso(sched)},
            "customer_name": first_name(cname),
        }
        for (oid, rid, ostatus, source, dist, exp, created, rstatus, desc, pickup, drop, mode, price,
             tmode, within, sched, cname) in rows
    ]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def accept_offer(account: AccountContext, offer_id: int) -> dict:
    """Atomic first-acceptance-wins: the request row lock serializes competing partners."""
    lost = False
    request_id = None
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            found = conn.execute(
                "SELECT request_id FROM delivery_offers WHERE id = %s AND partner_id = %s",
                (offer_id, account.user_id),
            ).fetchone()
            if found is None:
                raise DeliveryError("offer_not_found", 404)
            request_id = found[0]
            request = _load(conn, request_id, lock=True)
            offer_status = conn.execute(
                "SELECT status FROM delivery_offers WHERE id = %s FOR UPDATE", (offer_id,)
            ).fetchone()[0]
            if request["status"] != "open" or offer_status != "pending":
                if offer_status == "pending":
                    conn.execute(
                        "UPDATE delivery_offers SET status = 'closed', responded_at = NOW() WHERE id = %s", (offer_id,)
                    )
                lost = True
            else:
                online = conn.execute(
                    "SELECT 1 FROM partner_availability WHERE user_id = %s AND status = 'online'",
                    (account.user_id,),
                ).fetchone()
                if online is None:
                    raise DeliveryError("partner_not_online", 409)
                busy = conn.execute(
                    "SELECT 1 FROM delivery_requests WHERE partner_id = %s AND status = ANY(%s)",
                    (account.user_id, list(ACTIVE_JOB_STATUSES)),
                ).fetchone()
                if busy:
                    raise DeliveryError("partner_busy", 409)
                try:
                    conn.execute(
                        """UPDATE delivery_requests SET status = 'reserved', partner_id = %s,
                               reserved_at = NOW(), reservation_expires_at = NOW() + make_interval(mins => %s),
                               current_price = initial_price, last_proposed_by = 'customer',
                               negotiation_rounds = 0, updated_at = NOW()
                           WHERE id = %s AND status = 'open'""",
                        (account.user_id, reservation_minutes(), request_id),
                    )
                except pg_errors.UniqueViolation as exc:
                    raise DeliveryError("partner_busy", 409) from exc
                conn.execute(
                    "UPDATE delivery_offers SET status = 'accepted', responded_at = NOW() WHERE id = %s", (offer_id,)
                )
                conn.execute(
                    "UPDATE delivery_offers SET status = 'closed', responded_at = NOW() WHERE request_id = %s AND id <> %s AND status = 'pending'",
                    (request_id, offer_id),
                )
                conn.execute(
                    "INSERT INTO price_negotiations (request_id, proposer_user_id, proposer_role, amount) VALUES (%s, %s, 'customer', %s)",
                    (request_id, request["customer_id"], request["initial_price"]),
                )
                record_event(conn, request_id, account.user_id, "offer_accepted", {"amount": money(request["initial_price"])})
                notify(conn, request["customer_id"], request_id, "offer_accepted", "A partner accepted",
                       f"A partner accepted request #{request_id}. Review the price and confirm.")
    if lost:
        raise DeliveryError("request_no_longer_available", 409)
    return get_delivery(account, request_id)


def decline_offer(account: AccountContext, offer_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            row = conn.execute(
                """UPDATE delivery_offers SET status = 'declined', responded_at = NOW()
                   WHERE id = %s AND partner_id = %s AND status = 'pending' RETURNING request_id""",
                (offer_id, account.user_id),
            ).fetchone()
            if row is None:
                exists = conn.execute(
                    "SELECT 1 FROM delivery_offers WHERE id = %s AND partner_id = %s", (offer_id, account.user_id)
                ).fetchone()
                raise DeliveryError("offer_not_available" if exists else "offer_not_found", 409 if exists else 404)
            record_event(conn, row[0], account.user_id, "offer_declined")
    return {"offer_id": offer_id, "status": "declined"}


def list_partner_deliveries(account: AccountContext, status, limit, offset) -> dict:
    limit, offset = _page(limit, offset)
    params: list = [account.user_id]
    clause = _status_clause("partner_id = %s", params, status)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        total = conn.execute(f"SELECT COUNT(*) FROM delivery_requests WHERE {clause}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT {REQUEST_COLUMNS} FROM delivery_requests WHERE {clause} ORDER BY created_at DESC, id DESC LIMIT %s OFFSET %s",
            params + [limit, offset],
        ).fetchall()
    return {"items": [_summary(_row(r), "partner") for r in rows], "total": total, "limit": limit, "offset": offset}


# --------------------------------------------------------------------------- negotiation
def _require_party(request: dict, account: AccountContext) -> str:
    role = _party_role(request, account.user_id)
    if role is None:
        raise DeliveryError("request_not_found", 404)
    return role


def propose_price(account: AccountContext, request_id: int, data: object) -> dict:
    amount = parse_price(data.get("amount") if isinstance(data, dict) else None)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            role = _require_party(request, account)
            if request["status"] != "reserved":
                raise DeliveryError("price_locked_or_unavailable", 409)
            if request["pricing_mode"] == "fixed":
                raise DeliveryError("fixed_price_no_counteroffer", 409)
            if request["last_proposed_by"] == role:
                raise DeliveryError("not_your_turn", 409)
            if request["negotiation_rounds"] >= negotiation_max_rounds():
                raise DeliveryError("negotiation_limit_reached", 409)
            conn.execute(
                """UPDATE delivery_requests SET current_price = %s, last_proposed_by = %s,
                       negotiation_rounds = negotiation_rounds + 1, updated_at = NOW() WHERE id = %s""",
                (amount, role, request_id),
            )
            conn.execute(
                "INSERT INTO price_negotiations (request_id, proposer_user_id, proposer_role, amount) VALUES (%s, %s, %s, %s)",
                (request_id, account.user_id, role, amount),
            )
            record_event(conn, request_id, account.user_id, "price_proposed", {"amount": money(amount), "role": role})
            other = request["partner_id"] if role == "customer" else request["customer_id"]
            notify(conn, other, request_id, "price_proposed", "New price proposal",
                   f"Rs {money(amount)} proposed for request #{request_id}.")
    return get_delivery(account, request_id)


def confirm_price(account: AccountContext, request_id: int) -> dict:
    """The party that did not make the latest proposal accepts it: price and details lock."""
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            role = _require_party(request, account)
            if request["status"] != "reserved":
                raise DeliveryError("price_locked_or_unavailable", 409)
            if request["last_proposed_by"] == role:
                raise DeliveryError("not_your_turn", 409)
            pickup_code = f"{secrets.randbelow(10**6):06d}"
            delivery_code = f"{secrets.randbelow(10**6):06d}"
            conn.execute(
                """UPDATE delivery_requests SET status = 'confirmed', agreed_price = current_price,
                       confirmed_at = NOW(), reservation_expires_at = NULL, pickup_code = %s,
                       delivery_code = %s, code_attempts = 0, updated_at = NOW() WHERE id = %s""",
                (pickup_code, delivery_code, request_id),
            )
            record_event(conn, request_id, account.user_id, "delivery_confirmed",
                         {"amount": money(request["current_price"]), "role": role})
            other = request["partner_id"] if role == "customer" else request["customer_id"]
            notify(conn, other, request_id, "delivery_confirmed", "Delivery confirmed",
                   f"Request #{request_id} is confirmed at Rs {money(request['current_price'])}.")
    return get_delivery(account, request_id)


def withdraw_partner(account: AccountContext, request_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            if request["partner_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            _reopen(conn, request_id, account.user_id, "withdrawn")
            record_event(conn, request_id, account.user_id, "partner_withdrew", {"role": "partner"})
            notify(conn, request["customer_id"], request_id, "partner_withdrew", "Partner withdrew",
                   f"The partner withdrew from request #{request_id}. It is open again.")
    return {"request_id": request_id, "released": True}


# --------------------------------------------------------------------------- execution
def _verify_code(conn, request: dict, field: str, supplied) -> bool:
    """Compare a handover code; failed attempts persist (caller commits) and are capped."""
    if request["code_attempts"] >= MAX_CODE_ATTEMPTS:
        raise DeliveryError("too_many_code_attempts", 429)
    valid = (isinstance(supplied, str) and len(supplied) == 6 and supplied.isdigit()
             and hmac.compare_digest(supplied, request[field]))
    if not valid:
        conn.execute("UPDATE delivery_requests SET code_attempts = code_attempts + 1 WHERE id = %s", (request["id"],))
    return valid


def _partner_step(account: AccountContext, request_id: int, expected: str, code_field: str | None,
                  data: object, apply):
    failed = False
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = _load(conn, request_id, lock=True)
            if request["partner_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != expected:
                raise DeliveryError("invalid_state_transition", 409)
            if code_field is not None:
                code = data.get("code") if isinstance(data, dict) else None
                failed = not _verify_code(conn, request, code_field, code)
            if not failed:
                apply(conn, request)
    if failed:
        # The wrong-attempt counter was committed above; report after leaving the transaction.
        raise DeliveryError("invalid_code", 400)
    return get_delivery(account, request_id)


def mark_picked_up(account: AccountContext, request_id: int, data: object) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'picked_up', picked_up_at = NOW(), code_attempts = 0, updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "picked_up")
        notify(conn, request["customer_id"], request["id"], "picked_up", "Item picked up",
               f"Your item for request #{request['id']} has been picked up.")
    return _partner_step(account, request_id, "confirmed", "pickup_code", data, apply)


def complete_delivery(account: AccountContext, request_id: int, data: object) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "completed")
        notify(conn, request["customer_id"], request["id"], "completed", "Delivery completed",
               f"Request #{request['id']} was delivered.")
    return _partner_step(account, request_id, "picked_up", "delivery_code", data, apply)


def report_failure(account: AccountContext, request_id: int, data: object) -> dict:
    reason = clean_text(data.get("reason") if isinstance(data, dict) else None,
                        min_len=3, max_len=500, code="invalid_reason")

    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'failed', failure_reason = %s, updated_at = NOW() WHERE id = %s",
            (reason, request["id"]),
        )
        record_event(conn, request["id"], account.user_id, "delivery_failed", {"reason": reason})
        notify(conn, request["customer_id"], request["id"], "delivery_failed", "Delivery failed",
               f"The partner reported a failed delivery for request #{request['id']}: {reason[:150]}")
    return _partner_step(account, request_id, "picked_up", None, data, apply)
