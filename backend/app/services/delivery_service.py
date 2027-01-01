"""Request lifecycle shared by every request type, plus the pickup-drop (instant) flow:
creation, matching, atomic acceptance, price negotiation, mutual confirmation and
delivery execution. Quote-mode specifics live in `service_request_service`.

Every state change is validated and persisted here; the frontend never decides
assignment, price agreement or request status. Lazy expiry (`sweep`) runs at the
start of each operation so no background scheduler is required.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from psycopg2 import errors as pg_errors

from app.services import catalog_service
from app.services.authorization import AccountContext
from app.services.delivery_common import (
    ACTIVE_JOB_STATUSES,
    ENGAGED_STATUSES,
    LIVE_RESPONSE_STATUSES,
    MAX_LIVE_RESPONSES,
    DeliveryError,
    clean_text,
    first_name,
    haversine,
    iso,
    location_fresh_minutes,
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
from app.utils.upload_storage import (
    PrivateStorageError,
    delete_private_file,
    read_private_file,
    save_private_file,
)
from app.utils.upload_validation import validate_request_attachment

MAX_SELECTED_PARTNERS = 5
MAX_BROADCAST_PARTNERS = 10
MAX_ACTIVE_REQUESTS = 5
MAX_CODE_ATTEMPTS = 10
LIST_PAGE_MAX = 50
MAX_REQUEST_ATTACHMENTS = 5
REQUEST_ATTACHMENT_EDITABLE_STATUSES = ("open", "reserved")
ALL_STATUSES = ("open", "reserved", "confirmed", "picked_up", "in_progress", "completion_submitted",
                "completed", "cancelled", "expired", "failed")
CUSTOMER_ACTIVE_STATUSES = ("open",) + ENGAGED_STATUSES

REQUEST_COLUMNS = (
    "id, customer_id, partner_id, category_id, engagement_mode, location_model, title, details, "
    "product_description, product_notes, pickup_address, "
    "pickup_latitude, pickup_longitude, drop_address, drop_latitude, drop_longitude, "
    "work_address, work_locality, work_latitude, work_longitude, "
    "timing_mode, within_minutes, scheduled_at, pricing_mode, initial_price, current_price, "
    "agreed_price, last_proposed_by, negotiation_rounds, assignment_mode, broadcast_radius_km, "
    "service_key, service_name, "
    "status, expires_at, "
    "reserved_at, reservation_expires_at, confirmed_at, picked_up_at, started_at, completion_submitted_at, "
    "completion_note, completed_at, cancelled_at, "
    "cancel_reason, failure_reason, pickup_code, delivery_code, code_attempts, created_at, updated_at"
)
_COLUMN_NAMES = [name.strip() for name in REQUEST_COLUMNS.split(",")]


def _row(db_row) -> dict | None:
    return None if db_row is None else dict(zip(_COLUMN_NAMES, db_row))


def load(conn, request_id: int, *, lock: bool = False) -> dict:
    row = conn.execute(
        f"SELECT {REQUEST_COLUMNS} FROM delivery_requests WHERE id = %s" + (" FOR UPDATE" if lock else ""),
        (request_id,),
    ).fetchone()
    if row is None:
        raise DeliveryError("request_not_found", 404)
    return _row(row)


_load = load


def _offer_ttl(timing_mode: str) -> timedelta:
    return timedelta(hours=24) if timing_mode == "scheduled" else timedelta(minutes=offer_expiry_minutes())


def parse_reason(data: object, *, required: bool) -> str | None:
    """Reason for leaving/cancelling; required once terms are agreed (status confirmed)."""
    value = data.get("reason") if isinstance(data, dict) else None
    if required and (value is None or (isinstance(value, str) and not value.strip())):
        raise DeliveryError("reason_required", 400)
    return clean_text(value, max_len=500, code="invalid_reason", required=False)


# --------------------------------------------------------------------------- expiry
def reopen(conn, request_id: int, released_partner_id: int | None, released_offer_status: str) -> str:
    """Return a reserved/confirmed request to the open pool and revive other responses.

    Broadcast requests revive closed offers as new pending offers (first acceptance wins again);
    requests sent to chosen Partners revive Partners who had accepted as `interested` so the
    Customer can confirm another one.
    """
    status, mode, assignment = conn.execute(
        """UPDATE delivery_requests SET
               status = CASE WHEN expires_at <= NOW() THEN 'expired' ELSE 'open' END,
               partner_id = NULL, reserved_at = NULL, reservation_expires_at = NULL,
               confirmed_at = NULL, agreed_price = NULL, pickup_code = NULL, delivery_code = NULL,
               code_attempts = 0, current_price = initial_price, last_proposed_by = 'customer',
               negotiation_rounds = 0, updated_at = NOW()
           WHERE id = %s RETURNING status, engagement_mode, assignment_mode""",
        (request_id,),
    ).fetchone()
    conn.execute(
        "UPDATE service_agreements SET status = 'void' WHERE request_id = %s AND status IN ('proposed', 'accepted')",
        (request_id,),
    )
    if released_partner_id is not None:
        conn.execute(
            "UPDATE delivery_offers SET status = %s, responded_at = NOW() WHERE request_id = %s AND partner_id = %s",
            (released_offer_status, request_id, released_partner_id),
        )
    if status != "open":
        conn.execute(
            """UPDATE delivery_offers SET status = 'expired'
               WHERE request_id = %s AND status IN ('closed', 'pending', 'interested', 'standby')""",
            (request_id,),
        )
    elif assignment == "open":
        conn.execute(
            """UPDATE delivery_offers SET status = 'pending', responded_at = NULL,
                   expires_at = NOW() + make_interval(mins => %s)
               WHERE request_id = %s AND status = 'closed'""",
            (offer_expiry_minutes(), request_id),
        )
    else:
        expiry = "r.expires_at" if mode == "quote" else "LEAST(r.expires_at, NOW() + make_interval(mins => %s))"
        params = (request_id,) if mode == "quote" else (offer_expiry_minutes(), request_id)
        conn.execute(
            f"""UPDATE delivery_offers o SET
                   status = CASE WHEN o.interested_at IS NOT NULL THEN 'interested' ELSE 'pending' END,
                   responded_at = NULL, expires_at = {expiry}
               FROM delivery_requests r
               WHERE r.id = o.request_id AND o.request_id = %s AND o.status IN ('standby', 'closed')""",
            params,
        )
    return status


_reopen = reopen


def sweep(conn) -> None:
    expired = conn.execute(
        """UPDATE delivery_requests SET status = 'expired', updated_at = NOW()
           WHERE status = 'open' AND expires_at <= NOW() RETURNING id, customer_id"""
    ).fetchall()
    for request_id, customer_id in expired:
        conn.execute(
            """UPDATE delivery_offers SET status = 'expired', responded_at = NOW()
               WHERE request_id = %s AND status IN ('pending', 'interested', 'standby')""",
            (request_id,),
        )
        record_event(conn, request_id, None, "request_expired")
        notify(conn, customer_id, request_id, "request_expired", "Request expired",
               f"Request #{request_id} expired before a partner was confirmed.")
    conn.execute("UPDATE delivery_offers SET status = 'expired' WHERE status = 'pending' AND expires_at <= NOW()")
    lapsed = conn.execute(
        """SELECT id, customer_id, partner_id FROM delivery_requests
           WHERE status = 'reserved' AND reservation_expires_at <= NOW() FOR UPDATE SKIP LOCKED"""
    ).fetchall()
    for request_id, customer_id, partner_id in lapsed:
        status = reopen(conn, request_id, partner_id, "expired")
        record_event(conn, request_id, None, "reservation_expired")
        notify(conn, customer_id, request_id, "reservation_expired", "Agreement window expired",
               f"No agreement was reached on request #{request_id} in time. It is {status} again.")
        notify(conn, partner_id, request_id, "reservation_expired", "Agreement window expired",
               f"Your connection to request #{request_id} lapsed without mutual agreement.")


# --------------------------------------------------------------------------- serialization
def _party_role(request: dict, user_id: int) -> str | None:
    if request["customer_id"] == user_id:
        return "customer"
    if request["partner_id"] == user_id:
        return "partner"
    return None


def _term_actions(request: dict, role: str, pending_role: str | None) -> list[str]:
    if request["status"] not in ("reserved", "confirmed", "in_progress"):
        return []
    actions = []
    if pending_role is not None and pending_role != role:
        actions.append("accept_terms")
    if (pending_role is None or pending_role != role) and request["negotiation_rounds"] < negotiation_max_rounds():
        actions.append("propose_terms")
    return actions


def _allowed_actions(request: dict, role: str, ctx: dict | None = None) -> list[str]:
    ctx = ctx or {}
    status, mode = request["status"], request["pricing_mode"]
    has_review = ctx.get("has_review", False)
    actions: list[str] = []
    connected_history = request["partner_id"] is not None and status in ENGAGED_STATUSES + ("completed", "failed")
    quote = request["engagement_mode"] == "quote"
    chat_statuses = ENGAGED_STATUSES if quote else ACTIVE_JOB_STATUSES
    if status in chat_statuses or (role == "customer" and status == "open" and ctx.get("has_threads")):
        actions.append("send_message")
    if role == "customer":
        if status == "open":
            if ctx.get("can_send_more"):
                actions.append("send_to_partners")
            if (request["location_model"] == "route" and request["assignment_mode"] in (None, "open")
                    and request["service_key"] is None):
                actions.append("broadcast")
            if ctx.get("has_interested"):
                actions.append("select_partner")
        if status in ("open", "reserved", "confirmed"):
            actions.append("cancel")
        if status in ("reserved", "confirmed"):
            actions.append("release_partner")
        if status == "completed" and not has_review:
            actions.append("review")
    elif status in ("reserved", "confirmed"):
        actions.append("withdraw")
    if quote:
        if role == "customer" and status == "completion_submitted":
            actions += ["confirm_completion", "report_issue"]
        if role == "partner":
            if status == "confirmed":
                actions.append("start_work")
            if status == "in_progress":
                actions += ["post_progress", "submit_completion"]
        actions += _term_actions(request, role, ctx.get("pending_role"))
    else:
        last, rounds = request["last_proposed_by"], request["negotiation_rounds"]
        if status == "reserved" and last != role:
            actions.append("confirm_price")
            if mode == "negotiable" and rounds < negotiation_max_rounds():
                actions.append("propose_price")
        if role == "partner":
            if status == "confirmed":
                actions.append("verify_pickup")
            if status == "picked_up":
                actions += ["complete", "report_failure"]
    if connected_history:
        actions.append("report_problem")
    return actions


def _timing(request: dict) -> dict:
    return {
        "mode": request["timing_mode"],
        "within_minutes": request["within_minutes"],
        "scheduled_at": iso(request["scheduled_at"]),
    }


def send_limits(request: dict, live: int) -> dict:
    """How many more chosen Partners the Customer may send to (D1: one at a time, or up to five)."""
    if request["service_key"] is not None:
        return {"mode": "service", "live": live, "max": None, "remaining": 0}
    assignment = request["assignment_mode"]
    if assignment == "single":
        return {"mode": "single", "live": live, "max": 1, "remaining": max(0, 1 - live)}
    if assignment == "selected":
        return {"mode": "multiple", "live": live, "max": MAX_SELECTED_PARTNERS,
                "remaining": max(0, MAX_SELECTED_PARTNERS - live)}
    if assignment == "open":
        return {"mode": "broadcast", "live": live, "max": None, "remaining": 0}
    return {"mode": None, "live": live, "max": MAX_SELECTED_PARTNERS, "remaining": MAX_SELECTED_PARTNERS}


def live_offer_count(conn, request_id: int) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM delivery_offers WHERE request_id = %s AND status IN ('pending', 'interested', 'standby')",
        (request_id,),
    ).fetchone()[0]


def _agreement_row(row) -> dict:
    (aid, version, role, price, scope, start_at, completion, materials, terms, status, accepted_at, created) = row
    return {
        "id": aid, "version": version, "proposer_role": role, "price": money(price), "scope": scope,
        "start_at": iso(start_at), "expected_completion_date": None if completion is None else completion.isoformat(),
        "materials": materials, "extra_terms": terms, "status": status,
        "accepted_at": iso(accepted_at), "created_at": iso(created),
    }


def _agreement(conn, request: dict) -> dict | None:
    if request["engagement_mode"] != "quote" or request["partner_id"] is None or request["reserved_at"] is None:
        return None
    rows = conn.execute(
        """SELECT id, version, proposer_role, price, scope, start_at, expected_completion_date, materials,
                  extra_terms, status, accepted_at, created_at
           FROM service_agreements
           WHERE request_id = %s AND partner_id = %s AND created_at >= %s ORDER BY version""",
        (request["id"], request["partner_id"], request["reserved_at"]),
    ).fetchall()
    history = [_agreement_row(r) for r in rows]
    return {
        "current": next((a for a in history if a["status"] == "accepted"), None),
        "pending": next((a for a in history if a["status"] == "proposed"), None),
        "history": history,
        "rounds_used": request["negotiation_rounds"],
        "max_rounds": negotiation_max_rounds(),
    }


def _review(conn, request_id: int) -> dict | None:
    row = conn.execute(
        "SELECT rating, comment, created_at FROM service_reviews WHERE request_id = %s", (request_id,)
    ).fetchone()
    return None if row is None else {"rating": row[0], "comment": row[1], "created_at": iso(row[2])}


def _serialize(conn, request: dict, role: str) -> dict:
    counterpart = None
    other_id = request["partner_id"] if role == "customer" else request["customer_id"]
    if other_id is not None:
        row = conn.execute("SELECT full_name FROM users WHERE id = %s", (other_id,)).fetchone()
        counterpart = {"id": other_id, "name": row[0] if row else "User"}
    service_mode = catalog_service.mode_for(request["location_model"])
    agreement = _agreement(conn, request)
    review = _review(conn, request["id"])
    payload = {
        "id": request["id"],
        "status": request["status"],
        "viewer_role": role,
        "service_mode": service_mode,
        "service_label": catalog_service.SERVICE_MODE_LABELS[service_mode],
        "service_key": request["service_key"],
        "service_name": request["service_name"],
        "engagement_mode": request["engagement_mode"],
        "location_model": request["location_model"],
        "title": request["title"],
        "details": request["details"],
        "work_locality": request["work_locality"],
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
        "started_at": iso(request["started_at"]),
        "completion_submitted_at": iso(request["completion_submitted_at"]),
        "completion_note": request["completion_note"],
        "completed_at": iso(request["completed_at"]),
        "cancelled_at": iso(request["cancelled_at"]),
        "cancel_reason": request["cancel_reason"],
        "failure_reason": request["failure_reason"],
        "created_at": iso(request["created_at"]),
        "updated_at": iso(request["updated_at"]),
        "counterpart": counterpart,
        "agreement": agreement,
        "review": review,
        "attachments": request_attachments(conn, request["id"]),
    }
    show_location = role == "customer" or request["status"] in ENGAGED_STATUSES + ("completed", "failed")
    if show_location:
        if request["location_model"] == "route":
            payload["pickup_latitude"] = request["pickup_latitude"]
            payload["pickup_longitude"] = request["pickup_longitude"]
            payload["drop_latitude"] = request["drop_latitude"]
            payload["drop_longitude"] = request["drop_longitude"]
        else:
            payload["work_address"] = request["work_address"]
            payload["work_latitude"] = request["work_latitude"]
            payload["work_longitude"] = request["work_longitude"]
    ctx = {"has_review": review is not None,
           "pending_role": agreement["pending"]["proposer_role"] if agreement and agreement["pending"] else None}
    if role == "customer":
        if request["status"] in ("confirmed", "picked_up", "completed") and request["engagement_mode"] == "instant":
            # Handover codes are shown to the Customer only and given to the Partner in person.
            payload["pickup_code"] = request["pickup_code"]
            payload["delivery_code"] = request["delivery_code"]
        offers = conn.execute(
            """SELECT o.id, o.partner_id, u.full_name, o.status, o.source, o.distance_km, o.expires_at,
                      o.quote_amount, o.message, o.interested_at
               FROM delivery_offers o JOIN users u ON u.id = o.partner_id
               WHERE o.request_id = %s ORDER BY o.interested_at NULLS LAST, o.id""",
            (request["id"],),
        ).fetchall()
        card_ids = [o[1] for o in offers] + ([request["partner_id"]] if request["partner_id"] else [])
        cards = catalog_service.partner_cards(conn, list(dict.fromkeys(card_ids)))
        payload["partner_service"] = cards.get(request["partner_id"]) if request["partner_id"] else None
        payload["offers"] = [
            {"id": oid, "partner_id": pid, "partner_name": first_name(name), "status": status,
             "source": source, "distance_km": None if dist is None else float(dist), "expires_at": iso(exp),
             "quote_amount": money(quote), "message": message, "interested_at": iso(interested),
             "partner": cards.get(pid)}
            for oid, pid, name, status, source, dist, exp, quote, message, interested in offers
        ]
        ctx["has_interested"] = any(o["status"] in ("interested", "pending") for o in payload["offers"])
        ctx["has_threads"] = any(o["status"] in ("interested", "standby") for o in payload["offers"])
        live = sum(1 for o in payload["offers"] if o["status"] in ("pending", "interested", "standby"))
        payload["send_limits"] = send_limits(request, live)
        ctx["can_send_more"] = (
            request["service_key"] is None and request["assignment_mode"] != "open"
            and payload["send_limits"]["remaining"] > 0
        )
    payload["allowed_actions"] = _allowed_actions(request, role, ctx)
    if request["status"] == "confirmed":
        payload["action_requirements"] = {
            action: "reason_required" for action in ("release_partner", "cancel", "withdraw")
            if action in payload["allowed_actions"]
        }
    else:
        payload["action_requirements"] = {}
    return payload


def _summaries(conn, rows, role: str) -> list[dict]:
    items = []
    for request in (_row(r) for r in rows):
        service_mode = catalog_service.mode_for(request["location_model"])
        items.append({
            "id": request["id"], "status": request["status"], "viewer_role": role,
            "service_mode": service_mode, "service_label": catalog_service.SERVICE_MODE_LABELS[service_mode],
            "service_key": request["service_key"], "service_name": request["service_name"],
            "engagement_mode": request["engagement_mode"], "title": request["title"],
            "work_locality": request["work_locality"],
            "product_description": request["product_description"],
            "pickup_address": request["pickup_address"], "drop_address": request["drop_address"],
            "pricing_mode": request["pricing_mode"], "initial_price": money(request["initial_price"]),
            "current_price": money(request["current_price"]), "agreed_price": money(request["agreed_price"]),
            "timing": _timing(request), "created_at": iso(request["created_at"]),
            "updated_at": iso(request["updated_at"]),
        })
    return items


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
        params.append(list(CUSTOMER_ACTIVE_STATUSES))
        return column_clause + " AND status = ANY(%s)"
    if status in ALL_STATUSES:
        params.append(status)
        return column_clause + " AND status = %s"
    raise DeliveryError("invalid_status_filter", 400)


def _public_details(details: dict) -> dict:
    # Events are visible to both parties; keep only non-sensitive keys.
    allowed = {"amount", "reason", "offers_sent", "assignment_mode", "role", "note", "version", "rating",
               "service_name"}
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


def id_list(value, code: str = "invalid_partner_selection") -> list[int]:
    if (not isinstance(value, list) or not 1 <= len(value) <= MAX_SELECTED_PARTNERS
            or any(isinstance(i, bool) or not isinstance(i, int) for i in value)):
        raise DeliveryError(code, 400)
    return list(dict.fromkeys(value))


_id_list = id_list


def insert_offer(conn, request: dict, partner_id: int, source: str, distance_km: float) -> bool:
    """Create (or revive an expired) offer for one Partner; returns True when a new pending offer exists."""
    quote = request["engagement_mode"] == "quote"
    expiry = "%s" if quote else "LEAST(%s, NOW() + %s)"
    expiry_params = [request["expires_at"]] if quote else [request["expires_at"], _offer_ttl(request["timing_mode"])]
    row = conn.execute(
        f"""INSERT INTO delivery_offers (request_id, partner_id, source, distance_km, expires_at, partner_service_id)
            VALUES (%s, %s, %s, %s, {expiry}, (SELECT id FROM partner_services WHERE partner_id = %s))
            ON CONFLICT (request_id, partner_id) DO UPDATE SET
                status = 'pending', source = EXCLUDED.source, distance_km = EXCLUDED.distance_km,
                expires_at = EXCLUDED.expires_at, responded_at = NULL, quote_amount = NULL,
                message = NULL, interested_at = NULL, partner_service_id = EXCLUDED.partner_service_id
            WHERE delivery_offers.status = 'expired'
            RETURNING id""",
        [request["id"], partner_id, source, round(distance_km, 2), *expiry_params, partner_id],
    ).fetchone()
    if row is None:
        return False
    if request["location_model"] == "route":
        title = "New delivery request"
        body = f"{request['product_description'][:120]} - Rs {money(request['initial_price'])}"
    else:
        budget = f" - budget Rs {money(request['initial_price'])}" if request["initial_price"] is not None else ""
        title, body = "New work request", f"{(request['title'] or '')[:120]}{budget}"
    notify(conn, partner_id, request["id"], "new_offer", title, body)
    return True


def request_words(request: dict) -> list[str]:
    if request["location_model"] == "route":
        return catalog_service.request_terms(request["product_description"], request["product_notes"])
    return catalog_service.request_terms(request["title"], request["details"])


def request_point(request: dict) -> tuple[float, float]:
    if request["location_model"] == "route":
        return request["pickup_latitude"], request["pickup_longitude"]
    return request["work_latitude"], request["work_longitude"]


SEND_MODES = {"single": "single", "multiple": "selected", "broadcast": "open"}


def auto_send_service_offers(conn, account: AccountContext, request: dict) -> int:
    """Send a service-linked request to every currently eligible Partner offering that service."""
    service_key = request["service_key"]
    route = request["location_model"] == "route"
    target = "open" if route else "selected"
    if request["assignment_mode"] is None:
        conn.execute("UPDATE delivery_requests SET assignment_mode = %s, updated_at = NOW() WHERE id = %s",
                     (target, request["id"]))
        request["assignment_mode"] = target
    lat, lon = request_point(request)
    rows = catalog_service.find_matching_partners(
        conn, location_model=request["location_model"], words=request_words(request), lat=lat, lon=lon,
        radius_km=request["broadcast_radius_km"], limit=None, exclude_customer_id=account.user_id,
        exclude_request_id=request["id"], require_relevance=False, service_key=service_key,
    )
    sent = sum(1 for row in rows if insert_offer(conn, request, row["partner_id"], "service", row["distance_km"]))
    record_event(conn, request["id"], account.user_id, "offers_sent",
                 {"offers_sent": sent, "assignment_mode": target, "service_name": request["service_name"]})
    return sent


def send_in_transaction(conn, account: AccountContext, request: dict, mode, partner_ids, radius_raw) -> int:
    """D1/D2: send to one chosen Partner, up to five chosen Partners, or broadcast (pickup-drop only)."""
    if request["status"] != "open":
        raise DeliveryError("request_not_open", 409)
    if request["service_key"] is not None:
        raise DeliveryError("service_auto_send_only", 409)
    if mode not in SEND_MODES:
        raise DeliveryError("invalid_send_mode", 400)
    target = SEND_MODES[mode]
    if request["assignment_mode"] not in (None, target):
        raise DeliveryError("send_mode_locked", 409)
    route = request["location_model"] == "route"
    lat, lon = request_point(request)
    words = request_words(request)
    if mode == "broadcast":
        if not route:
            raise DeliveryError("broadcast_not_available", 409)
        radius = catalog_service.parse_radius(radius_raw, default=request["broadcast_radius_km"])
        conn.execute(
            "UPDATE delivery_requests SET broadcast_radius_km = %s, updated_at = NOW() WHERE id = %s",
            (radius, request["id"]),
        )
        rows = catalog_service.find_matching_partners(
            conn, location_model="route", words=words, lat=lat, lon=lon, radius_km=radius,
            limit=MAX_BROADCAST_PARTNERS, exclude_customer_id=account.user_id,
        )
        source = "broadcast"
    else:
        ids = id_list(partner_ids)
        live = live_offer_count(conn, request["id"])
        if mode == "single" and len(ids) != 1:
            raise DeliveryError("invalid_partner_selection", 400)
        if mode == "single" and live > 0:
            raise DeliveryError("live_offer_exists", 409)
        if mode == "multiple" and live + len(ids) > MAX_SELECTED_PARTNERS:
            raise DeliveryError("too_many_partners", 409)
        rows = catalog_service.find_matching_partners(
            conn, location_model=request["location_model"], words=words, lat=lat, lon=lon,
            radius_km=catalog_service.MAX_RADIUS_KM, only_ids=ids, exclude_customer_id=account.user_id,
            exclude_request_id=request["id"],
        )
        if len(rows) != len(ids):
            raise DeliveryError("partner_not_available", 409)
        source = "selected"
    if request["assignment_mode"] is None:
        conn.execute("UPDATE delivery_requests SET assignment_mode = %s, updated_at = NOW() WHERE id = %s",
                     (target, request["id"]))
        request["assignment_mode"] = target
    sent = sum(1 for row in rows if insert_offer(conn, request, row["partner_id"], source, row["distance_km"]))
    record_event(conn, request["id"], account.user_id, "offers_sent", {"offers_sent": sent, "assignment_mode": target})
    return sent


def match_open_requests_for_partner(conn, partner_id: int, latitude: float, longitude: float) -> int:
    """Offer nearby open instant broadcast requests to a Partner who just became available."""
    busy = conn.execute(
        "SELECT 1 FROM delivery_requests WHERE partner_id = %s AND engagement_mode = 'instant' AND status = ANY(%s) LIMIT 1",
        (partner_id, list(ACTIVE_JOB_STATUSES)),
    ).fetchone()
    if busy is not None:
        return 0
    distance = haversine("%(lat)s", "%(lon)s", "r.pickup_latitude", "r.pickup_longitude")
    rows = conn.execute(
        f"""SELECT r.id, r.timing_mode, r.expires_at, r.product_description,
                   r.initial_price, {distance} AS distance_km, r.service_key
            FROM delivery_requests r
            JOIN partner_services ps ON ps.partner_id = %(partner)s AND ps.service_mode = 'pickup_drop'
                 AND ps.approval_status = 'approved' AND ps.accepting_work AND ps.is_active
                 AND (r.service_key IS NULL OR r.service_key = ps.service_key)
            WHERE r.location_model = 'route'
              AND r.assignment_mode = 'open'
              AND r.status = 'open'
              AND r.expires_at > NOW()
              AND r.customer_id <> %(partner)s
              AND {distance} <= LEAST(r.broadcast_radius_km, ps.service_radius_km)
              AND NOT EXISTS (
                  SELECT 1 FROM delivery_offers o
                  WHERE o.request_id = r.id AND o.partner_id = %(partner)s
                    AND o.status <> 'expired'
              )
              AND (SELECT COUNT(*) FROM delivery_offers o2
                   WHERE o2.request_id = r.id AND o2.status = ANY(%(live)s)) < %(limit)s
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT %(limit)s""",
        {"lat": latitude, "lon": longitude, "partner": partner_id, "limit": MAX_LIVE_RESPONSES,
         "live": list(LIVE_RESPONSE_STATUSES)},
    ).fetchall()
    sent = 0
    for request_id, timing_mode, expires_at, description, price, distance_km, service_key in rows:
        source = "service" if service_key is not None else "broadcast"
        inserted = conn.execute(
            """INSERT INTO delivery_offers (request_id, partner_id, source, distance_km, expires_at, partner_service_id)
               VALUES (%s, %s, %s, %s, LEAST(%s, NOW() + %s),
                       (SELECT id FROM partner_services WHERE partner_id = %s))
               ON CONFLICT (request_id, partner_id) DO UPDATE SET
                   status = 'pending', source = EXCLUDED.source,
                   distance_km = EXCLUDED.distance_km, expires_at = EXCLUDED.expires_at,
                   responded_at = NULL
               WHERE delivery_offers.status = 'expired'
               RETURNING id""",
            (request_id, partner_id, source, round(float(distance_km), 2), expires_at,
             _offer_ttl(timing_mode), partner_id),
        ).fetchone()
        if inserted is None:
            continue
        sent += 1
        notify(conn, partner_id, request_id, "new_offer", "New delivery offer",
               f"{description[:120]} - Rs {money(price)}")
        record_event(conn, request_id, None, "offers_sent", {"offers_sent": 1})
    return sent


def lock_customer_and_check_limit(conn, customer_id: int) -> None:
    conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (customer_id,)).fetchone()
    active = conn.execute(
        "SELECT COUNT(*) FROM delivery_requests WHERE customer_id = %s AND status = ANY(%s)",
        (customer_id, list(CUSTOMER_ACTIVE_STATUSES)),
    ).fetchone()[0]
    if active >= MAX_ACTIVE_REQUESTS:
        raise DeliveryError("too_many_active_requests", 409)


def create_request(account: AccountContext, data: object) -> dict:
    if not isinstance(data, dict):
        raise DeliveryError("invalid_request_data", 400)
    if data.get("service_mode") == "on_site":
        from app.services import service_request_service

        return service_request_service.create_quote_request(account, data)
    if data.get("service_mode") not in (None, "pickup_drop"):
        raise DeliveryError("invalid_service_mode", 400)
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
    service_key = catalog_service.parse_service_key(data.get("service_key"))
    if service_key is not None:
        if data.get("assignment_mode") not in (None, "") or data.get("partner_ids") not in (None, []):
            raise DeliveryError("service_auto_send_only", 409)
        send_mode = None
    else:
        send_mode = parse_create_send_mode(data)
    radius = catalog_service.parse_radius(data.get("radius_km"))

    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            lock_customer_and_check_limit(conn, account.user_id)
            selected = None
            if service_key is not None:
                selected = catalog_service.resolve_selected_service(conn, service_key, "pickup_drop")
            request_id = conn.execute(
                """INSERT INTO delivery_requests
                       (customer_id, engagement_mode, location_model, product_description,
                        product_notes, pickup_address, pickup_latitude,
                        pickup_longitude, drop_address, drop_latitude, drop_longitude, timing_mode,
                        within_minutes, scheduled_at, pricing_mode, initial_price, current_price,
                        broadcast_radius_km, expires_at, service_key, service_name, assignment_mode)
                   VALUES (%s,'instant','route',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                (account.user_id, description, notes, pickup_address, pickup_lat, pickup_lon,
                 drop_address, drop_lat, drop_lon, timing_mode, within, scheduled_at, pricing_mode, price, price,
                 radius, expires_at, None if selected is None else selected["service_key"],
                 None if selected is None else selected["service_name"],
                 "single" if selected is not None else None),
            ).fetchone()[0]
            record_event(conn, request_id, account.user_id, "request_created", {})
            if selected is None and send_mode is not None:
                send_in_transaction(conn, account, load(conn, request_id, lock=True), send_mode,
                                    data.get("partner_ids"), data.get("radius_km"))
        return _serialize(conn, load(conn, request_id), "customer")


