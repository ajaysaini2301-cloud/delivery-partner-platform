"""Integration tests for single-channel OTP registration and OTP-only login."""

import pytest

from app.services.authorization import SESSION_COOKIE
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_test_app,
    parse_dev_otp,
    patch_database,
)


@pytest.fixture
def auth_env(monkeypatch, test_db_connection):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("DEV_MODE", "true")
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.setenv("APP_ENV", "development")
    patch_database(monkeypatch, test_db_connection)
    app = create_test_app(monkeypatch)
    app.config["SESSION_COOKIE_SECURE"] = False
    return app


def _user_row(connection, email=None, mobile=None):
    predicate = "LOWER(email) = %s" if email is not None else "mobile = %s"
    with connection.cursor() as cursor:
        cursor.execute(
            f"""SELECT id, email, mobile, password_hash, account_status,
                       is_email_verified, is_mobile_verified, active_role
                FROM users WHERE {predicate}""",
            ((email or "").casefold() if email is not None else mobile,),
        )
        return cursor.fetchone()


def test_email_registration_and_passwordless_login(auth_env, test_db_connection, capsys):
    client = auth_env.test_client()
    registered = client.post("/api/auth/register", json={
        "full_name": "Email User",
        "email": " Email.User@Example.COM ",
        "role": "customer",
    })
    assert registered.status_code == 201, registered.get_json()
    assert registered.get_json()["channel"] == "email"
    assert "development" in registered.get_json()["message"].lower()
    assert SESSION_COOKIE not in registered.headers.getlist("Set-Cookie")

    row = _user_row(test_db_connection, email="email.user@example.com")
    assert row is not None
    user_id, email, mobile, password_hash, status, email_ok, mobile_ok, active_role = row
    assert (email, mobile, password_hash) == ("email.user@example.com", None, None)
    assert (status, email_ok, mobile_ok, active_role) == (
        "pending_verification", False, False, "customer",
    )

    registration_otp = parse_dev_otp(capsys.readouterr().out, "registration")
    pending_login = client.post("/api/auth/login", json={"email_or_mobile": email})
    assert pending_login.status_code == 403
    assert pending_login.get_json() == {"error": "account_not_verified"}

    wrong_otp = "000000" if registration_otp != "000000" else "111111"
    wrong = client.post("/api/auth/verify-email", json={"email": email, "otp": wrong_otp})
    assert wrong.status_code == 400
    assert wrong.get_json() == {"error": "otp_invalid"}

    verified = client.post(
        "/api/auth/verify-email", json={"email": email, "otp": registration_otp}
    )
    assert verified.status_code == 200, verified.get_json()
    assert verified.get_json() == {"verified": True, "account_status": "active"}
    assert _user_row(test_db_connection, email=email)[4:7] == ("active", True, False)

    reused = client.post(
        "/api/auth/verify-email", json={"email": email, "otp": registration_otp}
    )
    assert reused.status_code == 400
    assert reused.get_json() == {"error": "otp_invalid"}

    requested = client.post("/api/auth/login", json={
        "email_or_mobile": "EMAIL.USER@example.com",
        "password": "legacy-password-is-ignored",
    })
    assert requested.status_code == 200, requested.get_json()
    assert "user" not in requested.get_json()
    assert SESSION_COOKIE not in requested.headers.getlist("Set-Cookie")
    login_otp = parse_dev_otp(capsys.readouterr().out, "login")

    wrong_login_otp = "999999" if login_otp != "999999" else "888888"
    bad_login = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": email, "otp": wrong_login_otp},
    )
    assert bad_login.status_code == 400
    assert bad_login.get_json() == {"error": "otp_invalid"}

    logged_in = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": email, "otp": login_otp},
    )
    assert logged_in.status_code == 200, logged_in.get_json()
    user = logged_in.get_json()["user"]
    assert user["id"] == user_id
    assert user["email"] == email
    assert user["mobile"] is None
    assert user["roles"] == ["customer"]
    assert user["active_role"] == "customer"
    assert user["partner_approval_status"] is None
    assert any(
        header.startswith(f"{SESSION_COOKIE}=") and "Path=/api" in header
        for header in logged_in.headers.getlist("Set-Cookie")
    )

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.get_json()["user"]["email"] == email

    login_reuse = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": email, "otp": login_otp},
    )
    assert login_reuse.status_code == 400
    assert login_reuse.get_json() == {"error": "otp_invalid"}


