"""Partner-created services, Admin service approval and requirement-to-Partner matching.

Business rules (decision "Partner-created services and dynamic matching", 2026-12-25):
* each Partner account creates and manages exactly one service;
* a service is matchable only after an active Admin approves it; changing the
  name, description or mode sends it back to review, while price, service area
  and availability changes do not;
* matching is rule-based and explainable: approved service + text relevance
  (PostgreSQL full-text search, no AI) + service area + availability + the
  existing approval/eligibility/capacity rules. Never all Partners.
"""

from __future__ import annotations

import json
import re
from decimal import Decimal

from app.services.authorization import AccountContext
from app.services.delivery_common import (
    ACTIVE_JOB_STATUSES,
    MAX_PRICE,
    MIN_PRICE,
    QUOTE_ACTIVE_STATUSES,
    DeliveryError,
    clean_text,
    first_name,
    haversine,
    iso,
    location_fresh_minutes,
    money,
    notify,
    parse_coordinate,
    parse_price,
)
from app.utils.db_connection import get_db_connection

DEFAULT_RADIUS_KM = 10.0
MAX_RADIUS_KM = 50.0
MAX_MATCHES = 20
SERVICE_MODES = ("on_site", "pickup_drop")
PRICE_UNITS = ("per_job", "per_hour", "per_visit", "per_day", "per_km")
VEHICLE_TYPES = ("bicycle", "two_wheeler", "three_wheeler", "car", "van", "truck")
SERVICE_STATUSES = ("pending", "approved", "rejected", "suspended")
# Changes to these fields need Admin re-approval (D4).
REVIEWED_FIELDS = ("service_name", "description", "service_mode")
ON_SITE_MIN_PRICE = Decimal("50.00")
ON_SITE_MAX_PRICE = Decimal("5000000.00")
ADMIN_PAGE_MAX = 50
MAX_TERMS = 30


def price_bounds(location_model: str) -> tuple[Decimal, Decimal]:
    """Delivery-style (route) requests keep 10-50,000; on-site work allows 50-5,000,000 (Q10)."""
    return (MIN_PRICE, MAX_PRICE) if location_model == "route" else (ON_SITE_MIN_PRICE, ON_SITE_MAX_PRICE)


def mode_for(location_model: str) -> str:
    return "pickup_drop" if location_model == "route" else "on_site"


SERVICE_MODE_LABELS = {"pickup_drop": "Pickup & drop", "on_site": "On-site work"}


def parse_radius(value, default: float = DEFAULT_RADIUS_KM) -> float:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        raise DeliveryError("invalid_radius", 400)
    try:
        radius = float(value)
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_radius", 400) from exc
    if radius != radius or not 0.5 <= radius <= MAX_RADIUS_KM:
        raise DeliveryError("invalid_radius", 400)
    return radius


def normalize_service_key(value: str) -> str:
    """Canonical service identity: lowercase, trimmed, single-spaced (matches partner_services.service_key)."""
    return " ".join(value.lower().split())


def parse_service_key(value) -> str | None:
    """Optional Customer-selected service key from a create-request payload."""
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, str):
        raise DeliveryError("invalid_service_key", 400)
    key = normalize_service_key(value)
    if not 1 <= len(key) <= 80:
        raise DeliveryError("invalid_service_key", 400)
    return key


def resolve_selected_service(conn, service_key: str, service_mode: str) -> dict:
    """Resolve an approved Partner service for request creation; raises if no Partner offers it."""
    row = conn.execute(
        """SELECT ps.service_key, ps.service_name, ps.service_mode
           FROM partner_services ps
           JOIN partner_profiles p ON p.user_id = ps.partner_id AND p.approval_status = 'approved'
           JOIN users u ON u.id = ps.partner_id AND u.account_status = 'active'
           WHERE ps.service_key = %s AND ps.service_mode = %s
             AND ps.approval_status = 'approved' AND ps.accepting_work AND ps.is_active
           ORDER BY ps.partner_id ASC
           LIMIT 1""",
        (service_key, service_mode),
    ).fetchone()
    if row is None:
        raise DeliveryError("service_not_available", 409)
    return {"service_key": row[0], "service_name": row[1], "service_mode": row[2]}


