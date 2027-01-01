"""Admin provisioning, authentication and Partner application review services."""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError
from psycopg2.errors import UniqueViolation

from app.services import catalog_service, login_throttle, partner_kyc_service
from app.services.auth_service import normalize_email, normalize_mobile
from app.services.authorization import (
    AdminContext,
    admin_token_hash,
)
from app.services.partner_kyc_service import (
    ALL_KYC_STATUSES,
    SUPPORTED_DOCUMENT_TYPES,
    PartnerKycError,
)
from app.utils.db_connection import get_db_connection
from app.utils.upload_storage import PrivateStorageError, read_private_file

ADMIN_SESSION_TTL_HOURS = 12
DEFAULT_PAGE_LIMIT = 20
MAX_PAGE_LIMIT = 50
_DOCUMENT_EXTENSIONS = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
}
_password_hasher = PasswordHasher()


class AdminError(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code = code
        self.status = status
        super().__init__(code)


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def _validate_admin_provisioning(full_name, email, mobile, password) -> dict:
    if not all(isinstance(value, str) for value in (full_name, email, mobile, password)):
        raise AdminError("invalid_admin_data", 400)
    full_name = full_name.strip()
    raw_mobile = mobile.strip()
    email = normalize_email(email)
    mobile = normalize_mobile(mobile)
    valid_name = re.fullmatch(r"[^\W\d_]+(?:[ '-][^\W\d_]+)*", full_name, re.UNICODE)
    valid_mobile_format = re.fullmatch(r"\+?[0-9\s().-]+", raw_mobile)
    if (
        not 1 <= len(full_name) <= 100
        or not valid_name
        or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)
        or not valid_mobile_format
        or not 7 <= len(mobile.lstrip("+")) <= 20
        or not re.fullmatch(r"\+?[0-9]+", mobile)
        or not 12 <= len(password) <= 256
    ):
        raise AdminError("invalid_admin_data", 400)
    return {
        "full_name": full_name,
        "email": email,
        "mobile": mobile,
        "password": password,
    }


def provision_admin(full_name: str, email: str, mobile: str, password: str) -> dict:
    """Create an active Admin capability for a new internal account.

    Intended for the CLI provisioning command only. Admin accounts are not added
    to public `user_roles`; the Admin capability lives in `admin_users`.
    """
    values = _validate_admin_provisioning(full_name, email, mobile, password)
    password_hash = _password_hasher.hash(values["password"])
    try:
        with get_db_connection() as conn:
            with conn.transaction():
                duplicate = conn.execute(
                    "SELECT 1 FROM users WHERE LOWER(email) = %s OR mobile = %s LIMIT 1",
                    (values["email"], values["mobile"]),
                ).fetchone()
                if duplicate:
                    raise AdminError("admin_already_exists", 409)
                row = conn.execute(
                    """INSERT INTO users
                           (full_name, mobile, email, password_hash, account_status,
                            is_email_verified, is_mobile_verified)
                       VALUES (%s, %s, %s, %s, 'active', TRUE, TRUE)
                       RETURNING id""",
                    (
                        values["full_name"],
                        values["mobile"],
                        values["email"],
                        password_hash,
                    ),
                ).fetchone()
                user_id = row[0]
                conn.execute(
                    "INSERT INTO admin_users (user_id) VALUES (%s)",
                    (user_id,),
                )
        return {
            "id": user_id,
            "full_name": values["full_name"],
            "email": values["email"],
            "mobile": values["mobile"],
        }
    except UniqueViolation:
        raise AdminError("admin_already_exists", 409) from None


