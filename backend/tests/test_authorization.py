"""Tests for reusable backend authorization primitives and route guards."""

import pytest
from flask import Flask, g, jsonify

from app.routes.auth_routes import auth_bp
from app.services import auth_service, authorization
from app.services.authorization import AccountContext, AuthError
from app.utils.route_guards import (
    require_approved_partner,
    require_authenticated,
    require_customer,
)


def _account(*, roles=("customer",), active_role="customer", partner_approval_status=None):
    return AccountContext(
        user_id=7,
        full_name="Test User",
        email="authz-test@example.test",
        mobile="+15550000201",
        roles=tuple(roles),
        active_role=active_role,
        partner_approval_status=partner_approval_status,
    )


@pytest.mark.parametrize("approval_status", [None, "pending", "rejected", "approved"])
def test_customer_access_is_independent_of_partner_approval(approval_status):
    account = _account(
        roles=("customer", "partner"),
        active_role="customer",
        partner_approval_status=approval_status,
    )
    authorization.require_customer(account)


def test_partner_access_requires_approved_status_and_active_partner_role():
    authorization.require_approved_partner(
        _account(roles=("partner",), active_role="partner", partner_approval_status="approved")
    )

    for status in (None, "pending", "rejected"):
        with pytest.raises(AuthError) as exc:
            authorization.require_approved_partner(
                _account(roles=("customer", "partner"), active_role="partner", partner_approval_status=status)
            )
        assert (exc.value.code, exc.value.status) == ("partner_approval_required", 403)

    with pytest.raises(AuthError) as exc:
        authorization.require_approved_partner(
            _account(roles=("customer", "partner"), active_role="customer", partner_approval_status="approved")
        )
    assert (exc.value.code, exc.value.status) == ("active_role_required", 403)

    with pytest.raises(AuthError) as exc:
        authorization.require_approved_partner(
            _account(roles=("customer",), active_role="customer", partner_approval_status="approved")
        )
    assert (exc.value.code, exc.value.status) == ("role_not_assigned", 403)


def test_require_active_role_rejects_inactive_or_unknown_roles():
    with pytest.raises(AuthError) as exc:
        authorization.require_active_role(_account(active_role=None), "customer")
    assert (exc.value.code, exc.value.status) == ("active_role_required", 403)

    with pytest.raises(AuthError) as exc:
        authorization.require_active_role(_account(), "admin")
    assert (exc.value.code, exc.value.status) == ("invalid_role", 400)


def _guard_app():
    app = Flask(__name__)

    @app.get("/api/test/me")
    @require_authenticated
    def me_route():
        return jsonify({"user": g.account.as_user()})

    @app.get("/api/test/customer")
    @require_customer
    def customer_route():
        return jsonify({"user_id": g.account.user_id})

    @app.get("/api/test/partner")
    @require_approved_partner
    def partner_route():
        return jsonify({"user_id": g.account.user_id})

    return app


def test_route_guards_reject_missing_session_without_touching_database():
    client = _guard_app().test_client()
    for path in ("/api/test/me", "/api/test/customer", "/api/test/partner"):
        response = client.get(path)
        assert response.status_code == 401
        assert response.get_json() == {"error": "unauthenticated"}


def test_route_guards_enforce_active_role_and_keep_customer_independent(monkeypatch):
    account = _account(roles=("customer", "partner"), active_role="customer", partner_approval_status="pending")
    monkeypatch.setattr(authorization, "authenticate", lambda token: account)
    client = _guard_app().test_client()
    client.set_cookie(authorization.SESSION_COOKIE, "test-session")

    customer_response = client.get("/api/test/customer")
    assert customer_response.status_code == 200
    assert customer_response.get_json() == {"user_id": 7}

    partner_response = client.get("/api/test/partner")
    assert partner_response.status_code == 403
    assert partner_response.get_json() == {"error": "active_role_required"}

    me_response = client.get("/api/test/me")
    assert me_response.status_code == 200
    assert me_response.get_json()["user"]["active_role"] == "customer"
    assert me_response.get_json()["user"]["partner_approval_status"] == "pending"


def test_route_guard_allows_partner_only_after_approval(monkeypatch):
    client = _guard_app().test_client()
    client.set_cookie(authorization.SESSION_COOKIE, "test-session")
    pending = _account(roles=("partner",), active_role="partner", partner_approval_status="pending")
    monkeypatch.setattr(authorization, "authenticate", lambda token: pending)

    response = client.get("/api/test/partner")
    assert response.status_code == 403
    assert response.get_json() == {"error": "partner_approval_required"}

    approved = _account(roles=("partner",), active_role="partner", partner_approval_status="approved")
    monkeypatch.setattr(authorization, "authenticate", lambda token: approved)

    response = client.get("/api/test/partner")
    assert response.status_code == 200
    assert response.get_json() == {"user_id": 7}

    customer_response = client.get("/api/test/customer")
    assert customer_response.status_code == 403
    assert customer_response.get_json() == {"error": "role_not_assigned"}