def parse_optional_point(latitude, longitude) -> tuple[float | None, float | None]:
    lat = parse_coordinate(latitude, "lat", required=False)
    lon = parse_coordinate(longitude, "lon", required=False)
    if (lat is None) != (lon is None):
        raise DeliveryError("invalid_location", 400)
    return lat, lon


def search_services(account: AccountContext, query, service_mode, latitude=None, longitude=None,
                    radius_raw=None) -> dict:
    """Customer search: approved services offered by available eligible Partners, grouped by service.

    Matching uses the requirement words (full-text search + substring) against service name/description;
    location/availability filters mirror matching so only services with at least one eligible Partner
    are returned. When coordinates are omitted, distance is not applied.
    """
    q = "" if query is None else str(query).strip()[:200]
    if service_mode in (None, ""):
        service_mode = None
    elif service_mode not in SERVICE_MODES:
        raise DeliveryError("invalid_service_mode", 400)
    lat, lon = parse_optional_point(latitude, longitude)
    radius = parse_radius(radius_raw, default=DEFAULT_RADIUS_KM)
    terms = request_terms(q) if q else []
    has_ts = bool(terms)
    words = {"words": terms, "q": q, "mode": service_mode, "lat": lat, "lon": lon, "radius": radius,
             "customer": account.user_id, "fresh": location_fresh_minutes(),
             "quote_active": list(QUOTE_ACTIVE_STATUSES), "instant_active": list(ACTIVE_JOB_STATUSES)}
    if has_ts:
        words["tsq"] = " | ".join(terms)
        relevance_sql = "MAX(ts_rank(ps.search_vector, to_tsquery('english', %(tsq)s)))"
    else:
        relevance_sql = "0::DOUBLE PRECISION"
    if q:
        like_clause = "(ps.service_name ILIKE %(like)s OR ps.description ILIKE %(like)s)"
        if has_ts:
            query_filter = f"(ps.search_vector @@ to_tsquery('english', %(tsq)s) OR {like_clause})"
        else:
            query_filter = like_clause
        words["like"] = f"%{q}%"
    else:
        query_filter = "TRUE"
    on_site_distance = haversine("%(lat)s", "%(lon)s", "ps.base_latitude", "ps.base_longitude")
    route_distance = haversine("%(lat)s", "%(lon)s", "a.latitude", "a.longitude")
    with get_db_connection() as conn:
        rows = conn.execute(
            f"""SELECT ps.service_key, ps.service_mode,
                       (ARRAY_AGG(ps.service_name ORDER BY ps.partner_id))[1] AS service_name,
                       COUNT(*) AS partner_count,
                       (ARRAY_AGG(ps.description ORDER BY ps.experience_years DESC NULLS LAST, ps.partner_id))[1]
                           AS description,
                       MIN(ps.price_amount) AS min_price_amount,
                       (ARRAY_AGG(ps.price_unit ORDER BY ps.price_amount NULLS LAST, ps.partner_id))[1] AS price_unit,
                       {relevance_sql} AS relevance
                FROM partner_services ps
                JOIN partner_profiles p ON p.user_id = ps.partner_id AND p.approval_status = 'approved'
                JOIN users u ON u.id = ps.partner_id AND u.account_status = 'active'
                LEFT JOIN partner_availability a ON a.user_id = ps.partner_id AND a.status = 'online'
                     AND a.location_updated_at > NOW() - make_interval(mins => %(fresh)s)
                WHERE ps.approval_status = 'approved' AND ps.accepting_work AND ps.is_active
                  AND ps.partner_id <> %(customer)s
                  AND (%(mode)s::TEXT IS NULL OR ps.service_mode = %(mode)s::TEXT)
                  AND {query_filter}
                  AND (
                      (ps.service_mode = 'on_site'
                       AND (SELECT COUNT(*) FROM delivery_requests d WHERE d.partner_id = ps.partner_id
                            AND d.engagement_mode = 'quote' AND d.status = ANY(%(quote_active)s))
                           < ps.max_concurrent_jobs
                       AND (%(lat)s::DOUBLE PRECISION IS NULL OR (
                           ps.base_latitude IS NOT NULL
                           AND {on_site_distance} <= LEAST(%(radius)s, ps.service_radius_km))))
                      OR
                      (ps.service_mode = 'pickup_drop'
                       AND a.user_id IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM delivery_requests d WHERE d.partner_id = ps.partner_id
                            AND d.engagement_mode = 'instant' AND d.status = ANY(%(instant_active)s))
                       AND (%(lat)s::DOUBLE PRECISION IS NULL OR (
                           {route_distance} <= LEAST(%(radius)s, ps.service_radius_km))))
                  )
                GROUP BY ps.service_key, ps.service_mode
                ORDER BY relevance DESC, partner_count DESC, service_name ASC
                LIMIT 50""",
            words,
        ).fetchall()
    items = [
        {
            "service_key": key, "service_name": name, "service_mode": mode,
            "service_mode_label": SERVICE_MODE_LABELS[mode], "description": description,
            "partner_count": count, "price_from": money(amount), "price_unit": unit,
        }
        for key, mode, name, count, description, amount, unit, _relevance in rows
    ]
    return {"query": q, "service_mode": service_mode,
            "radius_km": radius if lat is not None else None, "items": items}


