"""Partner manual Online/Offline state, location updates and nearby discovery."""

from __future__ import annotations

import re
from datetime import time

from app.services.authorization import AccountContext
from app.services.delivery_common import (
    ACTIVE_JOB_STATUSES,
    QUOTE_ACTIVE_STATUSES,
    DeliveryError,
    first_name,
    haversine,
    iso,
    location_fresh_minutes,
    parse_coordinate,
)
from app.utils.db_connection import get_db_connection

DEFAULT_RADIUS_KM = 10.0
MAX_RADIUS_KM = 50.0
MAX_DISCOVERY_RESULTS = 20


def parse_radius(value, default: float = DEFAULT_RADIUS_KM) -> float:
    if value is None or value == "":
        return default
    try:
        radius = float(value)
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_radius", 400) from exc
    if not 0.5 <= radius <= MAX_RADIUS_KM or radius != radius:
        raise DeliveryError("invalid_radius", 400)
    return radius


def _has_active_job(conn, user_id: int) -> bool:
    row = conn.execute(
        "SELECT 1 FROM delivery_requests WHERE partner_id = %s AND engagement_mode = 'instant' AND status = ANY(%s) LIMIT 1",
        (user_id, list(ACTIVE_JOB_STATUSES)),
    ).fetchone()
    return row is not None


def _automatic_busy(conn, user_id: int) -> bool:
    """True when the Partner is on an active delivery or at on-site work capacity."""
    row = conn.execute(
        """SELECT
             EXISTS (SELECT 1 FROM delivery_requests d
                     WHERE d.partner_id = %(id)s AND d.engagement_mode = 'instant'
                       AND d.status = ANY(%(active)s)) AS active_instant,
             EXISTS (SELECT 1 FROM partner_services ps
                     WHERE ps.partner_id = %(id)s AND ps.service_mode = 'on_site'
                       AND ps.max_concurrent_jobs <= (
                           SELECT COUNT(*) FROM delivery_requests d
                           WHERE d.partner_id = %(id)s AND d.engagement_mode = 'quote'
                             AND d.status = ANY(%(quote)s))) AS at_capacity""",
        {"id": user_id, "active": list(ACTIVE_JOB_STATUSES), "quote": list(QUOTE_ACTIVE_STATUSES)},
    ).fetchone()
    return bool(row[0] or row[1])


def _payload(conn, user_id: int) -> dict:
    row = conn.execute(
        """SELECT status, work_status, latitude, longitude, location_updated_at, status_changed_at,
                  location_updated_at IS NOT NULL
                  AND location_updated_at > NOW() - make_interval(mins => %s) AS fresh
           FROM partner_availability WHERE user_id = %s""",
        (location_fresh_minutes(), user_id),
    ).fetchone()
    active_job = _has_active_job(conn, user_id)
    automatic_busy = _automatic_busy(conn, user_id)
    schedule_row = conn.execute(
        """SELECT enabled, working_days, start_time, end_time
           FROM partner_work_schedules WHERE user_id = %s""",
        (user_id,),
    ).fetchone()
    schedule = {
        "enabled": False,
        "working_days": [1, 2, 3, 4, 5],
        "start_time": "09:00",
        "end_time": "18:00",
        "timezone": "Asia/Kolkata",
    }
    if schedule_row is not None:
        enabled, days, start, end = schedule_row
        schedule = {
            "enabled": bool(enabled),
            "working_days": list(days or []),
            "start_time": start.isoformat()[:5],
            "end_time": end.isoformat()[:5],
            "timezone": "Asia/Kolkata",
        }
    if row is None:
        return {
            "status": "busy" if active_job else "offline",
            "stored_status": "offline",
            "online": False,
            "work_status": "busy" if automatic_busy else "available",
            "stored_work_status": "available",
            "location": None,
            "location_fresh_minutes": location_fresh_minutes(),
            "schedule": schedule,
        }
    stored, stored_work, lat, lon, loc_at, changed_at, fresh = row
    online = stored == "online"
    effective_busy = stored_work == "busy" or automatic_busy
    effective = "busy" if online and effective_busy else stored
    return {
        "status": effective,
        "stored_status": stored,
        "online": online,
        "work_status": "busy" if effective_busy else "available",
        "stored_work_status": stored_work,
        "status_changed_at": iso(changed_at),
        "location": None if lat is None else {
            "latitude": lat, "longitude": lon, "updated_at": iso(loc_at), "is_fresh": bool(fresh),
        },
        "location_fresh_minutes": location_fresh_minutes(),
        "schedule": schedule,
    }


