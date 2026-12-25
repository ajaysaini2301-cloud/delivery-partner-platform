"""Passwordless Customer/Partner authentication operations."""

import re
import secrets
from datetime import datetime, timedelta, timezone

from psycopg2.errors import UniqueViolation

from app.services import login_throttle
from app.services.authorization import (
    AuthError,
    authenticate,
    ensure_role_assigned,
    load_account_for_session,
    load_partner_approval_status,
    token_hash,
)
from app.services.otp_service import (
    OtpServiceError,
    ProviderUnavailable,
    deliver_otp,
    dev_otp_mode_enabled,
    issue_otp,
    provider_ready_for_channel,
    verify_otp_for_user,
)
from app.utils.db_connection import get_db_connection

SESSION_TTL_DAYS = 30
_EMAIL_PATTERN = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_MOBILE_PATTERN = re.compile(r"\+?[0-9]{7,20}")
_USER_SELECT = """
    SELECT id, full_name, mobile, email, account_status,
           is_email_verified, is_mobile_verified, active_role
    FROM users
    WHERE
"""


def normalize_email(value: str) -> str:
    return value.strip().casefold()


def normalize_mobile(value: str) -> str:
    value = value.strip()
    if value.startswith("+"):
        return "+" + re.sub(r"\D", "", value[1:])
    return re.sub(r"\D", "", value)