def login_admin(identifier: str, password: str) -> tuple[str, AdminContext]:
    if not isinstance(identifier, str) or not isinstance(password, str):
        raise AdminError("invalid_admin_credentials", 401)
    identifier = identifier.strip()
    if not identifier or not password:
        raise AdminError("invalid_admin_credentials", 401)
    normalized = normalize_email(identifier) if "@" in identifier else normalize_mobile(identifier)
    login_throttle.check("admin", normalized)
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT u.id, u.full_name, u.email, u.mobile, u.password_hash,
                      u.account_status, u.is_email_verified, u.is_mobile_verified,
                      a.is_active
               FROM users u
               JOIN admin_users a ON a.user_id = u.id
               WHERE LOWER(u.email) = %s OR u.mobile = %s""",
            (normalized, normalized),
        ).fetchone()
        if not row:
            login_throttle.record_failure("admin", normalized)
            raise AdminError("invalid_admin_credentials", 401)
        user_id, full_name, email, mobile, password_hash, status, email_ok, mobile_ok, admin_active = row
        if not password_hash:
            login_throttle.record_failure("admin", normalized)
            raise AdminError("invalid_admin_credentials", 401)
        try:
            _password_hasher.verify(password_hash, password)
        except (VerificationError, VerifyMismatchError):
            login_throttle.record_failure("admin", normalized)
            raise AdminError("invalid_admin_credentials", 401) from None
        if status != "active" or not admin_active or not email_ok or not mobile_ok:
            raise AdminError("admin_access_denied", 403)
        token = secrets.token_urlsafe(48)
        conn.execute(
            """INSERT INTO admin_sessions (admin_user_id, session_token_hash, expires_at)
               VALUES (%s, %s, %s)""",
            (
                user_id,
                admin_token_hash(token),
                datetime.now(timezone.utc) + timedelta(hours=ADMIN_SESSION_TTL_HOURS),
            ),
        )
        return token, AdminContext(
            admin_user_id=user_id,
            full_name=full_name,
            email=email,
            mobile=mobile,
        )


def logout_admin(token: str | None) -> None:
    if not token:
        return
    with get_db_connection() as conn:
        conn.execute(
            """UPDATE admin_sessions
               SET revoked_at = NOW()
               WHERE session_token_hash = %s AND revoked_at IS NULL""",
            (admin_token_hash(token),),
        )


def _parse_status_filter(status) -> str | None:
    if status is None:
        return None
    if not isinstance(status, str):
        raise AdminError("invalid_filter", 400)
    status = status.strip()
    if not status:
        return None
    if status not in ALL_KYC_STATUSES:
        raise AdminError("invalid_filter", 400)
    return status


def _parse_search(search) -> str | None:
    if search is None:
        return None
    if not isinstance(search, str):
        raise AdminError("invalid_filter", 400)
    search = search.strip()
    if not search:
        return None
    if len(search) > 100:
        raise AdminError("invalid_filter", 400)
    return search


def _parse_pagination_value(raw, default: int, minimum: int, maximum: int) -> int:
    if raw is None or raw == "":
        return default
    if isinstance(raw, bool):
        raise AdminError("invalid_pagination", 400)
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        raise AdminError("invalid_pagination", 400) from None
    if value < minimum or value > maximum:
        raise AdminError("invalid_pagination", 400)
    return value


def _like_pattern(search: str) -> str:
    escaped = search.lower().replace("!", "!!").replace("%", "!%").replace("_", "!_")
    return f"%{escaped}%"


def _application_search_clause(search: str) -> tuple[str, list[object]]:
    pattern = _like_pattern(search)
    return (
        """(LOWER(u.full_name) LIKE %s ESCAPE '!'
             OR LOWER(u.email) LIKE %s ESCAPE '!'
             OR LOWER(u.mobile) LIKE %s ESCAPE '!'
             OR CAST(p.user_id AS TEXT) = %s)""",
        [pattern, pattern, pattern, search],
    )


def list_partner_applications(status=None, search=None, limit=None, offset=None) -> dict:
    status_filter = _parse_status_filter(status)
    search_filter = _parse_search(search)
    limit_value = _parse_pagination_value(limit, DEFAULT_PAGE_LIMIT, 1, MAX_PAGE_LIMIT)
    offset_value = _parse_pagination_value(offset, 0, 0, 1_000_000)

    where_clauses: list[str] = []
    params: list[object] = []
    if status_filter is not None:
        where_clauses.append("p.kyc_status = %s")
        params.append(status_filter)
    if search_filter is not None:
        search_clause, search_params = _application_search_clause(search_filter)
        where_clauses.append(search_clause)
        params.extend(search_params)
    where_sql = " AND ".join(where_clauses) if where_clauses else "TRUE"

    with get_db_connection() as conn:
        total = conn.execute(
            f"""SELECT COUNT(*)
                FROM partner_profiles p
                JOIN users u ON u.id = p.user_id
                WHERE {where_sql}""",
            params,
        ).fetchone()[0]
        rows = conn.execute(
            f"""SELECT p.user_id, u.full_name, u.email, u.mobile, p.city, p.state,
                       p.kyc_status, p.approval_status, p.submitted_at, p.updated_at,
                       (p.profile_photo_storage_key IS NOT NULL) AS has_profile_photo,
                       ps.approval_status AS service_approval_status
                FROM partner_profiles p
                JOIN users u ON u.id = p.user_id
                LEFT JOIN partner_services ps ON ps.partner_id = p.user_id
                WHERE {where_sql}
                ORDER BY p.submitted_at DESC NULLS LAST, p.updated_at DESC, p.user_id DESC
                LIMIT %s OFFSET %s""",
            [*params, limit_value, offset_value],
        ).fetchall()

    items = [
        {
            "user_id": row[0],
            "full_name": row[1],
            "email": row[2],
            "mobile": row[3],
            "city": row[4],
            "state": row[5],
            "kyc_status": row[6],
            "approval_status": row[7],
            "submitted_at": _iso(row[8]),
            "updated_at": _iso(row[9]),
            "has_profile_photo": bool(row[10]),
            "service_approval_status": row[11],
        }
        for row in rows
    ]
    return {
        "items": items,
        "pagination": {
            "total": total,
            "limit": limit_value,
            "offset": offset_value,
            "has_more": offset_value + len(items) < total,
        },
        "filters": {
            "status": status_filter,
            "search": search_filter,
        },
    }


def get_partner_application_summary(search=None) -> dict:
    search_filter = _parse_search(search)
    where_clauses: list[str] = []
    params: list[object] = []
    if search_filter is not None:
        search_clause, search_params = _application_search_clause(search_filter)
        where_clauses.append(search_clause)
        params.extend(search_params)
    where_sql = " AND ".join(where_clauses) if where_clauses else "TRUE"

    status_counts = {status: 0 for status in ALL_KYC_STATUSES}
    with get_db_connection() as conn:
        rows = conn.execute(
            f"""SELECT p.kyc_status, COUNT(*)
                FROM partner_profiles p
                JOIN users u ON u.id = p.user_id
                WHERE {where_sql}
                GROUP BY p.kyc_status""",
            params,
        ).fetchall()
    for status, count in rows:
        if status in status_counts:
            status_counts[status] = int(count)
    return {
        "status_counts": status_counts,
        "total": sum(status_counts.values()),
        "search": search_filter,
    }


def _validate_user_id(user_id: int) -> int:
    if isinstance(user_id, bool) or not isinstance(user_id, int) or user_id < 1:
        raise AdminError("partner_application_not_found", 404)
    return user_id


def get_partner_application_detail(user_id: int) -> dict:
    user_id = _validate_user_id(user_id)
    with get_db_connection() as conn:
        profile_row = conn.execute(
            """SELECT p.user_id, u.full_name, u.email, u.mobile,
                      p.date_of_birth, p.gender, p.address_line, p.city, p.state, p.pincode,
                      p.profile_photo_mime_type, p.profile_photo_size_bytes,
                      p.profile_photo_updated_at, (p.profile_photo_storage_key IS NOT NULL),
                      p.kyc_status, p.approval_status, p.submitted_at,
                      p.created_at, p.updated_at
               FROM partner_profiles p
               JOIN users u ON u.id = p.user_id
               WHERE p.user_id = %s""",
            (user_id,),
        ).fetchone()
        if profile_row is None:
            raise AdminError("partner_application_not_found", 404)
        document_rows = conn.execute(
            """SELECT id, document_type, version, mime_type, file_size_bytes,
                      document_number_hash IS NOT NULL AS has_document_number, uploaded_at
               FROM partner_kyc_documents
               WHERE partner_profile_id = %s AND is_current = TRUE
               ORDER BY CASE document_type
                            WHEN 'aadhaar' THEN 1
                            WHEN 'pan' THEN 2
                            ELSE 3
                        END""",
            (user_id,),
        ).fetchall()
        review_rows = conn.execute(
            """SELECT r.id, r.reviewer_user_id, u.full_name, r.from_kyc_status,
                      r.to_kyc_status, r.reason, r.required_document_types, r.created_at
               FROM partner_approval_reviews r
               JOIN users u ON u.id = r.reviewer_user_id
               WHERE r.partner_profile_id = %s
               ORDER BY r.created_at DESC, r.id DESC""",
            (user_id,),
        ).fetchall()
        service = catalog_service.service_for_partner(conn, user_id)

    kyc_status = profile_row[14]
    if kyc_status == "submitted":
        allowed_targets = ["under_review"]
    elif kyc_status == "under_review":
        allowed_targets = ["approved", "rejected", "resubmission_required"]
    else:
        allowed_targets = []

    documents = [
        {
            "id": row[0],
            "document_type": row[1],
            "version": row[2],
            "mime_type": row[3],
            "file_size_bytes": row[4],
            "has_document_number": bool(row[5]),
            "uploaded_at": _iso(row[6]),
        }
        for row in document_rows
    ]
    reviews = [
        {
            "id": row[0],
            "reviewer_user_id": row[1],
            "reviewer_full_name": row[2],
            "from_status": row[3],
            "to_status": row[4],
            "reason": row[5],
            "required_document_types": list(row[6] or []),
            "created_at": _iso(row[7]),
        }
        for row in review_rows
    ]
    return {
        "user_id": profile_row[0],
        "account": {
            "full_name": profile_row[1],
            "email": profile_row[2],
            "mobile": profile_row[3],
        },
        "profile": {
            "date_of_birth": profile_row[4].isoformat() if profile_row[4] is not None else None,
            "gender": profile_row[5],
            "address_line": profile_row[6],
            "city": profile_row[7],
            "state": profile_row[8],
            "pincode": profile_row[9],
            "has_profile_photo": bool(profile_row[13]),
            "profile_photo_mime_type": profile_row[10],
            "profile_photo_size_bytes": profile_row[11],
            "profile_photo_updated_at": _iso(profile_row[12]),
        },
        "kyc": {
            "status": kyc_status,
            "approval_status": profile_row[15],
            "submitted_at": _iso(profile_row[16]),
            "required_document_types": partner_kyc_service.required_document_types(),
            "supported_document_types": list(SUPPORTED_DOCUMENT_TYPES),
            "documents": documents,
        },
        "service": service,
        "reviews": reviews,
        "allowed_review_targets": allowed_targets,
        "created_at": _iso(profile_row[17]),
        "updated_at": _iso(profile_row[18]),
    }


def get_partner_photo_file(user_id: int) -> dict:
    user_id = _validate_user_id(user_id)
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT profile_photo_mime_type, profile_photo_storage_key
               FROM partner_profiles WHERE user_id = %s""",
            (user_id,),
        ).fetchone()
    if row is None:
        raise AdminError("partner_application_not_found", 404)
    mime_type, storage_key = row
    if not storage_key:
        raise AdminError("profile_photo_not_found", 404)
    try:
        data = read_private_file(storage_key)
    except PrivateStorageError:
        raise AdminError("profile_photo_unavailable", 404) from None
    return {
        "data": data,
        "mime_type": mime_type or "application/octet-stream",
        "download_name": f"partner-{user_id}-profile-photo",
    }


