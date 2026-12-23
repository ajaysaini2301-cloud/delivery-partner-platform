"""Failed-login throttling for Customer/Partner and Admin sign-in."""

import pytest

from partner_test_helpers import TEST_SECRET_KEY, create_test_app, patch_database


@pytest.fixture
def env(monkeypatch, test_db_connection):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("LOGIN_MAX_ATTEMPTS", "3")
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


@pytest.mark.parametrize("path,field_error", [
    ("/api/auth/login", "invalid_credentials"),
    ("/api/admin/auth/login", "invalid_admin_credentials"),
])
def test_repeated_failures_are_throttled(env, path, field_error):
    client = env.test_client()
    body = {"email_or_mobile": "nobody@example.test", "password": "wrong-password-123"}
    for _ in range(3):
        assert client.post(path, json=body).get_json() == {"error": field_error}
    blocked = client.post(path, json=body)
    assert blocked.status_code == 429
    assert blocked.get_json() == {"error": "too_many_login_attempts"}
    # A different identifier is not affected.
    other = client.post(path, json={**body, "email_or_mobile": "someone-else@example.test"})
    assert other.status_code == 401