def get_availability(account: AccountContext) -> dict:
    with get_db_connection() as conn:
        return _payload(conn, account.user_id)


def set_availability(account: AccountContext, data: object) -> dict:
    if not isinstance(data, dict):
        raise DeliveryError("invalid_availability", 400)
    status = data.get("status")
    if status not in ("online", "offline"):
        raise DeliveryError("invalid_availability", 400)
    requested_work = data.get("work_status")
    if requested_work in (None, ""):
        requested_work = None
    elif requested_work not in ("available", "busy"):
        raise DeliveryError("invalid_availability", 400)
    with get_db_connection() as conn:
        with conn.transaction():
            # Serialize concurrent updates for this partner.
            conn.execute("SELECT user_id FROM partner_profiles WHERE user_id = %s FOR UPDATE", (account.user_id,)).fetchone()
            if status == "online":
                lat = parse_coordinate(data.get("latitude"), "lat")
                lon = parse_coordinate(data.get("longitude"), "lon")
                conn.execute(
                    """INSERT INTO partner_availability
                           (user_id, status, work_status, latitude, longitude, location_updated_at, status_changed_at)
                       VALUES (%s, 'online', %s, %s, %s, NOW(), NOW())
                       ON CONFLICT (user_id) DO UPDATE SET
                           status = 'online',
                           work_status = COALESCE(%s, partner_availability.work_status),
                           latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
                           location_updated_at = NOW(),
                           status_changed_at = CASE WHEN partner_availability.status = 'online'
                                                    THEN partner_availability.status_changed_at ELSE NOW() END,
                           updated_at = NOW()""",
                    (account.user_id, requested_work or "available", lat, lon, requested_work),
                )
                from app.services.delivery_service import match_open_requests_for_partner
                match_open_requests_for_partner(conn, account.user_id, lat, lon)
            else:
                if _has_active_job(conn, account.user_id):
                    raise DeliveryError("active_delivery_in_progress", 409)
                conn.execute(
                    """INSERT INTO partner_availability (user_id, status, work_status) VALUES (%s, 'offline', %s)
                       ON CONFLICT (user_id) DO UPDATE SET
                           status = 'offline',
                           work_status = COALESCE(%s, partner_availability.work_status),
                           latitude = NULL, longitude = NULL, location_updated_at = NULL,
                           status_changed_at = CASE WHEN partner_availability.status = 'offline'
                                                    THEN partner_availability.status_changed_at ELSE NOW() END,
                           updated_at = NOW()""",
                    (account.user_id, requested_work or "available", requested_work),
                )
        return _payload(conn, account.user_id)


def save_work_schedule(account: AccountContext, data: object) -> dict:
    if not isinstance(data, dict):
        raise DeliveryError("invalid_work_schedule", 400)
    enabled = data.get("enabled")
    days = data.get("working_days")
    start = data.get("start_time")
    end = data.get("end_time")
    if not isinstance(enabled, bool):
        raise DeliveryError("invalid_work_schedule", 400)
    if not isinstance(days, list) or any(type(day) is not int or day < 0 or day > 6 for day in days):
        raise DeliveryError("invalid_work_schedule", 400)
    if len(set(days)) != len(days):
        raise DeliveryError("invalid_work_schedule", 400)
    if enabled and not days:
        raise DeliveryError("invalid_work_schedule", 400)
    if not isinstance(start, str) or not isinstance(end, str):
        raise DeliveryError("invalid_work_schedule", 400)
    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", start) or not re.fullmatch(
        r"(?:[01]\d|2[0-3]):[0-5]\d", end
    ):
        raise DeliveryError("invalid_work_schedule", 400)
    start_time = time.fromisoformat(start)
    end_time = time.fromisoformat(end)
    if start_time >= end_time or start_time.second or end_time.second:
        raise DeliveryError("invalid_work_schedule", 400)
    with get_db_connection() as conn:
        with conn.transaction():
            conn.execute(
                """INSERT INTO partner_work_schedules
                   (user_id, enabled, working_days, start_time, end_time, updated_at)
               VALUES (%s, %s, %s::SMALLINT[], %s, %s, NOW())
               ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled,
                   working_days = EXCLUDED.working_days, start_time = EXCLUDED.start_time,
                   end_time = EXCLUDED.end_time, updated_at = NOW()""",
                (account.user_id, enabled, days, start_time, end_time),
            )
        return _payload(conn, account.user_id)