# Words that appear in almost any requirement and would match unrelated services
# (English stop words are already removed by the 'english' text-search configuration).
GENERIC_WORDS = frozenset({
    "need", "needs", "needed", "want", "wanted", "help", "please", "urgent", "urgently", "asap", "today",
    "tomorrow", "someone", "somebody", "person", "people", "home", "house", "flat", "room", "rooms", "place",
    "work", "job", "jobs", "service", "services", "required", "require", "looking", "get", "done", "good",
    "best", "near", "nearby", "new", "old", "one", "two", "three", "four", "five", "also", "kaam", "chahiye",
    # Common Hinglish fillers
    "ka", "ki", "ke", "ko", "se", "me", "mein", "hai", "hain", "aur", "ek", "ho", "karna", "karne", "karwana",
    "wala", "wale", "wali", "mujhe", "hamein", "abhi", "jaldi",
})


def request_terms(*texts: str | None) -> list[str]:
    """Distinct meaningful words of a requirement, used for relevance (letters/digits only, no operators)."""
    words: list[str] = []
    for text in texts:
        for word in re.findall(r"[^\W_]+", (text or "").lower(), flags=re.UNICODE):
            if len(word) >= 2 and not word.isdigit() and word not in GENERIC_WORDS and word not in words:
                words.append(word)
    return words[:MAX_TERMS]


# --------------------------------------------------------------------------- partner: own service
SERVICE_COLUMNS = (
    "id, partner_id, service_name, description, service_mode, experience_years, price_amount, price_unit, "
    "service_radius_km, base_address, base_latitude, base_longitude, working_hours, max_concurrent_jobs, "
    "accepting_work, capabilities, approval_status, submitted_at, reviewed_at, review_reason, updated_at"
)
_SERVICE_NAMES = [c.strip() for c in SERVICE_COLUMNS.split(",")]


def _service_row(row) -> dict | None:
    return None if row is None else dict(zip(_SERVICE_NAMES, row))


def service_payload(service: dict) -> dict:
    return {
        "id": service["id"], "service_name": service["service_name"], "description": service["description"],
        "service_mode": service["service_mode"], "service_mode_label": SERVICE_MODE_LABELS[service["service_mode"]],
        "experience_years": service["experience_years"], "price_amount": money(service["price_amount"]),
        "price_unit": service["price_unit"], "service_radius_km": service["service_radius_km"],
        "base_address": service["base_address"], "base_latitude": service["base_latitude"],
        "base_longitude": service["base_longitude"], "working_hours": service["working_hours"],
        "max_concurrent_jobs": service["max_concurrent_jobs"], "accepting_work": service["accepting_work"],
        "capabilities": service["capabilities"] or {}, "approval_status": service["approval_status"],
        "submitted_at": iso(service["submitted_at"]), "reviewed_at": iso(service["reviewed_at"]),
        "review_reason": service["review_reason"], "updated_at": iso(service["updated_at"]),
    }


