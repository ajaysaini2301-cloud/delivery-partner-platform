import pytest
from flask import Flask

import app as app_factory
from app.routes.auth_routes import auth_bp
from app.services.auth_service import AuthError, normalize_email, normalize_mobile, validate_registration
from app.services.otp_service import (
    ProviderUnavailable,
    deliver_otp,
    dev_otp_mode_enabled,
    email_provider_ready,
    providers_ready,
    sms_provider_ready,
)


def test_registration_accepts_email_only_and_normalizes_it():
    data = validate_registration({
        "full_name": "  Example User ",
        "email": " USER@Example.COM ",
        "role": "customer",
    })
    assert data == {
        "full_name": "Example User",
        "email": "user@example.com",
        "mobile": None,
        "role": "customer",
        "channel": "email",
        "destination": "user@example.com",
    }


def test_registration_accepts_mobile_only_and_normalizes_it():
    data = validate_registration({
        "full_name": "  Example User ",
        "mobile": "+1 (555) 234-5678",
        "role": "partner",
    })
    assert data == {
        "full_name": "Example User",
        "email": None,
        "mobile": "+15552345678",
        "role": "partner",
        "channel": "mobile",
        "destination": "+15552345678",
    }


@pytest.mark.parametrize("field,value", [
    ("full_name", ""), ("email", "bad-email"),
    ("full_name", "Name 123"), ("role", "admin"),
])
def test_invalid_email_registration_data_is_rejected(field, value):
    data = {"full_name": "Name", "email": "a@example.com", "role": "customer"}
    data[field] = value
    with pytest.raises(AuthError):
        validate_registration(data)


@pytest.mark.parametrize("mobile", ["x", "abc 9876543210", "123"])
def test_invalid_mobile_registration_data_is_rejected(mobile):
    with pytest.raises(AuthError):
        validate_registration({
            "full_name": "Name", "mobile": mobile, "role": "customer",
        })


@pytest.mark.parametrize("contacts", [
    {},
    {"email": "", "mobile": "  "},
    {"email": "a@example.com", "mobile": "+15552345678"},
])
def test_registration_requires_exactly_one_contact_channel(contacts):
    with pytest.raises(AuthError):
        validate_registration({"full_name": "Name", "role": "customer", **contacts})


@pytest.fixture
def no_otp_providers(monkeypatch):
    """Keep provider-readiness tests independent of local .env development flags."""
    for key in (
        "DEV_MODE",
        "FLASK_ENV",
        "APP_ENV",
        "SMTP_HOST",
        "SMTP_PORT",
        "SMTP_USER",
        "SMTP_PASSWORD",
        "SMTP_FROM",
        "SMS_PROVIDER",
    ):
        monkeypatch.delenv(key, raising=False)


def test_otp_provider_fails_closed_without_real_integration(no_otp_providers):
    assert not providers_ready()
    with pytest.raises(ProviderUnavailable):
        deliver_otp("email", "user@example.com", "123456")


def test_dev_otp_mode_requires_explicit_local_development(monkeypatch):
    monkeypatch.setenv("DEV_MODE", "true")
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.setenv("APP_ENV", "development")
    assert dev_otp_mode_enabled()
    assert providers_ready()

    monkeypatch.setenv("APP_ENV", "production")
    assert not dev_otp_mode_enabled()
    assert not providers_ready()

    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("FLASK_ENV", "production")
    assert not dev_otp_mode_enabled()


def test_dev_otp_is_printed_only_when_all_development_flags_match(monkeypatch, capsys):
    monkeypatch.setenv("DEV_MODE", "true")
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.setenv("APP_ENV", "development")
    result = deliver_otp("email", "user@example.com", "654321")
    assert result is None
    output = capsys.readouterr().out
    assert "654321" in output
    assert "user@example.com" not in output


def test_smtp_configuration_requires_host_user_password_and_valid_port(monkeypatch, no_otp_providers):
    assert not email_provider_ready()
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "sender@example.test")
    monkeypatch.setenv("SMTP_PASSWORD", "test-only-value")
    assert email_provider_ready()
    assert not sms_provider_ready()
    assert not providers_ready()
    monkeypatch.setenv("SMS_PROVIDER", "unconfigured")
    assert not sms_provider_ready()
    monkeypatch.setenv("SMTP_PORT", "not-a-port")
    assert not email_provider_ready()


def test_normalization_helpers():
    assert normalize_email(" USER@EXAMPLE.COM ") == "user@example.com"
    assert normalize_mobile("(555) 123-4567") == "5551234567"


def test_register_route_reports_unavailable_otp_providers_without_success(no_otp_providers):
    app = Flask(__name__)
    app.register_blueprint(auth_bp)
    response = app.test_client().post("/api/auth/register", json={
        "full_name": "Ajay Kumar",
        "email": "ajay@example.com",
        "role": "customer",
    })
    assert response.status_code == 503
    assert response.get_json() == {"error": "otp_delivery_unavailable"}


def test_flask_app_allows_credentialed_frontend_origin(monkeypatch):
    monkeypatch.setattr(app_factory, "init_db_pool", lambda: None)
    app = app_factory.create_app()
    response = app.test_client().options(
        "/api/auth/register",
        headers={
            "Origin": "http://127.0.0.1:5173",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.headers["Access-Control-Allow-Origin"] == "http://127.0.0.1:5173"
    assert response.headers["Access-Control-Allow-Credentials"] == "true"
