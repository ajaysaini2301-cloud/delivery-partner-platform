"""OTP generation, verification, and provider integration boundaries."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Protocol

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError

from app.utils.db_connection import get_db_connection

_hasher = PasswordHasher()
OTP_TTL_MINUTES = 10
OTP_ATTEMPT_LIMIT = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_CHANNELS = ("email", "mobile")
OTP_PURPOSES = ("registration", "login")


class ProviderUnavailable(Exception):
    """A real email/SMS provider has not been configured and integrated."""


class SmsOtpAdapter(Protocol):
    """Contract for a future real SMS provider integration."""

    def send_registration_otp(self, destination: str, otp: str) -> None: ...


_sms_adapter: SmsOtpAdapter | None = None


class OtpServiceError(Exception):
    def __init__(self, code: str, status: int):
        self.code = code
        self.status = status
        super().__init__(code)


def _validate_channel_purpose(channel: str, purpose: str) -> None:
    if channel not in OTP_CHANNELS or purpose not in OTP_PURPOSES:
        raise OtpServiceError("invalid_request", 400)


def dev_otp_mode_enabled() -> bool:
    """Allow terminal-only OTPs only when both app modes explicitly say development."""
    return (
        os.getenv("DEV_MODE", "false").strip().lower() == "true"
        and os.getenv("FLASK_ENV", "").strip().lower() == "development"
        and os.getenv("APP_ENV", "").strip().lower() == "development"
    )


def _smtp_settings() -> dict[str, str | int] | None:
    host = os.getenv("SMTP_HOST", "").strip()
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    from_address = os.getenv("SMTP_FROM", "").strip() or user
    try:
        port = int(os.getenv("SMTP_PORT", "587"))
    except ValueError:
        return None
    if not host or not user or not password or not from_address or not 1 <= port <= 65535:
        return None
    return {"host": host, "port": port, "user": user, "password": password, "from_address": from_address}


def email_provider_ready() -> bool:
    return _smtp_settings() is not None


def configure_sms_adapter(adapter: SmsOtpAdapter) -> None:
    """Install a real SMS adapter during application startup when selected."""
    global _sms_adapter
    _sms_adapter = adapter


def sms_provider_ready() -> bool:
    provider_name = os.getenv("SMS_PROVIDER", "").strip().lower()
    return bool(provider_name and provider_name != "unconfigured" and _sms_adapter is not None)


def provider_ready_for_channel(channel: str) -> bool:
    """Return whether the selected OTP channel can deliver in this environment."""
    if channel not in OTP_CHANNELS:
        return False
    if dev_otp_mode_enabled():
        return True
    if channel == "email":
        return email_provider_ready()
    return sms_provider_ready()


def providers_ready() -> bool:
    return provider_ready_for_channel("email") and provider_ready_for_channel("mobile")


def send_email_otp(destination: str, otp: str, purpose: str = "registration") -> None:
    settings = _smtp_settings()
    if settings is None:
        raise ProviderUnavailable("SMTP email provider is not configured")

    message = EmailMessage()
    subject = (
        "Your Delivery Partner Platform login code"
        if purpose == "login"
        else "Your Delivery Partner Platform verification code"
    )
    message["Subject"] = subject
    message["From"] = settings["from_address"]
    message["To"] = destination
    purpose_text = "login" if purpose == "login" else "verification"
    message.set_content(
        f"Your Delivery Partner Platform {purpose_text} code is {otp}. "
        f"It expires in {OTP_TTL_MINUTES} minutes. If you did not request this code, ignore this email."
    )

    try:
        context = ssl.create_default_context()
        if settings["port"] == 465:
            with smtplib.SMTP_SSL(
                settings["host"], settings["port"], timeout=15, context=context
            ) as client:
                client.login(settings["user"], settings["password"])
                client.send_message(message)
        else:
            with smtplib.SMTP(settings["host"], settings["port"], timeout=15) as client:
                client.ehlo()
                client.starttls(context=context)
                client.ehlo()
                client.login(settings["user"], settings["password"])
                client.send_message(message)
    except (OSError, smtplib.SMTPException, TimeoutError):
        raise ProviderUnavailable("SMTP email delivery failed") from None


def send_sms_otp(destination: str, otp: str) -> None:
    if _sms_adapter is None:
        raise ProviderUnavailable("SMS provider is not configured")
    try:
        _sms_adapter.send_registration_otp(destination, otp)
    except Exception:
        raise ProviderUnavailable("SMS delivery failed") from None


def deliver_otp(channel: str, destination: str, otp: str, purpose: str = "registration") -> None:
    """Deliver through a real configured channel adapter or fail closed."""
    _validate_channel_purpose(channel, purpose)
    if dev_otp_mode_enabled():
        print(f"[DEV_MODE] {channel} {purpose} OTP: {otp}", flush=True)
        return
    if channel == "email":
        send_email_otp(destination, otp, purpose)
    else:
        send_sms_otp(destination, otp)


def issue_otp(conn, user_id: int, channel: str, destination: str, purpose: str) -> str:
    """Create one hashed OTP row for a channel/purpose; caller owns transaction."""
    _validate_channel_purpose(channel, purpose)
    now = datetime.now(timezone.utc)
    recent = conn.execute(
        """SELECT created_at FROM otp_verifications
           WHERE user_id = %s AND channel = %s AND purpose = %s
           ORDER BY created_at DESC, id DESC LIMIT 1""",
        (user_id, channel, purpose),
    ).fetchone()
    if recent and recent[0] + timedelta(seconds=OTP_RESEND_COOLDOWN_SECONDS) > now:
        raise OtpServiceError("otp_resend_cooldown", 429)
    conn.execute(
        """UPDATE otp_verifications SET verified_at = %s
           WHERE user_id = %s AND channel = %s AND purpose = %s
             AND verified_at IS NULL""",
        (now, user_id, channel, purpose),
    )
    otp = f"{secrets.randbelow(1_000_000):06d}"
    conn.execute(
        """INSERT INTO otp_verifications
               (user_id, channel, purpose, otp_hash, expires_at)
           VALUES (%s, %s, %s, %s, %s)""",
        (user_id, channel, purpose, _otp_digest(otp), now + timedelta(minutes=OTP_TTL_MINUTES)),
    )
    return otp


def request_registration_otp_resend(channel: str, destination: str) -> None:
    """Issue and deliver one replacement registration OTP, respecting cooldown."""
    if channel not in OTP_CHANNELS:
        raise OtpServiceError("invalid_request", 400)
    if not provider_ready_for_channel(channel):
        raise ProviderUnavailable("OTP delivery provider is not configured")
    if not isinstance(destination, str):
        raise OtpServiceError("invalid_request", 400)

    if channel == "email":
        lookup_sql = """SELECT id FROM users
                        WHERE LOWER(email) = %s AND is_email_verified = FALSE
                          AND account_status = 'pending_verification'"""
        normalized_destination = destination.strip().casefold()
    else:
        lookup_sql = """SELECT id FROM users
                        WHERE mobile = %s AND is_mobile_verified = FALSE
                          AND account_status = 'pending_verification'"""
        mobile = destination.strip()
        normalized_destination = ("+" if mobile.startswith("+") else "") + "".join(
            character for character in mobile if character.isdigit()
        )

    with get_db_connection() as conn:
        with conn.transaction():
            user_row = conn.execute(lookup_sql, (normalized_destination,)).fetchone()
            if user_row is None:
                raise OtpServiceError("otp_invalid", 400)
            user_id = user_row[0]
            otp = issue_otp(conn, user_id, channel, normalized_destination, "registration")

    deliver_otp(channel, normalized_destination, otp, "registration")


def _otp_digest(otp: str) -> str:
    secret = os.getenv("SECRET_KEY", "")
    if len(secret) < 32:
        raise RuntimeError("SECRET_KEY must contain at least 32 characters")
    return hmac.new(secret.encode(), otp.encode(), hashlib.sha256).hexdigest()


def verify_otp_for_user(
    user_id: int,
    channel: str,
    otp: str,
    purpose: str = "registration",
) -> tuple[bool, str | None]:
    """Verify one current OTP and update account state transactionally."""
    _validate_channel_purpose(channel, purpose)
    now = datetime.now(timezone.utc)
    with get_db_connection() as conn:
        with conn.transaction():
            row = conn.execute(
                """SELECT id, otp_hash, expires_at, attempt_count
                   FROM otp_verifications
                   WHERE user_id = %s AND channel = %s AND purpose = %s
                     AND verified_at IS NULL
                   ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE""",
                (user_id, channel, purpose),
            ).fetchone()
            if row is None:
                return False, "otp_invalid"
            otp_id, otp_hash, expires_at, attempts = row
            if expires_at <= now:
                return False, "otp_expired"
            if attempts >= OTP_ATTEMPT_LIMIT:
                return False, "otp_attempt_limit"
            conn.execute(
                "UPDATE otp_verifications SET attempt_count = attempt_count + 1 WHERE id = %s",
                (otp_id,),
            )
            try:
                valid = hmac.compare_digest(otp_hash, _otp_digest(otp))
            except RuntimeError:
                return False, "server_configuration_error"
            if not valid:
                return False, "otp_invalid"

            conn.execute(
                "UPDATE otp_verifications SET verified_at = %s WHERE id = %s",
                (now, otp_id),
            )
            if purpose == "login":
                return True, None

            verified_column = "is_email_verified" if channel == "email" else "is_mobile_verified"
            conn.execute(
                f"UPDATE users SET {verified_column} = TRUE, updated_at = %s WHERE id = %s",
                (now, user_id),
            )
            conn.execute(
                """UPDATE users SET account_status = 'active', updated_at = %s
                   WHERE id = %s AND account_status = 'pending_verification'
                     AND ((email IS NOT NULL AND is_email_verified)
                          OR (mobile IS NOT NULL AND is_mobile_verified))""",
                (now, user_id),
            )
            status_row = conn.execute(
                "SELECT account_status FROM users WHERE id = %s",
                (user_id,),
            ).fetchone()
            return True, status_row[0] if status_row else None