def get_partner_document_file(user_id: int, document_id: int) -> dict:
    user_id = _validate_user_id(user_id)
    if isinstance(document_id, bool) or not isinstance(document_id, int) or document_id < 1:
        raise AdminError("document_not_found", 404)
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT d.document_type, d.version, d.mime_type, d.file_storage_key
               FROM partner_kyc_documents d
               JOIN partner_profiles p ON p.user_id = d.partner_profile_id
               WHERE d.id = %s AND p.user_id = %s""",
            (document_id, user_id),
        ).fetchone()
    if row is None:
        raise AdminError("document_not_found", 404)
    try:
        data = read_private_file(row[3])
    except PrivateStorageError:
        raise AdminError("document_file_unavailable", 404) from None
    extension = _DOCUMENT_EXTENSIONS.get(row[2], "")
    return {
        "data": data,
        "mime_type": row[2],
        "download_name": f"{row[0]}-{document_id}-v{row[1]}{extension}",
    }


def review_partner_application(admin_user_id: int, partner_user_id: int, payload) -> dict:
    if not isinstance(payload, dict):
        raise PartnerKycError("invalid_review_data", 400)
    if "reviewer_user_id" in payload or "reviewer_id" in payload:
        raise PartnerKycError("invalid_review_data", 400)
    target_status = payload.get("target_status")
    reason = payload.get("reason")
    required_documents = payload.get("required_document_types", [])
    review = partner_kyc_service.review_transition(
        admin_user_id,
        partner_user_id,
        target_status,
        reason=reason,
        required_document_types=required_documents,
    )
    return {
        "review": review,
        "application": get_partner_application_detail(partner_user_id),
    }


def get_dashboard_stats() -> dict:
    """Read-only platform overview for the Admin dashboard (counts plus short recent lists)."""
    with get_db_connection() as conn:
        one = lambda sql: int(conn.execute(sql).fetchone()[0])  # noqa: E731
        customers = one("SELECT COUNT(*) FROM user_roles WHERE role = 'customer'")
        partners = one("SELECT COUNT(*) FROM partner_profiles")
        approved_partners = one("SELECT COUNT(*) FROM partner_profiles WHERE approval_status = 'approved'")
        online_partners = one(
            """SELECT COUNT(*) FROM partner_availability a
               JOIN partner_profiles p ON p.user_id = a.user_id AND p.approval_status = 'approved'
               WHERE a.status = 'online'"""
        )
        kyc_waiting = one("SELECT COUNT(*) FROM partner_profiles WHERE kyc_status IN ('submitted', 'under_review')")
        services_pending = one("SELECT COUNT(*) FROM partner_services WHERE approval_status = 'pending'")
        services_approved = one("SELECT COUNT(*) FROM partner_services WHERE approval_status = 'approved'")
        reports_open = one("SELECT COUNT(*) FROM problem_reports WHERE status = 'open'")

        request_counts = {
            status: int(count)
            for status, count in conn.execute(
                "SELECT status, COUNT(*) FROM delivery_requests GROUP BY status"
            ).fetchall()
        }
        daily = {
            day.isoformat(): int(count)
            for day, count in conn.execute(
                """SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*)
                   FROM delivery_requests
                   WHERE created_at >= NOW() - INTERVAL '7 days'
                   GROUP BY day"""
            ).fetchall()
        }
        today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
        requests_last_7_days = []
        for offset in range(6, -1, -1):
            day = (today - timedelta(days=offset)).isoformat()
            requests_last_7_days.append({"date": day, "count": daily.get(day, 0)})

        recent_applications = [
            {"user_id": uid, "full_name": name, "kyc_status": status, "submitted_at": _iso(submitted)}
            for uid, name, status, submitted in conn.execute(
                """SELECT p.user_id, u.full_name, p.kyc_status, p.submitted_at
                   FROM partner_profiles p JOIN users u ON u.id = p.user_id
                   WHERE p.kyc_status IN ('submitted', 'under_review')
                   ORDER BY p.submitted_at ASC NULLS LAST LIMIT 5"""
            ).fetchall()
        ]
        recent_services = [
            {"id": sid, "service_name": name, "partner_name": pname, "service_mode": mode,
             "submitted_at": _iso(submitted)}
            for sid, name, pname, mode, submitted in conn.execute(
                """SELECT s.id, s.service_name, u.full_name, s.service_mode, s.submitted_at
                   FROM partner_services s JOIN users u ON u.id = s.partner_id
                   WHERE s.approval_status = 'pending'
                   ORDER BY s.submitted_at ASC LIMIT 5"""
            ).fetchall()
        ]

    total_requests = sum(request_counts.values())
    return {
        "users": {"customers": customers, "partners": partners, "approved_partners": approved_partners,
                  "online_partners": online_partners},
        "queues": {"kyc_waiting": kyc_waiting, "services_pending": services_pending, "reports_open": reports_open,
                   "services_approved": services_approved},
        "requests": {
            "total": total_requests,
            "by_status": request_counts,
            "last_7_days": requests_last_7_days,
        },
        "recent_applications": recent_applications,
        "recent_services": recent_services,
    }
