"""Reusable backend authentication and authorization primitives.

Protected operations authenticate the session cookie and authorize against
fresh account state loaded from PostgreSQL. Frontend-supplied roles, approval
status or assignment state are never trusted.
"""

import hashlib
import hmac
import os
from dataclasses import dataclass

from app.utils.db_connection import get_db_connection

SESSION_COOKIE = "dpp_session"
ADMIN_SESSION_COOKIE = "dpp_admin_session"
ALLOWED_ROLES = ("customer", "partner")


class AuthError(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code, self.status = code, status
        super().__init__(code)


@dataclass(frozen=True)
class AccountContext:
    user_id: int
    full_name: str
    email: str | None
    mobile: str | None
    roles: tuple[str, ...]
    active_role: str | None
    partner_approval_status: str | None = None

    def as_user(self) -> dict:
        return {
            "id": self.user_id,
            "full_name": self.full_name,
            "mobile": self.mobile,
            "email": self.email,
            "roles": list(self.roles),
            "active_role": self.active_role,
            "partner_approval_status": self.partner_approval_status,
        }


@dataclass(frozen=True)
class AdminContext:
    admin_user_id: int
    full_name: str
    email: str
    mobile: str

    def as_admin(self) -> dict:
        return {
            "id": self.admin_user_id,
            "full_name": self.full_name,
            "email": self.email,
            "mobile": self.mobile,
        }


def token_hash(token: str) -> str:
    key = os.getenv("SECRET_KEY", "").encode()
    if len(key) < 32:
        raise AuthError("server_configuration_error", 500)
    return hmac.new(key, token.encode(), hashlib.sha256).hexdigest()


def admin_token_hash(token: str) -> str:
    key = os.getenv("SECRET_KEY", "").encode()
    if len(key) < 32:
        raise AuthError("server_configuration_error", 500)
    payload = f"admin-session:{token}".encode()
    return hmac.new(key, payload, hashlib.sha256).hexdigest()


def load_partner_approval_status(conn, user_id: int) -> str | None:
    """Return the stored partner approval status, or None without a profile.

    Approval is granted only by the internal KYC review transition, which keeps
    partner_profiles.approval_status aligned with the approved/rejected KYC
    states. Pending, draft, submitted, under-review and resubmission-required
    profiles all remain on the non-approved pending status.
    """
    row = conn.execute(
        "SELECT approval_status FROM partner_profiles WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    return row[0] if row else None


def load_account_for_session(conn, session_token_hash: str, *, lock: bool = False) -> AccountContext | None:
    """Load the account behind an active session or return None if invalid."""
    lock_clause = " FOR UPDATE OF u" if lock else ""
    row = conn.execute(
        """SELECT u.id, u.full_name, u.mobile, u.email, u.account_status, u.active_role
           FROM user_sessions s JOIN users u ON u.id = s.user_id
           WHERE s.session_token_hash = %s AND s.revoked_at IS NULL AND s.expires_at > NOW()"""
        + lock_clause,
        (session_token_hash,),
    ).fetchone()
    if not row:
        return None
    user_id, full_name, mobile, email, status, active_role = row
    if status != "active":
        raise AuthError("account_unavailable", 403)
    roles = tuple(
        role_row[0]
        for role_row in conn.execute(
            "SELECT role FROM user_roles WHERE user_id = %s ORDER BY role",
            (user_id,),
        ).fetchall()
    )
    partner_status = load_partner_approval_status(conn, user_id) if "partner" in roles else None
    return AccountContext(
        user_id=user_id,
        full_name=full_name,
        email=email,
        mobile=mobile,
        roles=roles,
        active_role=active_role,
        partner_approval_status=partner_status,
    )


def authenticate(token: str | None) -> AccountContext:
    if not token:
        raise AuthError("unauthenticated", 401)
    with get_db_connection() as conn:
        account = load_account_for_session(conn, token_hash(token))
    if account is None:
        raise AuthError("unauthenticated", 401)
    return account


def load_admin_for_session(conn, session_token_hash: str) -> AdminContext | None:
    """Load an active Admin behind an active Admin session."""
    row = conn.execute(
        """SELECT u.id, u.full_name, u.email, u.mobile, u.account_status, a.is_active
           FROM admin_sessions s
           JOIN admin_users a ON a.user_id = s.admin_user_id
           JOIN users u ON u.id = a.user_id
           WHERE s.session_token_hash = %s
             AND s.revoked_at IS NULL
             AND s.expires_at > NOW()""",
        (session_token_hash,),
    ).fetchone()
    if not row:
        return None
    user_id, full_name, email, mobile, account_status, admin_active = row
    if account_status != "active" or not admin_active:
        raise AuthError("admin_access_denied", 403)
    return AdminContext(
        admin_user_id=user_id,
        full_name=full_name,
        email=email,
        mobile=mobile,
    )


def authenticate_admin(token: str | None) -> AdminContext:
    if not token:
        raise AuthError("admin_authentication_required", 401)
    with get_db_connection() as conn:
        admin = load_admin_for_session(conn, admin_token_hash(token))
    if admin is None:
        raise AuthError("admin_authentication_required", 401)
    return admin


def ensure_role_assigned(account: AccountContext, role: str) -> None:
    if role not in ALLOWED_ROLES:
        raise AuthError("invalid_role", 400)
    if role not in account.roles:
        raise AuthError("role_not_assigned", 403)


def require_active_role(account: AccountContext, role: str) -> None:
    ensure_role_assigned(account, role)
    if account.active_role != role:
        raise AuthError("active_role_required", 403)


def require_customer(account: AccountContext) -> None:
    """Customer access never depends on partner approval status."""
    require_active_role(account, "customer")


def require_partner_onboarding(account: AccountContext) -> None:
    """Allow assigned partner-role accounts to complete profile/KYC onboarding.

    Pending partner-only accounts intentionally have no active role until
    approval, so onboarding uses the assigned role (with an active account
    already enforced by session loading), not require_approved_partner.
    """
    ensure_role_assigned(account, "partner")


def require_approved_partner(account: AccountContext) -> None:
    ensure_role_assigned(account, "partner")
    if account.active_role != "partner":
        raise AuthError("active_role_required", 403)
    if account.partner_approval_status != "approved":
        raise AuthError("partner_approval_required", 403)
