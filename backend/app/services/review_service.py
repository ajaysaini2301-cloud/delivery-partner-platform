"""Customer reviews of completed work and "Report a problem" records for Admin review.

Reviews come only from completed requests on the platform (one per request, no
edits). Problem reports are stored for Admin follow-up; dispute mediation,
refunds and penalties are intentionally not implemented.
"""

from __future__ import annotations

from app.services import delivery_service
from app.services.authorization import AccountContext
from app.services.delivery_common import DeliveryError, clean_text, iso, notify, record_event
from app.utils.db_connection import get_db_connection

MAX_OPEN_REPORTS_PER_REQUEST = 3
REPORT_PAGE_MAX = 50


def submit_review(account: AccountContext, request_id: int, data: object) -> dict:
    data = data if isinstance(data, dict) else {}
    rating = data.get("rating")
    if isinstance(rating, bool) or not isinstance(rating, int) or not 1 <= rating <= 5:
        raise DeliveryError("invalid_rating", 400)
    comment = clean_text(data.get("comment"), max_len=1000, code="invalid_comment", required=False)
    with get_db_connection() as conn:
        with conn.transaction():
            delivery_service.sweep(conn)
            request = delivery_service.load(conn, request_id, lock=True)
            if request["customer_id"] != account.user_id:
                raise DeliveryError("request_not_found", 404)
            if request["status"] != "completed" or request["partner_id"] is None:
                raise DeliveryError("review_not_allowed", 409)
            exists = conn.execute("SELECT 1 FROM service_reviews WHERE request_id = %s", (request_id,)).fetchone()
            if exists is not None:
                raise DeliveryError("review_exists", 409)
            conn.execute(
                """INSERT INTO service_reviews (request_id, partner_id, customer_id, rating, comment)
                   VALUES (%s, %s, %s, %s, %s)""",
                (request_id, request["partner_id"], account.user_id, rating, comment),
            )
            record_event(conn, request_id, account.user_id, "review_submitted", {"rating": rating})
            notify(conn, request["partner_id"], request_id, "review_submitted", "New review",
                   f"The customer rated request #{request_id} {rating}/5.")
    return delivery_service.get_delivery(account, request_id)


def report_problem(account: AccountContext, request_id: int, data: object) -> dict:
    reason = clean_text(data.get("reason") if isinstance(data, dict) else None,
                        min_len=10, max_len=1000, code="invalid_reason")
    with get_db_connection() as conn:
        with conn.transaction():
            request = delivery_service.load(conn, request_id, lock=True)
            if account.user_id == request["customer_id"]:
                role = "customer"
            elif account.user_id == request["partner_id"]:
                role = "partner"
            else:
                raise DeliveryError("request_not_found", 404)
            if request["partner_id"] is None:
                raise DeliveryError("report_not_allowed", 409)
            open_reports = conn.execute(
                """SELECT COUNT(*) FROM problem_reports
                   WHERE request_id = %s AND reporter_user_id = %s AND status = 'open'""",
                (request_id, account.user_id),
            ).fetchone()[0]
            if open_reports >= MAX_OPEN_REPORTS_PER_REQUEST:
                raise DeliveryError("too_many_reports", 429)
            report_id = conn.execute(
                """INSERT INTO problem_reports (request_id, reporter_user_id, reporter_role, reason)
                   VALUES (%s, %s, %s, %s) RETURNING id""",
                (request_id, account.user_id, role, reason),
            ).fetchone()[0]
    return {"report_id": report_id, "status": "open"}


# --------------------------------------------------------------------------- admin
def list_reports(status, limit, offset) -> dict:
    if status not in (None, "", "open", "reviewed"):
        raise DeliveryError("invalid_status_filter", 400)
    try:
        limit = int(limit) if limit not in (None, "") else 20
        offset = int(offset) if offset not in (None, "") else 0
    except (TypeError, ValueError) as exc:
        raise DeliveryError("invalid_pagination", 400) from exc
    if not 1 <= limit <= REPORT_PAGE_MAX or offset < 0:
        raise DeliveryError("invalid_pagination", 400)
    clause, params = "", []
    if status:
        clause, params = "WHERE pr.status = %s", [status]
    with get_db_connection() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM problem_reports pr {clause}", params).fetchone()[0]
        rows = conn.execute(
            f"""SELECT pr.id, pr.request_id, pr.reporter_role, u.full_name, pr.reason, pr.status, pr.admin_note,
                       pr.created_at, pr.reviewed_at,
                       CASE WHEN d.location_model = 'route' THEN 'Pickup & drop' ELSE 'On-site work' END, d.status
                FROM problem_reports pr
                JOIN users u ON u.id = pr.reporter_user_id
                JOIN delivery_requests d ON d.id = pr.request_id
                {clause}
                ORDER BY pr.created_at DESC, pr.id DESC LIMIT %s OFFSET %s""",
            params + [limit, offset],
        ).fetchall()
    items = [
        {"id": i, "request_id": rid, "reporter_role": role, "reporter_name": name, "reason": reason,
         "status": st, "admin_note": note, "created_at": iso(created), "reviewed_at": iso(reviewed),
         "service_label": category, "request_status": request_status}
        for i, rid, role, name, reason, st, note, created, reviewed, category, request_status in rows
    ]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


def review_report(admin_user_id: int, report_id: int, data: object) -> dict:
    note = clean_text(data.get("note") if isinstance(data, dict) else None, max_len=1000,
                      code="invalid_note", required=False)
    with get_db_connection() as conn:
        with conn.transaction():
            row = conn.execute("SELECT status FROM problem_reports WHERE id = %s FOR UPDATE", (report_id,)).fetchone()
            if row is None:
                raise DeliveryError("report_not_found", 404)
            if row[0] != "open":
                raise DeliveryError("report_already_reviewed", 409)
            conn.execute(
                """UPDATE problem_reports SET status = 'reviewed', reviewed_by_admin_id = %s, admin_note = %s,
                       reviewed_at = NOW() WHERE id = %s""",
                (admin_user_id, note, report_id),
            )
    return {"id": report_id, "status": "reviewed", "admin_note": note}
