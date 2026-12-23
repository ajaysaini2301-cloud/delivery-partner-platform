"""Failed-login throttling keyed by (scope, normalized identifier).

Each call uses its own short transaction so a recorded failure survives the
caller raising an authentication error.
"""

from __future__ import annotations

import hashlib
import hmac
import os

from app.services.authorization import AuthError
from app.utils.db_connection import get_db_connection


def _int_env(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        return default
    return value if value > 0 else default


def max_attempts() -> int:
    return _int_env("LOGIN_MAX_ATTEMPTS", 5)


def window_minutes() -> int:
    return _int_env("LOGIN_ATTEMPT_WINDOW_MINUTES", 15)


def _identifier_hash(scope: str, identifier: str) -> str:
    key = os.getenv("SECRET_KEY", "").encode()
    if len(key) < 32:
        raise AuthError("server_configuration_error", 500)
    return hmac.new(key, f"login:{scope}:{identifier}".encode(), hashlib.sha256).hexdigest()


def check(scope: str, identifier: str) -> None:
    """Raise 429 when the identifier has too many recent failures."""
    digest = _identifier_hash(scope, identifier)
    with get_db_connection() as conn:
        count = conn.execute(
            """SELECT COUNT(*) FROM login_attempts
               WHERE scope = %s AND identifier_hash = %s
                 AND created_at > NOW() - make_interval(mins => %s)""",
            (scope, digest, window_minutes()),
        ).fetchone()[0]
    if count >= max_attempts():
        raise AuthError("too_many_login_attempts", 429)


def record_failure(scope: str, identifier: str) -> None:
    digest = _identifier_hash(scope, identifier)
    with get_db_connection() as conn:
        with conn.transaction():
            conn.execute(
                "INSERT INTO login_attempts (scope, identifier_hash) VALUES (%s, %s)", (scope, digest)
            )
            conn.execute("DELETE FROM login_attempts WHERE created_at < NOW() - INTERVAL '1 day'")
