"""In-app chat between the Customer and the Partner on one delivery, and notifications."""

from __future__ import annotations

from app.services.authorization import AccountContext
from app.services.delivery_common import ENGAGED_STATUSES, DeliveryError, clean_text, iso, notify
from app.services.delivery_service import sweep
from app.utils.db_connection import get_db_connection

MAX_MESSAGES_PER_PAGE = 100
MAX_MESSAGES_PER_MINUTE = 20


THREAD_READ_STATUSES = ("interested", "standby", "accepted", "withdrawn", "closed")


def _parse_partner_param(value) -> int | None:
    if value in (None, ""):
        return None
    if isinstance(value, bool):
        raise DeliveryError("invalid_request", 400)
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_request", 400) from exc


def _thread(conn, request_id: int, user_id: int, partner_param, *, lock: bool = False) -> dict:
    """Resolve the (request, partner) thread the user may access, or raise 404."""
    row = conn.execute(
        "SELECT customer_id, partner_id, status, engagement_mode FROM delivery_requests WHERE id = %s"
        + (" FOR UPDATE" if lock else ""),
        (request_id,),
    ).fetchone()
    if row is None:
        raise DeliveryError("request_not_found", 404)
    customer_id, partner_id, status, mode = row
    thread = {"customer_id": customer_id, "connected_partner_id": partner_id, "status": status, "mode": mode}
    if user_id == customer_id:
        wanted = _parse_partner_param(partner_param)
        if wanted is None or wanted == partner_id:
            thread.update(role="customer", partner_id=partner_id)
            return thread
        known = conn.execute(
            "SELECT 1 FROM delivery_offers WHERE request_id = %s AND partner_id = %s AND interested_at IS NOT NULL",
            (request_id, wanted),
        ).fetchone()
        if known is None:
            raise DeliveryError("request_not_found", 404)
        thread.update(role="customer", partner_id=wanted)
        return thread
    if user_id == partner_id:
        thread.update(role="partner", partner_id=user_id)
        return thread
    # Partners who accepted a request sent to several Partners have their own thread.
    offer = conn.execute(
        """SELECT status FROM delivery_offers
           WHERE request_id = %s AND partner_id = %s AND interested_at IS NOT NULL""",
        (request_id, user_id),
    ).fetchone()
    if offer is not None and offer[0] in THREAD_READ_STATUSES:
        thread.update(role="partner", partner_id=user_id)
        return thread
    raise DeliveryError("request_not_found", 404)


def _can_send(conn, request_id: int, thread: dict) -> bool:
    if thread["partner_id"] is None:
        return False
    if thread["partner_id"] == thread["connected_partner_id"] and thread["status"] in ENGAGED_STATUSES:
        return True
    if thread["status"] in ("open", "reserved"):
        offer = conn.execute(
            "SELECT status FROM delivery_offers WHERE request_id = %s AND partner_id = %s",
            (request_id, thread["partner_id"]),
        ).fetchone()
        return offer is not None and offer[0] in ("interested", "standby")
    return False


def _message(row, viewer_id: int) -> dict:
    mid, sender_id, name, body, created = row
    return {"id": mid, "sender_id": sender_id, "sender_name": name, "body": body,
            "created_at": iso(created), "mine": sender_id == viewer_id}


def list_messages(account: AccountContext, request_id: int, after_id, partner_id=None) -> dict:
    try:
        after = int(after_id) if after_id not in (None, "") else 0
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_pagination", 400) from exc
    if after < 0:
        raise DeliveryError("invalid_pagination", 400)
    with get_db_connection() as conn:
        thread = _thread(conn, request_id, account.user_id, partner_id)
        # Legacy rows (before threads existed) without a partner are shown to the Customer only.
        legacy = thread["role"] == "customer" and thread["partner_id"] == thread["connected_partner_id"]
        rows = conn.execute(
            """SELECT m.id, m.sender_user_id, u.full_name, m.body, m.created_at
               FROM delivery_messages m JOIN users u ON u.id = m.sender_user_id
               WHERE m.request_id = %s AND m.id > %s
                 AND (m.partner_id = %s OR (%s AND m.partner_id IS NULL))
               ORDER BY m.id LIMIT %s""",
            (request_id, after, thread["partner_id"], legacy, MAX_MESSAGES_PER_PAGE),
        ).fetchall()
        can_send = _can_send(conn, request_id, thread)
    return {"messages": [_message(r, account.user_id) for r in rows], "partner_id": thread["partner_id"],
            "can_send": can_send}