def _load_own(conn, partner_id: int, *, lock: bool = False) -> dict | None:
    return _service_row(conn.execute(
        f"SELECT {SERVICE_COLUMNS} FROM partner_services WHERE partner_id = %s" + (" FOR UPDATE" if lock else ""),
        (partner_id,),
    ).fetchone())


def _review_history(conn, service_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT from_status, to_status, reason, created_at FROM partner_service_reviews
           WHERE partner_service_id = %s ORDER BY created_at DESC, id DESC""",
        (service_id,),
    ).fetchall()
    return [{"from_status": f, "to_status": t, "reason": r, "created_at": iso(c)} for f, t, r, c in rows]


def review_summary(conn, partner_id: int, *, recent: int = 5) -> dict:
    avg, count = conn.execute(
        "SELECT AVG(rating), COUNT(*) FROM service_reviews WHERE partner_id = %s", (partner_id,)
    ).fetchone()
    rows = conn.execute(
        """SELECT rating, comment, created_at FROM service_reviews
           WHERE partner_id = %s ORDER BY created_at DESC, id DESC LIMIT %s""",
        (partner_id, recent),
    ).fetchall()
    return {
        "rating_avg": None if avg is None else round(float(avg), 1),
        "rating_count": count,
        "recent": [{"rating": rt, "comment": cm, "created_at": iso(at)} for rt, cm, at in rows],
    }


def get_own_service(account: AccountContext) -> dict:
    with get_db_connection() as conn:
        service = _load_own(conn, account.user_id)
        completed = conn.execute(
            "SELECT COUNT(*) FROM delivery_requests WHERE partner_id = %s AND status = 'completed'",
            (account.user_id,),
        ).fetchone()[0]
        return {
            "service": None if service is None else service_payload(service),
            "history": [] if service is None else _review_history(conn, service["id"]),
            "reviews": review_summary(conn, account.user_id),
            "completed_jobs": completed,
        }


def _optional_int(value, low: int, high: int, code: str, default=None):
    if value is None or value == "":
        return default
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise DeliveryError(code, 400)
    return value


def _parse_capabilities(mode: str, value) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise DeliveryError("invalid_capabilities", 400)
    if mode != "pickup_drop":
        if value:
            raise DeliveryError("invalid_capabilities", 400)
        return {}
    if set(value) - {"vehicle_type", "max_load_kg"}:
        raise DeliveryError("invalid_capabilities", 400)
    result = {}
    vehicle = value.get("vehicle_type")
    if vehicle not in (None, ""):
        if vehicle not in VEHICLE_TYPES:
            raise DeliveryError("invalid_capabilities", 400)
        result["vehicle_type"] = vehicle
    load = _optional_int(value.get("max_load_kg"), 1, 5000, "invalid_capabilities")
    if load is not None:
        result["max_load_kg"] = load
    return result


def _parse_service(data: dict) -> dict:
    mode = data.get("service_mode")
    if mode not in SERVICE_MODES:
        raise DeliveryError("invalid_service_mode", 400)
    name = clean_text(data.get("service_name"), min_len=3, max_len=80, code="invalid_service_name")
    description = clean_text(data.get("description"), min_len=20, max_len=1000, code="invalid_description")
    experience = _optional_int(data.get("experience_years"), 0, 60, "invalid_experience")
    unit = data.get("price_unit") or None
    amount_raw = data.get("price_amount")
    amount = None if amount_raw in (None, "") else parse_price(amount_raw, minimum=1, maximum=ON_SITE_MAX_PRICE)
    if (amount is None) != (unit is None) or (unit is not None and unit not in PRICE_UNITS):
        raise DeliveryError("invalid_price", 400)
    radius = parse_radius(data.get("service_radius_km"))
    base_address = clean_text(data.get("base_address"), min_len=5, max_len=300, code="invalid_address", required=False)
    base_lat = parse_coordinate(data.get("base_latitude"), "lat", required=False)
    base_lon = parse_coordinate(data.get("base_longitude"), "lon", required=False)
    if (base_lat is None) != (base_lon is None) or (base_lat is not None and base_address is None):
        raise DeliveryError("invalid_location", 400)
    if mode == "on_site" and base_lat is None:
        raise DeliveryError("invalid_location", 400)
    hours = clean_text(data.get("working_hours"), max_len=200, code="invalid_working_hours", required=False)
    capacity = _optional_int(data.get("max_concurrent_jobs"), 1, 10, "invalid_capacity", default=3)
    accepting = data.get("accepting_work", True)
    if not isinstance(accepting, bool):
        raise DeliveryError("invalid_service_data", 400)
    return {
        "service_name": name, "description": description, "service_mode": mode, "experience_years": experience,
        "price_amount": amount, "price_unit": unit, "service_radius_km": radius,
        "base_address": base_address if base_lat is not None else None, "base_latitude": base_lat,
        "base_longitude": base_lon, "working_hours": hours, "max_concurrent_jobs": capacity,
        "accepting_work": accepting, "capabilities": _parse_capabilities(mode, data.get("capabilities")),
    }


def save_own_service(account: AccountContext, data: object) -> dict:
    """Create the Partner's single service, or update it (D4 re-approval rules)."""
    if not isinstance(data, dict):
        raise DeliveryError("invalid_service_data", 400)
    values = _parse_service(data)
    with get_db_connection() as conn:
        with conn.transaction():
            profile = conn.execute(
                "SELECT 1 FROM partner_profiles WHERE user_id = %s FOR UPDATE", (account.user_id,)
            ).fetchone()
            if profile is None:
                raise DeliveryError("partner_profile_required", 409)
            current = _load_own(conn, account.user_id, lock=True)
            columns = list(values)
            params = [values[c] if c != "capabilities" else json.dumps(values[c]) for c in columns]
            if current is None:
                conn.execute(
                    f"""INSERT INTO partner_services (partner_id, {', '.join(columns)}, approval_status, submitted_at)
                        VALUES (%s, {', '.join('%s::jsonb' if c == 'capabilities' else '%s' for c in columns)},
                                'pending', NOW())""",
                    [account.user_id, *params],
                )
            else:
                needs_review = any(values[f] != current[f] for f in REVIEWED_FIELDS)
                assignments = ", ".join(f"{c} = %s::jsonb" if c == "capabilities" else f"{c} = %s" for c in columns)
                status_sql = ", approval_status = 'pending', submitted_at = NOW(), review_reason = NULL" if needs_review else ""
                conn.execute(
                    f"UPDATE partner_services SET {assignments}{status_sql}, updated_at = NOW() WHERE id = %s",
                    [*params, current["id"]],
                )
    return get_own_service(account)


# --------------------------------------------------------------------------- admin: service review
ADMIN_TRANSITIONS = {
    "approve": ({"pending", "suspended"}, "approved"),
    "reject": ({"pending"}, "rejected"),
    "suspend": ({"approved"}, "suspended"),
}


def _admin_item(row) -> dict:
    service = dict(zip(_SERVICE_NAMES, row[:len(_SERVICE_NAMES)]))
    full_name, email, mobile, kyc = row[len(_SERVICE_NAMES):]
    payload = service_payload(service)
    payload.update({"partner_id": service["partner_id"], "partner_name": full_name, "partner_email": email,
                    "partner_mobile": mobile, "partner_approval_status": kyc})
    return payload


ADMIN_SELECT = f"""SELECT {', '.join('ps.' + c for c in _SERVICE_NAMES)}, u.full_name, u.email, u.mobile, p.approval_status
    FROM partner_services ps
    JOIN partner_profiles p ON p.user_id = ps.partner_id
    JOIN users u ON u.id = ps.partner_id"""


def admin_list_services(status, query, limit, offset) -> dict:
    if status not in (None, "") and status not in SERVICE_STATUSES:
        raise DeliveryError("invalid_status_filter", 400)
    try:
        limit = int(limit) if limit not in (None, "") else 20
        offset = int(offset) if offset not in (None, "") else 0
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_pagination", 400) from exc
    if not 1 <= limit <= ADMIN_PAGE_MAX or offset < 0:
        raise DeliveryError("invalid_pagination", 400)
    clauses, params = [], []
    if status:
        clauses.append("ps.approval_status = %s")
        params.append(status)
    if query:
        clauses.append("(ps.service_name ILIKE %s OR u.full_name ILIKE %s OR u.email ILIKE %s)")
        like = f"%{str(query).strip()[:80]}%"
        params += [like, like, like]
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    with get_db_connection() as conn:
        total = conn.execute(
            f"""SELECT COUNT(*) FROM partner_services ps JOIN users u ON u.id = ps.partner_id {where}""", params
        ).fetchone()[0]
        rows = conn.execute(
            f"{ADMIN_SELECT} {where} ORDER BY ps.submitted_at ASC, ps.id ASC LIMIT %s OFFSET %s",
            params + [limit, offset],
        ).fetchall()
    return {"items": [_admin_item(r) for r in rows], "total": total, "limit": limit, "offset": offset}


def admin_get_service(service_id: int) -> dict:
    with get_db_connection() as conn:
        row = conn.execute(f"{ADMIN_SELECT} WHERE ps.id = %s", (service_id,)).fetchone()
        if row is None:
            raise DeliveryError("service_not_found", 404)
        item = _admin_item(row)
        item["history"] = _review_history(conn, service_id)
        item["allowed_actions"] = [a for a, (sources, _) in ADMIN_TRANSITIONS.items() if item["approval_status"] in sources]
    return item


def admin_review_service(admin_user_id: int, service_id: int, data: object) -> dict:
    data = data if isinstance(data, dict) else {}
    action = data.get("action")
    if action not in ADMIN_TRANSITIONS:
        raise DeliveryError("invalid_review_action", 400)
    sources, target = ADMIN_TRANSITIONS[action]
    reason = clean_text(data.get("reason"), min_len=3, max_len=1000, code="invalid_reason",
                        required=target != "approved")
    with get_db_connection() as conn:
        with conn.transaction():
            row = conn.execute(
                "SELECT partner_id, approval_status, service_name FROM partner_services WHERE id = %s FOR UPDATE",
                (service_id,),
            ).fetchone()
            if row is None:
                raise DeliveryError("service_not_found", 404)
            partner_id, status, name = row
            if partner_id == admin_user_id:
                raise DeliveryError("self_review_forbidden", 403)
            if status not in sources:
                raise DeliveryError("invalid_review_transition", 409)
            conn.execute(
                """UPDATE partner_services SET approval_status = %s, reviewed_at = NOW(), reviewed_by_admin_id = %s,
                       review_reason = %s, updated_at = NOW() WHERE id = %s""",
                (target, admin_user_id, reason, service_id),
            )
            conn.execute(
                """INSERT INTO partner_service_reviews (partner_service_id, reviewer_admin_id, from_status, to_status, reason)
                   VALUES (%s, %s, %s, %s, %s)""",
                (service_id, admin_user_id, status, target, reason),
            )
            messages = {
                "approved": ("Service approved", f"Your service \"{name}\" is approved and can now be matched."),
                "rejected": ("Service not approved", f"Your service \"{name}\" was not approved: {reason}"),
                "suspended": ("Service suspended", f"Your service \"{name}\" was suspended: {reason}"),
            }
            title, body = messages[target]
            notify(conn, partner_id, None, f"service_{target}", title, body)
    return admin_get_service(service_id)


# --------------------------------------------------------------------------- eligibility and matching
def active_quote_jobs(conn, partner_id: int) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM delivery_requests WHERE partner_id = %s AND engagement_mode = 'quote' AND status = ANY(%s)",
        (partner_id, list(QUOTE_ACTIVE_STATUSES)),
    ).fetchone()[0]