class _ConnectionAdapter:
    """Adapt a test psycopg2 connection to the service's execute/transaction calls.

    It never commits or closes the real connection so the test_db_connection
    fixture can roll the whole test back.
    """

    def __init__(self, connection):
        self._connection = connection

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def execute(self, query, params=None):
        cursor = self._connection.cursor()
        cursor.execute(query, params)
        return cursor

    def transaction(self):
        return self


def _insert_authz_account(
    connection,
    token,
    *,
    suffix="1",
    roles=("customer", "partner"),
    active_role="customer",
    status="active",
):
    digest = authorization.token_hash(token)
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO users (full_name, mobile, email, password_hash, account_status,
                                  is_email_verified, is_mobile_verified)
               VALUES ('Authz Test', %s, %s, 'hash', %s, TRUE, TRUE)
               RETURNING id""",
            (f"+1555000{suffix}", f"authz-{suffix}@example.test", status),
        )
        user_id = cursor.fetchone()[0]
        for role in roles:
            cursor.execute("INSERT INTO user_roles (user_id, role) VALUES (%s, %s)", (user_id, role))
        if active_role is not None:
            cursor.execute("UPDATE users SET active_role = %s WHERE id = %s", (active_role, user_id))
        cursor.execute(
            """INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
               VALUES (%s, %s, NOW() + INTERVAL '1 hour')""",
            (user_id, digest),
        )
    return user_id, digest


def test_load_account_for_session_reads_db_state_and_approval_gate(test_db_connection, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    user_id, digest = _insert_authz_account(test_db_connection, "authz-session-token")
    conn = _ConnectionAdapter(test_db_connection)

    account = authorization.load_account_for_session(conn, digest)
    assert account.user_id == user_id
    assert account.roles == ("customer", "partner")
    assert account.active_role == "customer"
    assert account.partner_approval_status is None
    authorization.require_customer(account)
    with pytest.raises(AuthError) as exc:
        authorization.require_approved_partner(account)
    assert exc.value.code == "active_role_required"

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE users SET active_role = 'partner' WHERE id = %s", (user_id,))
    pending = authorization.load_account_for_session(conn, digest)
    with pytest.raises(AuthError) as exc:
        authorization.require_approved_partner(pending)
    assert exc.value.code == "partner_approval_required"

    monkeypatch.setattr(authorization, "load_partner_approval_status", lambda db_conn, uid: "approved")
    approved = authorization.load_account_for_session(conn, digest)
    assert approved.partner_approval_status == "approved"
    authorization.require_approved_partner(approved)


def test_load_account_for_session_rejects_revoked_expired_and_unavailable(test_db_connection, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    conn = _ConnectionAdapter(test_db_connection)
    user_id, digest = _insert_authz_account(
        test_db_connection, "authz-revoked-token", suffix="2", roles=("customer",), active_role="customer"
    )

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE user_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE session_token_hash = %s", (digest,))
    assert authorization.load_account_for_session(conn, digest) is None

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE user_sessions SET expires_at = NOW() + INTERVAL '1 hour', revoked_at = NOW() WHERE session_token_hash = %s", (digest,))
    assert authorization.load_account_for_session(conn, digest) is None

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE user_sessions SET revoked_at = NULL, expires_at = NOW() + INTERVAL '1 hour' WHERE session_token_hash = %s", (digest,))
        cursor.execute("UPDATE users SET account_status = 'suspended' WHERE id = %s", (user_id,))
    with pytest.raises(AuthError) as exc:
        authorization.load_account_for_session(conn, digest)
    assert (exc.value.code, exc.value.status) == ("account_unavailable", 403)


def test_switch_role_requires_partner_approval_and_updates_account_role(test_db_connection, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    token = "authz-switch-token"
    user_id, _digest = _insert_authz_account(
        test_db_connection, token, suffix="3", roles=("customer", "partner"), active_role="customer"
    )
    monkeypatch.setattr(auth_service, "get_db_connection", lambda: _ConnectionAdapter(test_db_connection))

    with pytest.raises(AuthError) as exc:
        auth_service.switch_role(token, "partner")
    assert (exc.value.code, exc.value.status) == ("partner_approval_required", 403)
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT active_role FROM users WHERE id = %s", (user_id,))
        assert cursor.fetchone()[0] == "customer"

    monkeypatch.setattr(authorization, "load_partner_approval_status", lambda db_conn, uid: "approved")
    assert auth_service.switch_role(token, "partner") == {"active_role": "partner"}
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT active_role FROM users WHERE id = %s", (user_id,))
        assert cursor.fetchone()[0] == "partner"
    assert auth_service.switch_role(token, "customer") == {"active_role": "customer"}


def test_auth_me_and_switch_role_routes_use_server_authorization(test_db_connection, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    token = "authz-route-token"
    user_id, _digest = _insert_authz_account(
        test_db_connection, token, suffix="4", roles=("customer", "partner"), active_role="customer"
    )
    adapter_factory = lambda: _ConnectionAdapter(test_db_connection)
    monkeypatch.setattr(authorization, "get_db_connection", adapter_factory)
    monkeypatch.setattr(auth_service, "get_db_connection", adapter_factory)

    app = Flask(__name__)
    app.register_blueprint(auth_bp)
    client = app.test_client()
    client.set_cookie(authorization.SESSION_COOKIE, token)

    me_response = client.get("/api/auth/me")
    assert me_response.status_code == 200
    user = me_response.get_json()["user"]
    assert user["id"] == user_id
    assert user["active_role"] == "customer"
    assert user["roles"] == ["customer", "partner"]
    assert user["partner_approval_status"] is None

    denied = client.post("/api/auth/switch-role", json={"role": "partner"})
    assert denied.status_code == 403
    assert denied.get_json() == {"error": "partner_approval_required"}

    monkeypatch.setattr(authorization, "load_partner_approval_status", lambda db_conn, uid: "approved")
    allowed = client.post("/api/auth/switch-role", json={"role": "partner"})
    assert allowed.status_code == 200
    assert allowed.get_json() == {"active_role": "partner"}

    refreshed = client.get("/api/auth/me")
    assert refreshed.get_json()["user"]["active_role"] == "partner"
    assert refreshed.get_json()["user"]["partner_approval_status"] == "approved"


def test_add_partner_role_assigns_role_without_switching_or_approving(
    test_db_connection, monkeypatch
):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    token = "authz-add-partner-token"
    user_id, _digest = _insert_authz_account(
        test_db_connection, token, suffix="5", roles=("customer",), active_role="customer"
    )
    monkeypatch.setattr(auth_service, "get_db_connection", lambda: _ConnectionAdapter(test_db_connection))

    added = auth_service.add_partner_role(token)
    assert added["roles"] == ["customer", "partner"]
    assert added["active_role"] == "customer"
    assert added["partner_approval_status"] is None

    repeated = auth_service.add_partner_role(token)
    assert repeated["roles"] == ["customer", "partner"]
    assert repeated["active_role"] == "customer"

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT role FROM user_roles WHERE user_id = %s ORDER BY role", (user_id,)
        )
        assert cursor.fetchall() == [("customer",), ("partner",)]
        cursor.execute("SELECT active_role FROM users WHERE id = %s", (user_id,))
        assert cursor.fetchone() == ("customer",)
        cursor.execute("SELECT COUNT(*) FROM partner_profiles WHERE user_id = %s", (user_id,))
        assert cursor.fetchone() == (0,)

    with pytest.raises(AuthError) as exc:
        auth_service.switch_role(token, "partner")
    assert (exc.value.code, exc.value.status) == ("partner_approval_required", 403)
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT active_role FROM users WHERE id = %s", (user_id,))
        assert cursor.fetchone() == ("customer",)


def test_add_partner_role_route_requires_active_customer_session(test_db_connection, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    adapter_factory = lambda: _ConnectionAdapter(test_db_connection)
    monkeypatch.setattr(authorization, "get_db_connection", adapter_factory)
    monkeypatch.setattr(auth_service, "get_db_connection", adapter_factory)

    app = Flask(__name__)
    app.register_blueprint(auth_bp)
    anonymous = app.test_client()
    missing = anonymous.post("/api/auth/add-partner-role")
    assert missing.status_code == 401
    assert missing.get_json() == {"error": "unauthenticated"}

    customer_token = "authz-add-partner-route-customer"
    customer_id, _ = _insert_authz_account(
        test_db_connection,
        customer_token,
        suffix="6",
        roles=("customer",),
        active_role="customer",
    )
    customer_client = app.test_client()
    customer_client.set_cookie(authorization.SESSION_COOKIE, customer_token)
    response = customer_client.post("/api/auth/add-partner-role")
    assert response.status_code == 200
    user = response.get_json()["user"]
    assert user["id"] == customer_id
    assert user["roles"] == ["customer", "partner"]
    assert user["active_role"] == "customer"
    assert user["partner_approval_status"] is None

    partner_token = "authz-add-partner-route-partner"
    _insert_authz_account(
        test_db_connection,
        partner_token,
        suffix="7",
        roles=("partner",),
        active_role=None,
    )
    partner_client = app.test_client()
    partner_client.set_cookie(authorization.SESSION_COOKIE, partner_token)
    denied = partner_client.post("/api/auth/add-partner-role")
    assert denied.status_code == 403
    assert denied.get_json() == {"error": "customer_role_required"}