def send_message(account: AccountContext, request_id: int, data: object) -> dict:
    body = clean_text(data.get("body") if isinstance(data, dict) else None,
                      max_len=1000, code="invalid_message")
    partner_param = data.get("partner_id") if isinstance(data, dict) else None
    with get_db_connection() as conn:
        with conn.transaction():
            sweep(conn)
            thread = _thread(conn, request_id, account.user_id, partner_param, lock=True)
            if not _can_send(conn, request_id, thread):
                raise DeliveryError("chat_not_available", 409)
            recent = conn.execute(
                """SELECT COUNT(*) FROM delivery_messages
                   WHERE sender_user_id = %s AND created_at > NOW() - INTERVAL '1 minute'""",
                (account.user_id,),
            ).fetchone()[0]
            if recent >= MAX_MESSAGES_PER_MINUTE:
                raise DeliveryError("rate_limited", 429)
            row = conn.execute(
                """INSERT INTO delivery_messages (request_id, sender_user_id, partner_id, body) VALUES (%s, %s, %s, %s)
                   RETURNING id, sender_user_id, created_at""",
                (request_id, account.user_id, thread["partner_id"], body),
            ).fetchone()
            other = thread["partner_id"] if thread["role"] == "customer" else thread["customer_id"]
            notify(conn, other, request_id, "new_message", "New message",
                   f"Request #{request_id}: {body[:150]}")
    return _message((row[0], row[1], account.full_name, body, row[2]), account.user_id)


def list_notifications(account: AccountContext, unread_only, limit) -> dict:
    try:
        limit = int(limit) if limit not in (None, "") else 30
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_pagination", 400) from exc
    if not 1 <= limit <= 100:
        raise DeliveryError("invalid_pagination", 400)
    clause = " AND read_at IS NULL" if str(unread_only).lower() in ("1", "true") else ""
    with get_db_connection() as conn:
        unread = conn.execute(
            "SELECT COUNT(*) FROM notifications WHERE user_id = %s AND read_at IS NULL", (account.user_id,)
        ).fetchone()[0]
        rows = conn.execute(
            f"""SELECT id, request_id, event_type, title, body, read_at, created_at FROM notifications
                WHERE user_id = %s{clause} ORDER BY created_at DESC, id DESC LIMIT %s""",
            (account.user_id, limit),
        ).fetchall()
    return {
        "unread_count": unread,
        "items": [
            {"id": i, "request_id": rid, "event_type": t, "title": title, "body": body,
             "is_read": read is not None, "created_at": iso(created)}
            for i, rid, t, title, body, read, created in rows
        ],
    }


def mark_notifications_read(account: AccountContext, data: object) -> dict:
    ids = data.get("ids") if isinstance(data, dict) else None
    with get_db_connection() as conn:
        with conn.transaction():
            if ids is None:
                cursor = conn.execute(
                    "UPDATE notifications SET read_at = NOW() WHERE user_id = %s AND read_at IS NULL",
                    (account.user_id,),
                )
            else:
                if (not isinstance(ids, list) or len(ids) > 100
                        or any(isinstance(i, bool) or not isinstance(i, int) for i in ids)):
                    raise DeliveryError("invalid_request", 400)
                cursor = conn.execute(
                    "UPDATE notifications SET read_at = NOW() WHERE user_id = %s AND read_at IS NULL AND id = ANY(%s)",
                    (account.user_id, ids),
                )
            updated = cursor.rowcount
        unread = conn.execute(
            "SELECT COUNT(*) FROM notifications WHERE user_id = %s AND read_at IS NULL", (account.user_id,)
        ).fetchone()[0]
    return {"updated": updated, "unread_count": unread}