def eligibility_error(conn, partner_id: int, location_model: str, service_key: str | None = None) -> str | None:
    """Re-check a Partner before accepting or being selected; returns an error code or None."""
    row = conn.execute(
        """SELECT p.approval_status, u.account_status, ps.approval_status, ps.accepting_work, ps.service_mode,
                  ps.max_concurrent_jobs, ps.service_key
           FROM partner_profiles p JOIN users u ON u.id = p.user_id
           LEFT JOIN partner_services ps ON ps.partner_id = p.user_id
           WHERE p.user_id = %s""",
        (partner_id,),
    ).fetchone()
    if row is None or row[0] != "approved" or row[1] != "active":
        return "partner_not_available"
    if row[2] != "approved" or not row[3] or row[4] != mode_for(location_model):
        return "service_not_active"
    if service_key is not None and row[6] != service_key:
        return "service_not_active"
    if location_model == "route":
        online = conn.execute(
            """SELECT 1 FROM partner_availability WHERE user_id = %s AND status = 'online'
                 AND location_updated_at > NOW() - make_interval(mins => %s)""",
            (partner_id, location_fresh_minutes()),
        ).fetchone()
        if online is None:
            return "partner_not_online"
        busy = conn.execute(
            "SELECT 1 FROM delivery_requests WHERE partner_id = %s AND engagement_mode = 'instant' AND status = ANY(%s)",
            (partner_id, list(ACTIVE_JOB_STATUSES)),
        ).fetchone()
        if busy is not None:
            return "partner_busy"
    elif active_quote_jobs(conn, partner_id) >= row[5]:
        return "partner_at_capacity"
    return None