CREATE_SEND_MODES = {"single": "single", "selected": "multiple", "open": "broadcast"}


# --------------------------------------------------------------------------- request attachments
def _attachment_name(filename: str | None) -> str:
    raw = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    return (raw or "attachment")[:255]


def request_attachments(conn, request_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT id, mime_type, file_name FROM delivery_request_attachments
           WHERE request_id = %s ORDER BY sort_order, id""",
        (request_id,),
    ).fetchall()
    return [{"id": attachment_id, "mime_type": mime_type, "file_name": file_name}
            for attachment_id, mime_type, file_name in rows]


def add_request_attachment(
    account: AccountContext,
    request_id: int,
    data: bytes,
    filename: str | None,
    declared_mime: str | None,
) -> dict:
    validated = validate_request_attachment(data, filename, declared_mime)
    content = bytes(data)
    file_sha256 = hashlib.sha256(content).hexdigest()
    file_name = _attachment_name(filename)
    new_key = None
    try:
        new_key = save_private_file("request-attachments", content, validated.extension)
        with get_db_connection() as conn:
            with conn.transaction():
                sweep(conn)
                request = load(conn, request_id, lock=True)
                if request["customer_id"] != account.user_id:
                    raise DeliveryError("request_not_found", 404)
                if request["status"] not in REQUEST_ATTACHMENT_EDITABLE_STATUSES:
                    raise DeliveryError("request_attachments_locked", 409)
                existing = conn.execute(
                    "SELECT COUNT(*) FROM delivery_request_attachments WHERE request_id = %s",
                    (request_id,),
                ).fetchone()[0]
                if existing >= MAX_REQUEST_ATTACHMENTS:
                    raise DeliveryError("too_many_attachments", 409)
                next_order = conn.execute(
                    """SELECT COALESCE(MAX(sort_order) + 1, 0) FROM delivery_request_attachments
                       WHERE request_id = %s""",
                    (request_id,),
                ).fetchone()[0]
                attachment_id = conn.execute(
                    """INSERT INTO delivery_request_attachments
                           (request_id, file_storage_key, file_sha256, file_name,
                            mime_type, file_size_bytes, sort_order)
                       VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id""",
                    (request_id, new_key, file_sha256, file_name,
                     validated.mime_type, len(content), next_order),
                ).fetchone()[0]
                return {
                    "attachment": {"id": attachment_id, "mime_type": validated.mime_type, "file_name": file_name},
                    "attachments": request_attachments(conn, request_id),
                }
    except Exception:
        if new_key:
            delete_private_file(new_key)
        raise


def get_request_attachment(account: AccountContext, request_id: int, attachment_id: int) -> tuple[bytes, str]:
    """Serve a request attachment to the owning Customer or a Partner who can see the request."""
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        row = conn.execute(
            """SELECT a.file_storage_key, a.mime_type, r.customer_id, r.partner_id
               FROM delivery_request_attachments a
               JOIN delivery_requests r ON r.id = a.request_id
               WHERE a.id = %s AND a.request_id = %s""",
            (attachment_id, request_id),
        ).fetchone()
        if row is None:
            raise DeliveryError("attachment_not_found", 404)
        storage_key, mime_type, customer_id, partner_id = row
        allowed = account.user_id in (customer_id, partner_id)
        if not allowed:
            allowed = conn.execute(
                """SELECT 1 FROM delivery_offers
                   WHERE request_id = %s AND partner_id = %s
                     AND status IN ('pending', 'interested', 'standby', 'accepted')
                   LIMIT 1""",
                (request_id, account.user_id),
            ).fetchone() is not None
        if not allowed:
            raise DeliveryError("attachment_not_found", 404)
    try:
        return read_private_file(storage_key), mime_type
    except PrivateStorageError as exc:
        raise DeliveryError("attachment_unavailable", 404) from exc


def parse_create_send_mode(data: dict) -> str | None:
    """Optional immediate send at creation (`assignment_mode`); normally the Customer sends after seeing matches."""
    value = data.get("assignment_mode")
    if value in (None, ""):
        return None
    if value not in CREATE_SEND_MODES:
        raise DeliveryError("invalid_assignment_mode", 400)
    if value != "open":
        id_list(data.get("partner_ids"))
    return CREATE_SEND_MODES[value]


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
        items = _summaries(conn, rows, "customer")
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def get_delivery(account: AccountContext, request_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        request = load(conn, request_id)
        role = _party_role(request, account.user_id)
        if role is None:
            # Do not reveal that a request exists to non-participants.
            raise DeliveryError("request_not_found", 404)
        payload = _serialize(conn, request, role)
        payload["price_history"] = []
        if request["engagement_mode"] == "instant":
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


def get_matches(account: AccountContext, request_id: int, radius_raw) -> dict:
    """Eligible Partners for the Customer's open request, with the reason each one matched."""
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        request = load(conn, request_id)
        if request["customer_id"] != account.user_id:
            raise DeliveryError("request_not_found", 404)
        if request["status"] != "open":
            raise DeliveryError("request_not_open", 409)
        radius = catalog_service.parse_radius(radius_raw, default=request["broadcast_radius_km"])
        lat, lon = request_point(request)
        rows = catalog_service.find_matching_partners(
            conn, location_model=request["location_model"], words=request_words(request), lat=lat, lon=lon,
            radius_km=radius, exclude_customer_id=account.user_id,
            require_relevance=False if request["service_key"] is not None else None,
            service_key=request["service_key"],
        )
        items = catalog_service.match_items(conn, rows)
        statuses = dict(conn.execute(
            "SELECT partner_id, status FROM delivery_offers WHERE request_id = %s", (request_id,)
        ).fetchall())
        for item in items:
            item["offer_status"] = statuses.get(item["partner_id"])
        live = live_offer_count(conn, request_id)
    return {"radius_km": radius, "service_mode": catalog_service.mode_for(request["location_model"]),
            "send_limits": send_limits(request, live), "partners": items}


def list_service_partners(account: AccountContext, request_id: int, args) -> dict:
    """List Partners providing the request's service with distance, statuses and filters."""
    args = args or {}
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        request = load(conn, request_id)
        if request["customer_id"] != account.user_id:
            raise DeliveryError("request_not_found", 404)
        if request["service_key"] is None:
            raise DeliveryError("service_not_selected", 409)
        return catalog_service.service_partners_for_request(
            conn, request, args.get("max_distance_km"), args.get("sort")
        )


def _service_distance(conn, request: dict, partner_id: int):
    route = request["location_model"] == "route"
    lat, lon = request_point(request)
    if route:
        fresh_lat = (
            "CASE WHEN a.status = 'online' AND a.location_updated_at > NOW() - make_interval(mins => %(fresh)s) "
            "THEN a.latitude END"
        )
        fresh_lon = (
            "CASE WHEN a.status = 'online' AND a.location_updated_at > NOW() - make_interval(mins => %(fresh)s) "
            "THEN a.longitude END"
        )
        point_lat = f"COALESCE({fresh_lat}, ps.base_latitude)"
        point_lon = f"COALESCE({fresh_lon}, ps.base_longitude)"
    else:
        point_lat, point_lon = "ps.base_latitude", "ps.base_longitude"
    distance = haversine("%(lat)s", "%(lon)s", point_lat, point_lon)
    return conn.execute(
        f"""SELECT {distance} AS distance_km, ps.service_radius_km
            FROM partner_services ps LEFT JOIN partner_availability a ON a.user_id = ps.partner_id
            WHERE ps.partner_id = %(partner)s AND ps.service_key = %(service_key)s""",
        {"lat": lat, "lon": lon, "partner": partner_id, "service_key": request["service_key"],
         "fresh": location_fresh_minutes()},
    ).fetchone()


def select_service_partner(account: AccountContext, request_id: int, data: object) -> dict:
    """Send a service-linked request to exactly one chosen Partner (single active selection)."""
    data = data if isinstance(data, dict) else {}
    partner_id = data.get("partner_id")
    if isinstance(partner_id, bool) or not isinstance(partner_id, int) or partner_id <= 0:
        raise DeliveryError("invalid_partner_selection", 400)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != "open":
                raise DeliveryError("request_not_open", 409)
            if request["service_key"] is None:
                raise DeliveryError("service_not_selected", 409)
            if request["assignment_mode"] not in (None, "single"):
                raise DeliveryError("send_mode_locked", 409)
            active = conn.execute(
                """SELECT id FROM delivery_offers WHERE request_id = %s
                   AND status IN ('pending', 'interested', 'standby') FOR UPDATE""",
                (request_id,),
            ).fetchone()
            if active is not None:
                raise DeliveryError("offer_already_active", 409)
            existing = conn.execute(
                "SELECT status FROM delivery_offers WHERE request_id = %s AND partner_id = %s FOR UPDATE",
                (request_id, partner_id),
            ).fetchone()
            if existing is not None and existing[0] != "expired":
                raise DeliveryError("offer_not_available", 409)
            conn.execute("SELECT user_id FROM partner_profiles WHERE user_id = %s FOR UPDATE", (partner_id,)).fetchone()
            error = catalog_service.eligibility_error(
                conn, partner_id, request["location_model"], request["service_key"]
            )
            if error is not None:
                raise DeliveryError("partner_not_available" if error == "service_not_active" else error, 409)
            area = _service_distance(conn, request, partner_id)
            if area is None or area[0] is None or float(area[0]) > float(area[1]):
                raise DeliveryError("partner_not_available", 409)
            distance_km = float(area[0])
            conn.execute(
                "UPDATE delivery_requests SET assignment_mode = 'single', updated_at = NOW() WHERE id = %s",
                (request_id,),
            )
            request["assignment_mode"] = "single"
            if not insert_offer(conn, request, partner_id, "selected", distance_km):
                raise DeliveryError("offer_not_available", 409)
            offer_id = conn.execute(
                "SELECT id FROM delivery_offers WHERE request_id = %s AND partner_id = %s",
                (request_id, partner_id),
            ).fetchone()[0]
            record_event(conn, request_id, account.user_id, "offers_sent", {
                "offers_sent": 1, "assignment_mode": "single",
                "service_name": request["service_name"], "partner_id": partner_id,
            })
        return {"offer_id": offer_id, "request": _serialize(conn, load(conn, request_id), "customer")}


def send_to_partners(account: AccountContext, request_id: int, data: object) -> dict:
    data = data if isinstance(data, dict) else {}
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            sent = send_in_transaction(conn, account, request, data.get("mode"), data.get("partner_ids"),
                                       data.get("radius_km"))
        return {"offers_sent": sent, "request": _serialize(conn, load(conn, request_id), "customer")}


def add_offers(account: AccountContext, request_id: int, data: object) -> dict:
    """Compatibility wrapper: invite chosen Partners (one-at-a-time requests stay single)."""
    data = data if isinstance(data, dict) else {}
    with get_db_connection() as conn:
        row = conn.execute("SELECT assignment_mode FROM delivery_requests WHERE id = %s", (request_id,)).fetchone()
    mode = "single" if row is not None and row[0] == "single" else "multiple"
    return send_to_partners(account, request_id, {"mode": mode, "partner_ids": data.get("partner_ids")})


def broadcast(account: AccountContext, request_id: int, data: object) -> dict:
    data = data if isinstance(data, dict) else {}
    return send_to_partners(account, request_id, {"mode": "broadcast", "radius_km": data.get("radius_km")})





def cancel_request(account: AccountContext, request_id: int, data: object) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("open", "reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            reason = parse_reason(data, required=request["status"] == "confirmed")
            conn.execute(
                """UPDATE delivery_requests SET status = 'cancelled', cancelled_at = NOW(),
                       cancel_reason = %s, updated_at = NOW() WHERE id = %s""",
                (reason, request_id),
            )
            conn.execute(
                """UPDATE delivery_offers SET status = 'closed', responded_at = NOW()
                   WHERE request_id = %s AND status IN ('pending', 'accepted', 'interested', 'standby')""",
                (request_id,),
            )
            conn.execute(
                "UPDATE service_agreements SET status = 'void' WHERE request_id = %s AND status = 'proposed'",
                (request_id,),
            )
            record_event(conn, request_id, account.user_id, "request_cancelled", {"reason": reason, "role": "customer"})
            if request["partner_id"]:
                notify(conn, request["partner_id"], request_id, "request_cancelled", "Request cancelled",
                       f"The customer cancelled request #{request_id}.")
        return _serialize(conn, load(conn, request_id), "customer")


def release_partner(account: AccountContext, request_id: int, data: object = None) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            reason = parse_reason(data, required=request["status"] == "confirmed")
            partner_id = request["partner_id"]
            reopen(conn, request_id, partner_id, "withdrawn")
            record_event(conn, request_id, account.user_id, "partner_released", {"role": "customer", "reason": reason})
            notify(conn, partner_id, request_id, "partner_released", "Connection released",
                   f"The customer released you from request #{request_id}.")
        return _serialize(conn, load(conn, request_id), "customer")


# --------------------------------------------------------------------------- partner: offers
OFFER_SELECT = """
    SELECT o.id, o.request_id, o.status, o.source, o.distance_km, o.expires_at, o.created_at,
           r.status, r.product_description, r.pickup_address, r.drop_address, r.pricing_mode,
           r.initial_price, r.timing_mode, r.within_minutes, r.scheduled_at, u.full_name,
           r.location_model, r.assignment_mode, r.engagement_mode, r.title, r.details, r.work_locality,
           o.quote_amount, o.message, o.interested_at, r.product_notes, r.service_key, r.service_name
    FROM delivery_offers o
    JOIN delivery_requests r ON r.id = o.request_id
    JOIN users u ON u.id = r.customer_id
"""


def partner_offer_items(conn, rows) -> list[dict]:
    items = []
    for (oid, rid, ostatus, source, dist, exp, created, rstatus, desc, pickup, drop, mode, price,
         tmode, within, sched, cname, location_model, assignment, emode, title, details, locality,
         quote, message, interested, notes, service_key, service_name) in rows:
        service_mode = catalog_service.mode_for(location_model)
        items.append({
            "offer_id": oid, "request_id": rid, "offer_status": ostatus, "source": source,
            "distance_km": None if dist is None else float(dist), "expires_at": iso(exp),
            "created_at": iso(created), "request_status": rstatus,
            "service_mode": service_mode, "service_label": catalog_service.SERVICE_MODE_LABELS[service_mode],
            "service_key": service_key, "service_name": service_name,
            "engagement_mode": emode, "assignment_mode": assignment,
            # What "Accept" does: reserve immediately (one Partner / broadcast) or tell the
            # Customer you are available so they can confirm one of several Partners.
            "accept_behaviour": "interest" if assignment == "selected" else "reserve",
            "title": title, "details": details, "work_locality": locality,
            "product_description": desc, "product_notes": notes, "pickup_address": pickup, "drop_address": drop,
            "pricing_mode": mode, "price": money(price), "budget": money(price) if emode == "quote" else None,
            "timing": {"mode": tmode, "within_minutes": within, "scheduled_at": iso(sched)},
            "customer_name": first_name(cname),
            "quote_amount": money(quote), "message": message, "interested_at": iso(interested),
        })
    return items


def list_partner_offers(account: AccountContext, status, limit, offset) -> dict:
    limit, offset = _page(limit, offset)
    if status not in (None, "", "pending", "all"):
        raise DeliveryError("invalid_status_filter", 400)
    only_pending = status in (None, "", "pending")
    clause = "o.partner_id = %s" + (
        " AND ((o.status = 'pending' AND r.status = 'open')"
        " OR (o.status IN ('interested', 'standby') AND r.status IN ('open', 'reserved')))"
        if only_pending else ""
    )
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
        total = conn.execute(
            f"SELECT COUNT(*) FROM delivery_offers o JOIN delivery_requests r ON r.id = o.request_id WHERE {clause}",
            (account.user_id,),
        ).fetchone()[0]
        rows = conn.execute(
            f"{OFFER_SELECT} WHERE {clause} ORDER BY o.created_at DESC, o.id DESC LIMIT %s OFFSET %s",
            (account.user_id, limit, offset),
        ).fetchall()
        items = partner_offer_items(conn, rows)
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def accept_offer(account: AccountContext, offer_id: int, data: object = None) -> dict:
    """Partner accepts an offer.

    * Sent to several chosen Partners (D1 option 2): the Partner becomes `interested` and the
      Customer confirms one of them (returns the Partner's offer view).
    * Sent to one chosen Partner (D1 option 1) or broadcast (D2): the acceptance reserves the
      request immediately; for broadcasts the first acceptance wins (row lock + unique index).
    """
    with get_db_connection() as conn:
        found = conn.execute(
            """SELECT r.assignment_mode, r.engagement_mode FROM delivery_offers o
               JOIN delivery_requests r ON r.id = o.request_id WHERE o.id = %s AND o.partner_id = %s""",
            (offer_id, account.user_id),
        ).fetchone()
    if found is None:
        raise DeliveryError("offer_not_found", 404)
    from app.services import service_request_service

    if found[0] == "selected":
        return service_request_service.respond_interest(account, offer_id, data)
    if found[1] == "quote":
        return service_request_service.reserve_offer(account, offer_id, data)
    return _accept_instant(account, offer_id)


def _accept_instant(account: AccountContext, offer_id: int) -> dict:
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
            request = load(conn, request_id, lock=True)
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
                error = catalog_service.eligibility_error(conn, account.user_id, "route", request["service_key"])
                if error is not None:
                    raise DeliveryError(error, 409)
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
                seed_price_history(conn, request)
                record_event(conn, request_id, account.user_id, "offer_accepted", {"amount": money(request["initial_price"])})
                notify(conn, request["customer_id"], request_id, "offer_accepted", "A partner accepted",
                       f"A partner accepted request #{request_id}. Review the price and confirm.")
    if lost:
        raise DeliveryError("request_no_longer_available", 409)
    return get_delivery(account, request_id)


def seed_price_history(conn, request: dict) -> None:
    conn.execute(
        "INSERT INTO price_negotiations (request_id, proposer_user_id, proposer_role, amount) VALUES (%s, %s, 'customer', %s)",
        (request["id"], request["customer_id"], request["initial_price"]),
    )


def decline_offer(account: AccountContext, offer_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            row = conn.execute(
                """UPDATE delivery_offers o SET status = 'declined', responded_at = NOW()
                   FROM delivery_requests r
                   WHERE o.request_id = r.id AND o.id = %s AND o.partner_id = %s AND o.status = 'pending'
                   RETURNING o.request_id, r.customer_id, o.source""",
                (offer_id, account.user_id),
            ).fetchone()
            if row is None:
                exists = conn.execute(
                    "SELECT 1 FROM delivery_offers WHERE id = %s AND partner_id = %s", (offer_id, account.user_id)
                ).fetchone()
                raise DeliveryError("offer_not_available" if exists else "offer_not_found", 409 if exists else 404)
            record_event(conn, row[0], account.user_id, "offer_declined")
            if row[2] == "selected":
                notify(conn, row[1], row[0], "offer_declined", "Partner declined your request",
                       f"Your request #{row[0]} is open again. Choose another partner.")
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
        items = _summaries(conn, rows, "partner")
    return {"items": items, "total": total, "limit": limit, "offset": offset}


# --------------------------------------------------------------------------- negotiation (instant)
def require_party(request: dict, account: AccountContext) -> str:
    role = _party_role(request, account.user_id)
    if role is None:
        raise DeliveryError("request_not_found", 404)
    return role


_require_party = require_party


def propose_price(account: AccountContext, request_id: int, data: object) -> dict:
    amount = parse_price(data.get("amount") if isinstance(data, dict) else None)
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            role = require_party(request, account)
            if request["engagement_mode"] == "quote":
                raise DeliveryError("use_agreement", 409)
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
            request = load(conn, request_id, lock=True)
            role = require_party(request, account)
            if request["engagement_mode"] == "quote":
                raise DeliveryError("use_agreement", 409)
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
            # Partners waiting on standby are released once the price is agreed.
            conn.execute(
                """UPDATE delivery_offers SET status = 'closed', responded_at = NOW()
                   WHERE request_id = %s AND status IN ('pending', 'interested', 'standby')""",
                (request_id,),
            )
            record_event(conn, request_id, account.user_id, "delivery_confirmed",
                         {"amount": money(request["current_price"]), "role": role})
            other = request["partner_id"] if role == "customer" else request["customer_id"]
            notify(conn, other, request_id, "delivery_confirmed", "Delivery confirmed",
                   f"Request #{request_id} is confirmed at Rs {money(request['current_price'])}.")
    return get_delivery(account, request_id)


def withdraw_partner(account: AccountContext, request_id: int, data: object = None) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["partner_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] not in ("reserved", "confirmed"):
                raise DeliveryError("invalid_state_transition", 409)
            reason = parse_reason(data, required=request["status"] == "confirmed")
            reopen(conn, request_id, account.user_id, "withdrawn")
            record_event(conn, request_id, account.user_id, "partner_withdrew", {"role": "partner", "reason": reason})
            notify(conn, request["customer_id"], request_id, "partner_withdrew", "Partner withdrew",
                   f"The partner withdrew from request #{request_id}. It is open again.")
    return {"request_id": request_id, "released": True}


# --------------------------------------------------------------------------- execution (instant)
def _verify_code(conn, request: dict, field: str, supplied) -> bool:
    """Compare a handover code; failed attempts persist (caller commits) and are capped."""
    if request["code_attempts"] >= MAX_CODE_ATTEMPTS:
        raise DeliveryError("too_many_code_attempts", 429)
    valid = (isinstance(supplied, str) and len(supplied) == 6 and supplied.isdigit()
             and hmac.compare_digest(supplied, request[field]))
    if not valid:
        conn.execute("UPDATE delivery_requests SET code_attempts = code_attempts + 1 WHERE id = %s", (request["id"],))
    return valid


def partner_step(account: AccountContext, request_id: int, expected: str, code_field: str | None,
                 data: object, apply, *, mode: str = "instant"):
    failed = False
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            request = load(conn, request_id, lock=True)
            if request["partner_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != expected or request["engagement_mode"] != mode:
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


_partner_step = partner_step


def mark_picked_up(account: AccountContext, request_id: int, data: object) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'picked_up', picked_up_at = NOW(), code_attempts = 0, updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "picked_up")
        notify(conn, request["customer_id"], request["id"], "picked_up", "Item picked up",
               f"Your item for request #{request['id']} has been picked up.")
    return partner_step(account, request_id, "confirmed", "pickup_code", data, apply)


def complete_delivery(account: AccountContext, request_id: int, data: object) -> dict:
    def apply(conn, request):
        conn.execute(
            "UPDATE delivery_requests SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE id = %s",
            (request["id"],),
        )
        record_event(conn, request["id"], account.user_id, "completed")
        notify(conn, request["customer_id"], request["id"], "completed", "Delivery completed",
               f"Request #{request['id']} was delivered.")
    return partner_step(account, request_id, "picked_up", "delivery_code", data, apply)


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
    return partner_step(account, request_id, "picked_up", None, data, apply)
