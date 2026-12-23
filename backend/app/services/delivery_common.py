"""Shared constants, errors, validation and event/notification helpers for deliveries."""

from __future__ import annotations

import json
import math
import os
from decimal import Decimal, InvalidOperation

ACTIVE_JOB_STATUSES = ("reserved", "confirmed", "picked_up")
MIN_PRICE = Decimal("10.00")
MAX_PRICE = Decimal("50000.00")


def _int_env(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        return default
    return value if value > 0 else default


def reservation_minutes() -> int:
    return _int_env("RESERVATION_MINUTES", 30)


def offer_expiry_minutes() -> int:
    return _int_env("OFFER_EXPIRY_MINUTES", 15)


def negotiation_max_rounds() -> int:
    return _int_env("NEGOTIATION_MAX_ROUNDS", 6)


def location_fresh_minutes() -> int:
    return _int_env("LOCATION_FRESH_MINUTES", 10)


class DeliveryError(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code = code
        self.status = status
        super().__init__(code)


def iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def money(value) -> str | None:
    return None if value is None else f"{Decimal(value):.2f}"


def parse_coordinate(value, kind: str, *, required: bool = True):
    if value is None or value == "":
        if required:
            raise DeliveryError("invalid_location", 400)
        return None
    if isinstance(value, bool):
        raise DeliveryError("invalid_location", 400)
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_location", 400) from exc
    limit = 90 if kind == "lat" else 180
    if not math.isfinite(number) or abs(number) > limit:
        raise DeliveryError("invalid_location", 400)
    return number


def parse_price(value, code: str = "invalid_price") -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise DeliveryError(code, 400)
    try:
        amount = Decimal(str(value).strip())
    except InvalidOperation as exc:
        raise DeliveryError(code, 400) from exc
    if not amount.is_finite() or amount != amount.quantize(Decimal("0.01")):
        raise DeliveryError(code, 400)
    if amount < MIN_PRICE or amount > MAX_PRICE:
        raise DeliveryError(code, 400)
    return amount.quantize(Decimal("0.01"))


def clean_text(value, *, min_len: int = 1, max_len: int, code: str, required: bool = True):
    if value is None and not required:
        return None
    if not isinstance(value, str):
        raise DeliveryError(code, 400)
    text = " ".join(value.split()) if max_len <= 300 else value.strip()
    if not text and not required:
        return None
    if not min_len <= len(text) <= max_len or any(ord(c) < 32 and c not in "\n\t" for c in text):
        raise DeliveryError(code, 400)
    return text


# SQL haversine distance in kilometres between (lat1, lon1) and (lat2, lon2).
HAVERSINE_SQL = (
    "(6371.0 * 2 * ASIN(SQRT(LEAST(1.0, "
    "POWER(SIN(RADIANS(({lat2}) - ({lat1})) / 2), 2) + "
    "COS(RADIANS({lat1})) * COS(RADIANS({lat2})) * "
    "POWER(SIN(RADIANS(({lon2}) - ({lon1})) / 2), 2)))))"
)


def haversine(lat1: str, lon1: str, lat2: str, lon2: str) -> str:
    return HAVERSINE_SQL.format(lat1=lat1, lon1=lon1, lat2=lat2, lon2=lon2)


def record_event(conn, request_id: int, actor_user_id: int | None, event_type: str, details: dict | None = None) -> None:
    conn.execute(
        "INSERT INTO delivery_events (request_id, actor_user_id, event_type, details) VALUES (%s, %s, %s, %s::jsonb)",
        (request_id, actor_user_id, event_type, json.dumps(details or {})),
    )


def notify(conn, user_id: int, request_id: int | None, event_type: str, title: str, body: str) -> None:
    conn.execute(
        """INSERT INTO notifications (user_id, request_id, event_type, title, body)
           VALUES (%s, %s, %s, %s, %s)""",
        (user_id, request_id, event_type, title[:120], body[:300]),
    )


def first_name(full_name: str) -> str:
    parts = full_name.split()
    return parts[0] if parts else "Partner"