def find_matching_partners(conn, *, location_model: str, words: list[str], lat: float, lon: float,
                           radius_km: float, limit: int = MAX_MATCHES, only_ids: list[int] | None = None,
                           exclude_customer_id: int | None = None, exclude_request_id: int | None = None,
                           require_relevance: bool | None = None, service_key: str | None = None) -> list[dict]:
    """Eligible Partners whose approved service fits the request, best first.

    On-site work: the service must share at least one word (stemmed) with the
    requirement and the work site must be inside the Partner's service area
    (from their base location). Pickup-drop: any approved pickup-drop service of
    an online, idle Partner near the pickup point; relevance only ranks.
    """
    route = location_model == "route"
    if require_relevance is None:
        require_relevance = not route
    query_text = " | ".join(words)
    if require_relevance and not words:
        return []
    point_lat, point_lon = ("a.latitude", "a.longitude") if route else ("ps.base_latitude", "ps.base_longitude")
    distance = haversine("%(lat)s", "%(lon)s", point_lat, point_lon)
    tsquery = "to_tsquery('english', %(query)s)"
    relevance = f"(CASE WHEN %(query)s = '' THEN 0 ELSE ts_rank(ps.search_vector, {tsquery}) END)"
    availability_join = (
        "JOIN partner_availability a ON a.user_id = ps.partner_id AND a.status = 'online' "
        "AND a.location_updated_at > NOW() - make_interval(mins => %(fresh)s)"
        if route else ""
    )
    workload = (
        """NOT EXISTS (SELECT 1 FROM delivery_requests d WHERE d.partner_id = ps.partner_id
                       AND d.engagement_mode = 'instant' AND d.status = ANY(%(instant_active)s))"""
        if route else
        """(SELECT COUNT(*) FROM delivery_requests d WHERE d.partner_id = ps.partner_id
            AND d.engagement_mode = 'quote' AND d.status = ANY(%(quote_active)s)) < ps.max_concurrent_jobs"""
    )
    relevance_filter = f"AND %(query)s <> '' AND ps.search_vector @@ {tsquery}" if require_relevance else ""
    limit_clause = "LIMIT %(limit)s" if limit is not None else ""
    params = {"lat": lat, "lon": lon, "query": query_text, "words": words, "mode": mode_for(location_model),
              "radius": radius_km, "fresh": location_fresh_minutes(), "instant_active": list(ACTIVE_JOB_STATUSES),
              "quote_active": list(QUOTE_ACTIVE_STATUSES), "customer": exclude_customer_id, "only": only_ids,
              "request": exclude_request_id, "service_key": service_key}
    if limit is not None:
        params["limit"] = limit
    rows = conn.execute(
        f"""SELECT ps.partner_id, ps.id, u.full_name, {distance} AS distance_km, {relevance} AS relevance,
                   ARRAY(SELECT w FROM unnest(%(words)s::TEXT[]) AS w
                         WHERE ps.search_vector @@ plainto_tsquery('english', w)) AS matched_words
            FROM partner_services ps
            JOIN partner_profiles p ON p.user_id = ps.partner_id AND p.approval_status = 'approved'
            JOIN users u ON u.id = ps.partner_id AND u.account_status = 'active'
            {availability_join}
            WHERE ps.approval_status = 'approved' AND ps.accepting_work AND ps.is_active
              AND ps.service_mode = %(mode)s
              AND (%(service_key)s::TEXT IS NULL OR ps.service_key = %(service_key)s::TEXT)
              AND {point_lat} IS NOT NULL
              AND {distance} <= LEAST(%(radius)s, ps.service_radius_km)
              AND {workload}
              {relevance_filter}
              AND (%(customer)s::BIGINT IS NULL OR ps.partner_id <> %(customer)s::BIGINT)
              AND (%(only)s::BIGINT[] IS NULL OR ps.partner_id = ANY(%(only)s::BIGINT[]))
              AND (%(request)s::BIGINT IS NULL OR NOT EXISTS (
                    SELECT 1 FROM delivery_offers o WHERE o.request_id = %(request)s::BIGINT
                      AND o.partner_id = ps.partner_id AND o.status <> 'expired'))
            ORDER BY relevance DESC, distance_km ASC, ps.experience_years DESC NULLS LAST, ps.partner_id ASC
            {limit_clause}""",
        params,
    ).fetchall()
    return [{"partner_id": pid, "partner_service_id": sid, "full_name": name, "distance_km": float(dist),
             "relevance": float(rel), "matched_words": list(matched or [])}
            for pid, sid, name, dist, rel, matched in rows]