def update_location(account: AccountContext, data: object) -> dict:
    if not isinstance(data, dict):
        raise DeliveryError("invalid_location", 400)
    lat = parse_coordinate(data.get("latitude"), "lat")
    lon = parse_coordinate(data.get("longitude"), "lon")
    with get_db_connection() as conn:
        with conn.transaction():
            cursor = conn.execute(
                """UPDATE partner_availability
                   SET latitude = %s, longitude = %s, location_updated_at = NOW(), updated_at = NOW()
                   WHERE user_id = %s AND status = 'online'""",
                (lat, lon, account.user_id),
            )
            if cursor.rowcount == 0:
                raise DeliveryError("partner_not_online", 409)
            from app.services.delivery_service import match_open_requests_for_partner
            match_open_requests_for_partner(conn, account.user_id, lat, lon)
        return _payload(conn, account.user_id)


def find_eligible_partners(conn, lat: float, lon: float, radius_km: float, *,
                           limit: int = MAX_DISCOVERY_RESULTS, only_ids: list[int] | None = None,
                           exclude_customer_id: int | None = None, exclude_request_id: int | None = None):
    """Return (partner_id, full_name, distance_km) for online, fresh, idle, approved partners
    whose approved pickup-drop service covers the distance."""
    distance = haversine("%(lat)s", "%(lon)s", "a.latitude", "a.longitude")
    sql = f"""
        SELECT a.user_id, u.full_name, {distance} AS distance_km
        FROM partner_availability a
        JOIN partner_profiles p ON p.user_id = a.user_id AND p.approval_status = 'approved'
        JOIN users u ON u.id = a.user_id AND u.account_status = 'active'
        JOIN partner_services ps ON ps.partner_id = a.user_id AND ps.is_active AND ps.accepting_work
             AND ps.service_mode = 'pickup_drop' AND ps.approval_status = 'approved'
        WHERE a.status = 'online'
          AND a.location_updated_at > NOW() - make_interval(mins => %(fresh)s)
          AND {distance} <= ps.service_radius_km
          AND NOT EXISTS (SELECT 1 FROM delivery_requests d
                          WHERE d.partner_id = a.user_id AND d.engagement_mode = 'instant'
                            AND d.status = ANY(%(active)s))
          AND (%(customer)s::BIGINT IS NULL OR a.user_id <> %(customer)s::BIGINT)
          AND (%(only)s::BIGINT[] IS NULL OR a.user_id = ANY(%(only)s::BIGINT[]))
          AND (%(request)s::BIGINT IS NULL OR NOT EXISTS (
                SELECT 1 FROM delivery_offers o WHERE o.request_id = %(request)s::BIGINT AND o.partner_id = a.user_id))
          AND {distance} <= %(radius)s
        ORDER BY distance_km ASC, a.user_id ASC
        LIMIT %(limit)s"""
    params = {
        "lat": lat, "lon": lon, "fresh": location_fresh_minutes(), "active": list(ACTIVE_JOB_STATUSES),
        "customer": exclude_customer_id, "only": only_ids, "request": exclude_request_id,
        "radius": radius_km, "limit": limit,
    }
    return conn.execute(sql, params).fetchall()


def nearby_partners(customer_id: int, lat, lon, radius) -> dict:
    latitude = parse_coordinate(lat, "lat")
    longitude = parse_coordinate(lon, "lon")
    radius_km = parse_radius(radius)
    with get_db_connection() as conn:
        rows = find_eligible_partners(conn, latitude, longitude, radius_km, exclude_customer_id=customer_id)
    return {
        "radius_km": radius_km,
        # Privacy: first name and rounded distance only; never coordinates or contact data.
        "partners": [
            {"partner_id": pid, "display_name": first_name(name), "distance_km": round(float(dist), 1)}
            for pid, name, dist in rows
        ],
    }
