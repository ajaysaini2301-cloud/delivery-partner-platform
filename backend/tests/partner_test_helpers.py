"""Shared isolated-database helpers for Partner Profile/KYC tests."""

from __future__ import annotations

import hashlib
import io
import re
from dataclasses import dataclass

from PIL import Image
from pypdf import PdfWriter

import app as app_factory
from app.routes import auth_routes
from app.services import (
    admin_service,
    auth_service,
    authorization,
    availability_service,
    catalog_service,
    delivery_service,
    login_throttle,
    message_service,
    otp_service,
    partner_kyc_service,
    partner_profile_service,
    review_service,
    service_request_service,
)
from app.services.authorization import SESSION_COOKIE, token_hash

TEST_SECRET_KEY = "test-secret-key-with-at-least-32-characters"


class _Savepoint:
    def __init__(self, adapter: "DbAdapter"):
        self.adapter = adapter
        self.name = ""

    def __enter__(self):
        self.adapter._savepoint_counter += 1
        self.name = f"partner_test_sp_{self.adapter._savepoint_counter}"
        cursor = self.adapter._connection.cursor()
        try:
            cursor.execute(f"SAVEPOINT {self.name}")
        finally:
            cursor.close()
        return self.adapter

    def __exit__(self, exc_type, exc, traceback):
        cursor = self.adapter._connection.cursor()
        try:
            if exc_type is not None:
                cursor.execute(f"ROLLBACK TO SAVEPOINT {self.name}")
            cursor.execute(f"RELEASE SAVEPOINT {self.name}")
        finally:
            cursor.close()
        return False


class DbAdapter:
    """Adapt an isolated rollback-only connection to the pooled interface.

    Each service transaction becomes a PostgreSQL savepoint, so expected errors
    roll back cleanly without committing the outer test transaction.
    """

    def __init__(self, connection):
        self._connection = connection
        self._savepoint_counter = 0

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def execute(self, query, params=None):
        cursor = self._connection.cursor()
        cursor.execute(query, params)
        return cursor

    def transaction(self):
        return _Savepoint(self)


@dataclass(frozen=True)
class PartnerAccount:
    user_id: int
    token: str
    email: str
    mobile: str
    full_name: str


def parse_dev_otp(output: str, purpose: str) -> str:
    """Read the newest development-mode OTP printed for a channel/purpose."""
    matches = re.findall(
        rf"\[DEV_MODE\] \w+ {re.escape(purpose)} OTP: (\d{{6}})", output
    )
    assert matches, f"No {purpose} OTP found in dev output: {output!r}"
    return matches[-1]


def patch_database(monkeypatch, connection) -> DbAdapter:
    adapter = DbAdapter(connection)
    for module in (
        authorization,
        auth_service,
        admin_service,
        partner_profile_service,
        partner_kyc_service,
        availability_service,
        catalog_service,
        delivery_service,
        service_request_service,
        review_service,
        message_service,
        login_throttle,
        otp_service,
        auth_routes,
    ):
        monkeypatch.setattr(module, "get_db_connection", lambda: adapter)
    return adapter


def create_test_app(monkeypatch):
    monkeypatch.setattr(app_factory, "init_db_pool", lambda: None)
    app = app_factory.create_app()
    app.config.update(TESTING=True)
    return app


def with_session(app, token: str):
    client = app.test_client()
    client.set_cookie(SESSION_COOKIE, token)
    return client


def create_account(
    connection,
    suffix: str,
    *,
    roles: tuple[str, ...] = ("partner",),
    active_role: str | None = None,
    account_status: str = "active",
    full_name: str = "Partner Test",
    verified: bool = True,
) -> PartnerAccount:
    email = f"partner-{suffix}@example.test"
    mobile_digits = str(int(hashlib.sha256(suffix.encode()).hexdigest()[:12], 16))[:8].zfill(8)
    mobile = f"+1555{mobile_digits}"
    token = f"partner-session-token-{suffix}"
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO users
                   (full_name, mobile, email, password_hash, account_status,
                    is_email_verified, is_mobile_verified)
               VALUES (%s, %s, %s, 'test-password-hash', %s, %s, %s)
               RETURNING id""",
            (full_name, mobile, email, account_status, verified, verified),
        )
        user_id = cursor.fetchone()[0]
        for role in roles:
            cursor.execute(
                "INSERT INTO user_roles (user_id, role) VALUES (%s, %s)",
                (user_id, role),
            )
        if active_role is not None:
            cursor.execute(
                "UPDATE users SET active_role = %s WHERE id = %s",
                (active_role, user_id),
            )
        cursor.execute(
            """INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
               VALUES (%s, %s, NOW() + INTERVAL '1 hour')""",
            (user_id, token_hash(token)),
        )
    return PartnerAccount(user_id, token, email, mobile, full_name)


def create_admin_account(
    connection,
    suffix: str,
    *,
    admin_active: bool = True,
    account_status: str = "active",
    full_name: str = "Admin Reviewer",
) -> PartnerAccount:
    account = create_account(
        connection,
        suffix,
        roles=(),
        active_role=None,
        account_status=account_status,
        full_name=full_name,
    )
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO admin_users (user_id, is_active) VALUES (%s, %s)",
            (account.user_id, admin_active),
        )
    return account


def profile_payload(**overrides) -> dict:
    payload = {
        "date_of_birth": "1995-05-15",
        "gender": "female",
        "address_line": "12 Lake View Road",
        "city": "Pune",
        "state": "Maharashtra",
        "pincode": "411001",
    }
    payload.update(overrides)
    return payload


def image_bytes(image_format: str = "PNG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (32, 32), (90, 120, 200)).save(buffer, format=image_format)
    return buffer.getvalue()


def pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def upload_photo(client, data: bytes, filename: str = "photo.png", mimetype: str = "image/png"):
    return client.post(
        "/api/partner/profile/photo",
        data={"photo": (io.BytesIO(data), filename, mimetype)},
        content_type="multipart/form-data",
    )


def upload_document(
    client,
    document_type: str,
    data: bytes,
    *,
    filename: str = "document.pdf",
    mimetype: str = "application/pdf",
    document_number: str | None = None,
):
    form = {"document_type": document_type, "document": (io.BytesIO(data), filename, mimetype)}
    if document_number is not None:
        form["document_number"] = document_number
    return client.post(
        "/api/partner/kyc/documents",
        data=form,
        content_type="multipart/form-data",
    )


def create_complete_profile(client) -> None:
    response = client.put("/api/partner/profile", json=profile_payload())
    assert response.status_code == 200, response.get_json()
    response = upload_photo(client, image_bytes("PNG"))
    assert response.status_code == 200, response.get_json()


def create_ready_draft(
    client,
    *,
    aadhaar_number: str = "234567890123",
    pan_number: str = "ABCDE1234F",
) -> None:
    create_complete_profile(client)
    response = upload_document(
        client,
        "aadhaar",
        pdf_bytes(),
        document_number=aadhaar_number,
    )
    assert response.status_code == 201, response.get_json()
    response = upload_document(
        client,
        "pan",
        pdf_bytes(),
        document_number=pan_number,
    )
    assert response.status_code == 201, response.get_json()
    response = upload_document(
        client,
        "address_proof",
        image_bytes("JPEG"),
        filename="address.jpg",
        mimetype="image/jpeg",
    )
    assert response.status_code == 201, response.get_json()