def partner_cards(conn, partner_ids: list[int]) -> dict[int, dict]:
    """Information Customers use to compare Partners (never contact data or exact location)."""
    if not partner_ids:
        return {}
    cards: dict[int, dict] = {}
    for (pid, name, description, mode, experience, amount, unit, hours, capabilities, status) in conn.execute(
        """SELECT partner_id, service_name, description, service_mode, experience_years, price_amount, price_unit,
                  working_hours, capabilities, approval_status
           FROM partner_services WHERE partner_id = ANY(%s)""",
        (partner_ids,),
    ).fetchall():
        cards[pid] = {
            "service_name": name, "service_description": description, "service_mode": mode,
            "experience_years": experience, "price_amount": money(amount), "price_unit": unit,
            "working_hours": hours, "capabilities": capabilities or {}, "service_approved": status == "approved",
            "rating_avg": None, "rating_count": 0, "completed_jobs": 0, "kyc_verified": False,
        }
    for pid in partner_ids:
        cards.setdefault(pid, {"service_name": None, "service_description": None, "service_mode": None,
                               "experience_years": None, "price_amount": None, "price_unit": None,
                               "working_hours": None, "capabilities": {}, "service_approved": False,
                               "rating_avg": None, "rating_count": 0, "completed_jobs": 0, "kyc_verified": False})
    for pid, avg, count in conn.execute(
        "SELECT partner_id, AVG(rating), COUNT(*) FROM service_reviews WHERE partner_id = ANY(%s) GROUP BY partner_id",
        (partner_ids,),
    ).fetchall():
        cards[pid]["rating_avg"] = round(float(avg), 1)
        cards[pid]["rating_count"] = count
    for pid, count in conn.execute(
        """SELECT partner_id, COUNT(*) FROM delivery_requests
           WHERE partner_id = ANY(%s) AND status = 'completed' GROUP BY partner_id""",
        (partner_ids,),
    ).fetchall():
        cards[pid]["completed_jobs"] = count
    for (pid,) in conn.execute(
        "SELECT user_id FROM partner_profiles WHERE user_id = ANY(%s) AND approval_status = 'approved'", (partner_ids,)
    ).fetchall():
        cards[pid]["kyc_verified"] = True
    return cards


def match_items(conn, rows: list[dict]) -> list[dict]:
    cards = partner_cards(conn, [r["partner_id"] for r in rows])
    return [
        {"partner_id": r["partner_id"], "display_name": first_name(r["full_name"]),
         "distance_km": round(r["distance_km"], 1), "matched_words": r["matched_words"], **cards[r["partner_id"]]}
        for r in rows
    ]