def _optional_text(value, field: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise AuthError("invalid_registration_data")
    stripped = value.strip()
    return stripped or None


def validate_registration(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AuthError("invalid_registration_data")
    full_name = data.get("full_name")
    role = data.get("role")
    if not isinstance(full_name, str) or not isinstance(role, str):
        raise AuthError("invalid_registration_data")
    full_name = full_name.strip()
    raw_email = _optional_text(data.get("email"), "email")
    raw_mobile = _optional_text(data.get("mobile"), "mobile")
    if (raw_email is None) == (raw_mobile is None):
        raise AuthError("invalid_registration_data")

    valid_name = re.fullmatch(r"[^\W\d_]+(?:[ '-][^\W\d_]+)*", full_name, re.UNICODE)
    if not 1 <= len(full_name) <= 100 or not valid_name or role not in ("customer", "partner"):
        raise AuthError("invalid_registration_data")

    if raw_email is not None:
        email = normalize_email(raw_email)
        if not _EMAIL_PATTERN.fullmatch(email):
            raise AuthError("invalid_registration_data")
        return {
            "full_name": full_name,
            "mobile": None,
            "email": email,
            "role": role,
            "channel": "email",
            "destination": email,
        }

    raw_mobile_text = raw_mobile.strip()
    mobile = normalize_mobile(raw_mobile_text)
    valid_mobile_format = re.fullmatch(r"\+?[0-9\s().-]+", raw_mobile_text)
    if not valid_mobile_format or not _MOBILE_PATTERN.fullmatch(mobile):
        raise AuthError("invalid_registration_data")
    return {
        "full_name": full_name,
        "mobile": mobile,
        "email": None,
        "role": role,
        "channel": "mobile",
        "destination": mobile,
    }


def register_user(data: dict) -> dict:
    values = validate_registration(data)
    channel = values["channel"]
    destination = values["destination"]
    if not provider_ready_for_channel(channel):
        raise AuthError("otp_delivery_unavailable", 503)
    try:
        with get_db_connection() as conn:
            with conn.transaction():
                if channel == "email":
                    duplicate = conn.execute(
                        "SELECT 1 FROM users WHERE LOWER(email) = %s LIMIT 1",
                        (values["email"],),
                    ).fetchone()
                else:
                    duplicate = conn.execute(
                        "SELECT 1 FROM users WHERE mobile = %s LIMIT 1",
                        (values["mobile"],),
                    ).fetchone()
                if duplicate:
                    raise AuthError("account_already_exists", 409)
                row = conn.execute(
                    """INSERT INTO users (full_name, mobile, email)
                       VALUES (%s, %s, %s) RETURNING id""",
                    (values["full_name"], values["mobile"], values["email"]),
                ).fetchone()
                user_id = row[0]
                conn.execute("INSERT INTO user_roles (user_id, role) VALUES (%s, %s)", (user_id, values["role"]))
                # Active role is account-wide. Customer accounts start active;
                # partner-only accounts stay without an active role until the
                # partner approval flow permits partner activation.
                if values["role"] == "customer":
                    conn.execute(
                        "UPDATE users SET active_role = 'customer' WHERE id = %s",
                        (user_id,),
                    )
                otp = issue_otp(conn, user_id, channel, destination, "registration")
        try:
            deliver_otp(channel, destination, otp, "registration")
        except ProviderUnavailable:
            raise AuthError("otp_delivery_unavailable", 503) from None
        if dev_otp_mode_enabled():
            return {
                "message": "Registration created. Check the backend terminal for the development verification code.",
                "channel": channel,
            }
        return {
            "message": (
                "Registration created. Verification code sent to your email."
                if channel == "email"
                else "Registration created. Verification code sent to your mobile number."
            ),
            "channel": channel,
        }
    except UniqueViolation:
        raise AuthError("account_already_exists", 409) from None
    except OtpServiceError as exc:
        raise AuthError(exc.code, exc.status) from None


def parse_login_identifier(identifier) -> tuple[str, str]:
    if not isinstance(identifier, str):
        raise AuthError("invalid_credentials", 401)
    raw = identifier.strip()
    if not raw:
        raise AuthError("invalid_credentials", 401)
    if "@" in raw:
        normalized = normalize_email(raw)
        if not _EMAIL_PATTERN.fullmatch(normalized):
            raise AuthError("invalid_credentials", 401)
        return "email", normalized
    normalized = normalize_mobile(raw)
    if not _MOBILE_PATTERN.fullmatch(normalized):
        raise AuthError("invalid_credentials", 401)
    return "mobile", normalized


def _lookup_user_by_identifier(conn, channel: str, normalized: str):
    predicate = "LOWER(email) = %s" if channel == "email" else "mobile = %s"
    return conn.execute(_USER_SELECT + predicate, (normalized,)).fetchone()


def _ensure_login_account(user_row, channel: str) -> None:
    status = user_row[4]
    email_ok, mobile_ok = user_row[5], user_row[6]
    if status in ("suspended", "disabled"):
        raise AuthError("account_unavailable", 403)
    if status != "active":
        raise AuthError("account_not_verified", 403)
    if (channel == "email" and not email_ok) or (channel == "mobile" and not mobile_ok):
        raise AuthError("account_not_verified", 403)


def request_login_otp(identifier) -> dict:
    channel, normalized = parse_login_identifier(identifier)
    login_throttle.check("user", normalized)
    if not provider_ready_for_channel(channel):
        raise AuthError("otp_delivery_unavailable", 503)
    with get_db_connection() as conn:
        user = _lookup_user_by_identifier(conn, channel, normalized)
    if user is None:
        login_throttle.record_failure("user", normalized)
        raise AuthError("invalid_credentials", 401)
    _ensure_login_account(user, channel)
    try:
        with get_db_connection() as conn:
            with conn.transaction():
                otp = issue_otp(conn, user[0], channel, normalized, "login")
    except OtpServiceError as exc:
        raise AuthError(exc.code, exc.status) from None
    try:
        deliver_otp(channel, normalized, otp, "login")
    except ProviderUnavailable:
        raise AuthError("otp_delivery_unavailable", 503) from None
    if dev_otp_mode_enabled():
        return {
            "message": "Login code generated. Check the backend terminal for the development verification code.",
            "channel": channel,
        }
    return {
        "message": (
            "Login code sent to your email."
            if channel == "email"
            else "Login code sent to your mobile number."
        ),
        "channel": channel,
    }


def verify_login_otp(identifier, otp) -> tuple[str, dict]:
    channel, normalized = parse_login_identifier(identifier)
    if not isinstance(otp, str) or not otp.isdigit() or len(otp) != 6:
        raise AuthError("invalid_verification_data", 400)
    login_throttle.check("user", normalized)
    with get_db_connection() as conn:
        user = _lookup_user_by_identifier(conn, channel, normalized)
    if user is None:
        login_throttle.record_failure("user", normalized)
        raise AuthError("otp_invalid", 400)
    _ensure_login_account(user, channel)
    verified, result = verify_otp_for_user(user[0], channel, otp, "login")
    if not verified:
        login_throttle.record_failure("user", normalized)
        if result == "server_configuration_error":
            raise AuthError("server_configuration_error", 500)
        raise AuthError(result or "otp_invalid", 400)

    with get_db_connection() as conn:
        with conn.transaction():
            roles = [
                row[0]
                for row in conn.execute(
                    "SELECT role FROM user_roles WHERE user_id = %s ORDER BY role",
                    (user[0],),
                ).fetchall()
            ]
            active_role = user[7]
            if active_role is None and "customer" in roles:
                active_role = "customer"
                conn.execute(
                    "UPDATE users SET active_role = 'customer', updated_at = NOW() WHERE id = %s",
                    (user[0],),
                )
            partner_approval_status = (
                load_partner_approval_status(conn, user[0]) if "partner" in roles else None
            )
            token = secrets.token_urlsafe(48)
            conn.execute(
                """INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
                   VALUES (%s, %s, %s)""",
                (user[0], token_hash(token), datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)),
            )
    return token, {
        "id": user[0],
        "full_name": user[1],
        "mobile": user[2],
        "email": user[3],
        "roles": roles,
        "active_role": active_role,
        "partner_approval_status": partner_approval_status,
    }


def current_user(token: str):
    return authenticate(token).as_user()


def logout_user(token: str) -> None:
    with get_db_connection() as conn:
        conn.execute("UPDATE user_sessions SET revoked_at = NOW() WHERE session_token_hash = %s AND revoked_at IS NULL", (token_hash(token),))


def switch_role(token: str, role: str) -> dict:
    if role not in ("customer", "partner"):
        raise AuthError("invalid_role")
    with get_db_connection() as conn:
        with conn.transaction():
            account = load_account_for_session(conn, token_hash(token), lock=True)
            if account is None:
                raise AuthError("unauthenticated", 401)
            ensure_role_assigned(account, role)
            if role == "partner" and account.partner_approval_status != "approved":
                raise AuthError("partner_approval_required", 403)
            conn.execute(
                "UPDATE users SET active_role=%s, updated_at=NOW() WHERE id=%s",
                (role, account.user_id),
            )
            return {"active_role": role}


def add_partner_role(token: str) -> dict:
    """Assign partner capability to an active Customer without switching roles.

    Approval remains required before the active role can become partner; the
    customer role and active_role stay unchanged.
    """
    with get_db_connection() as conn:
        with conn.transaction():
            account = load_account_for_session(conn, token_hash(token), lock=True)
            if account is None:
                raise AuthError("unauthenticated", 401)
            if account.active_role != "customer" or "customer" not in account.roles:
                raise AuthError("customer_role_required", 403)
            if "partner" not in account.roles:
                conn.execute(
                    """INSERT INTO user_roles (user_id, role)
                       VALUES (%s, 'partner')
                       ON CONFLICT (user_id, role) DO NOTHING""",
                    (account.user_id,),
                )
            updated = load_account_for_session(conn, token_hash(token), lock=True)
            return updated.as_user()