def test_mobile_registration_and_login_otp_verify(auth_env, test_db_connection, capsys):
    client = auth_env.test_client()
    registered = client.post("/api/auth/register", json={
        "full_name": "Mobile User",
        "mobile": "+91 98765 43210",
        "role": "customer",
    })
    assert registered.status_code == 201, registered.get_json()
    assert registered.get_json()["channel"] == "mobile"
    assert "development" in registered.get_json()["message"].lower()

    row = _user_row(test_db_connection, mobile="+919876543210")
    assert row is not None
    assert row[1:4] == (None, "+919876543210", None)
    assert row[4:7] == ("pending_verification", False, False)

    registration_otp = parse_dev_otp(capsys.readouterr().out, "registration")
    verified = client.post(
        "/api/auth/verify-mobile",
        json={"mobile": "+91 98765 43210", "otp": registration_otp},
    )
    assert verified.status_code == 200, verified.get_json()
    assert verified.get_json() == {"verified": True, "account_status": "active"}
    assert _user_row(test_db_connection, mobile="+919876543210")[4:7] == (
        "active", False, True,
    )

    requested = client.post(
        "/api/auth/login", json={"email_or_mobile": "+91 98765 43210"}
    )
    assert requested.status_code == 200, requested.get_json()
    login_otp = parse_dev_otp(capsys.readouterr().out, "login")
    logged_in = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": "+91 98765 43210", "otp": login_otp},
    )
    assert logged_in.status_code == 200, logged_in.get_json()
    user = logged_in.get_json()["user"]
    assert user["email"] is None
    assert user["mobile"] == "+919876543210"
    assert user["roles"] == ["customer"]
    assert user["active_role"] == "customer"


def test_registration_requires_one_contact_and_creates_nothing_otherwise(auth_env, test_db_connection):
    client = auth_env.test_client()
    both = client.post("/api/auth/register", json={
        "full_name": "Both Contacts",
        "email": "both-contacts@example.test",
        "mobile": "+15550001111",
        "role": "customer",
    })
    assert both.status_code == 400
    assert both.get_json() == {"error": "invalid_registration_data"}
    assert _user_row(test_db_connection, email="both-contacts@example.test") is None
    assert _user_row(test_db_connection, mobile="+15550001111") is None

    neither = client.post("/api/auth/register", json={
        "full_name": "No Contact",
        "role": "customer",
    })
    assert neither.status_code == 400
    assert neither.get_json() == {"error": "invalid_registration_data"}


def test_partner_registration_uses_single_channel_and_keeps_approval_gate(
    auth_env, test_db_connection, capsys
):
    client = auth_env.test_client()
    registered = client.post("/api/auth/register", json={
        "full_name": "Partner Applicant",
        "mobile": "+15552223333",
        "role": "partner",
    })
    assert registered.status_code == 201, registered.get_json()
    otp = parse_dev_otp(capsys.readouterr().out, "registration")
    verified = client.post(
        "/api/auth/verify-mobile",
        json={"mobile": "+15552223333", "otp": otp},
    )
    assert verified.status_code == 200, verified.get_json()

    row = _user_row(test_db_connection, mobile="+15552223333")
    assert row[4:8] == ("active", False, True, None)

    requested = client.post(
        "/api/auth/login", json={"email_or_mobile": "+15552223333"}
    )
    assert requested.status_code == 200, requested.get_json()
    login_otp = parse_dev_otp(capsys.readouterr().out, "login")
    logged_in = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": "+15552223333", "otp": login_otp},
    )
    assert logged_in.status_code == 200, logged_in.get_json()
    user = logged_in.get_json()["user"]
    assert user["roles"] == ["partner"]
    assert user["active_role"] is None
    assert user["partner_approval_status"] is None
