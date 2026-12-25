"""Integration tests for Admin provisioning, authentication and review APIs."""

from __future__ import annotations

import json

import pytest
from argon2 import PasswordHasher

from app.services import admin_service, auth_service, partner_kyc_service
from app.services.admin_service import AdminError
from app.services.authorization import AuthError
from app.services.partner_kyc_service import PartnerKycError
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_account,
    create_admin_account,
    create_ready_draft,
    create_test_app,
    image_bytes,
    patch_database,
    pdf_bytes,
    upload_document,
    with_session,
)

ADMIN_PASSWORD = "Admin-Passw0rd-2026"


@pytest.fixture
def admin_env(monkeypatch, test_db_connection, tmp_path):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", str(tmp_path / "private"))
    monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", "aadhaar,pan,address_proof")
    patch_database(monkeypatch, test_db_connection)
    app = create_test_app(monkeypatch)
    app.config["SESSION_COOKIE_SECURE"] = False
    return app


def _set_password(connection, user_id: int, password: str = ADMIN_PASSWORD) -> None:
    with connection.cursor() as cursor:
        cursor.execute(
            "UPDATE users SET password_hash = %s WHERE id = %s",
            (PasswordHasher().hash(password), user_id),
        )


def _login_admin(app, connection, account, password: str = ADMIN_PASSWORD):
    _set_password(connection, account.user_id, password)
    client = app.test_client()
    response = client.post(
        "/api/admin/auth/login",
        json={"email_or_mobile": account.email, "password": password},
    )
    assert response.status_code == 200, response.get_json()
    return client, response


def _insert_profile_row(
    connection,
    user_id: int,
    *,
    kyc_status: str = "submitted",
    approval_status: str = "pending",
    city: str = "Pune",
    state: str = "Maharashtra",
):
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles
                   (user_id, date_of_birth, gender, address_line, city, state, pincode,
                    kyc_status, approval_status, submitted_at)
               VALUES (%s, '1995-05-15', 'female', '12 Lake View Road', %s, %s, '411001',
                       %s, %s,
                       CASE WHEN %s IN ('submitted', 'under_review', 'approved', 'rejected')
                            THEN CURRENT_TIMESTAMP ELSE NULL END)""",
            (user_id, city, state, kyc_status, approval_status, kyc_status),
        )


def _submitted_partner(
    app,
    connection,
    suffix: str,
    *,
    aadhaar_number: str = "234567890123",
    pan_number: str = "ABCDE1234F",
):
    partner = create_account(connection, suffix, roles=("partner",), active_role=None)
    client = with_session(app, partner.token)
    create_ready_draft(
        client,
        aadhaar_number=aadhaar_number,
        pan_number=pan_number,
    )
    submitted = client.post("/api/partner/kyc/submit")
    assert submitted.status_code == 200, submitted.get_json()
    return partner, client


def test_admin_provisioning_hashes_password_and_public_signup_cannot_create_admin(
    admin_env, test_db_connection
):
    created = admin_service.provision_admin(
        "Asha Admin",
        "ADMIN.PROV@Example.Test",
        "+91 98765 43210",
        "strong-admin-password",
    )
    assert created == {
        "id": created["id"],
        "full_name": "Asha Admin",
        "email": "admin.prov@example.test",
        "mobile": "+919876543210",
    }
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT account_status, is_email_verified, is_mobile_verified,
                      active_role, password_hash
               FROM users WHERE id = %s""",
            (created["id"],),
        )
        status, email_ok, mobile_ok, active_role, password_hash = cursor.fetchone()
        assert (status, email_ok, mobile_ok, active_role) == ("active", True, True, None)
        assert password_hash != "strong-admin-password"
        assert password_hash.startswith("$argon2")
        cursor.execute("SELECT role FROM user_roles WHERE user_id = %s", (created["id"],))
        assert cursor.fetchall() == []
        cursor.execute("SELECT is_active FROM admin_users WHERE user_id = %s", (created["id"],))
        assert cursor.fetchone() == (True,)

    for email, mobile in (
        ("ADMIN.PROV@example.test", "+919999999999"),
        ("other@example.test", "+91 98765 43210"),
    ):
        with pytest.raises(AdminError) as exc:
            admin_service.provision_admin("Another Admin", email, mobile, "another-admin-pass")
        assert (exc.value.code, exc.value.status) == ("admin_already_exists", 409)

    for bad in (
        ("", "a@example.test", "+919876543210", "long-enough-password"),
        ("A B", "bad-email", "+919876543210", "long-enough-password"),
        ("Admin", "a@example.test", "+91 123", "long-enough-password"),
        ("Admin", "a@example.test", "+919876543210", "short"),
    ):
        with pytest.raises(AdminError) as exc:
            admin_service.provision_admin(*bad)
        assert (exc.value.code, exc.value.status) == ("invalid_admin_data", 400)

    with pytest.raises(AuthError) as exc:
        auth_service.register_user(
            {
                "full_name": "Public User",
                "email": "public-user@example.test",
                "role": "admin",
            }
        )
    assert (exc.value.code, exc.value.status) == ("invalid_registration_data", 400)


def test_admin_login_cookie_isolation_and_logout(admin_env, test_db_connection):
    admin = create_admin_account(test_db_connection, "login-admin", full_name="Admin Login")
    admin_client, login = _login_admin(admin_env, test_db_connection, admin)
    assert login.get_json() == {
        "admin": {
            "id": admin.user_id,
            "full_name": "Admin Login",
            "email": admin.email,
            "mobile": admin.mobile,
        }
    }
    assert login.headers["Cache-Control"] == "private, no-store"
    cookies = login.headers.getlist("Set-Cookie")
    session_headers = [
        header
        for header in cookies
        if header.startswith("dpp_admin_session=")
    ]
    assert len(session_headers) == 1
    header = session_headers[0]
    assert "Path=/api/admin" in header
    assert "HttpOnly" in header
    raw_token = header.split(";", 1)[0].split("=", 1)[1]
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT session_token_hash FROM admin_sessions WHERE admin_user_id = %s",
            (admin.user_id,),
        )
        stored_hash = cursor.fetchone()[0]
    assert stored_hash != raw_token
    assert len(stored_hash) == 64

    me = admin_client.get("/api/admin/auth/me")
    assert me.status_code == 200
    assert me.get_json()["admin"]["id"] == admin.user_id
    assert me.headers["Cache-Control"] == "private, no-store"

    # Admin cookie path is isolated from Partner APIs.
    partner_api = admin_client.get("/api/partner/profile")
    assert partner_api.status_code == 401
    assert partner_api.get_json() == {"error": "unauthenticated"}

    wrong_password = admin_env.test_client().post(
        "/api/admin/auth/login",
        json={"email_or_mobile": admin.email, "password": "wrong-password"},
    )
    assert wrong_password.status_code == 401
    assert wrong_password.get_json() == {"error": "invalid_admin_credentials"}

    partner = create_account(
        test_db_connection,
        "admin-login-partner",
        roles=("partner",),
        active_role="partner",
    )
    partner_client = with_session(admin_env, partner.token)
    # A regular Partner session cookie cannot authenticate Admin APIs.
    denied = partner_client.get("/api/admin/auth/me")
    assert denied.status_code == 401
    assert denied.get_json() == {"error": "admin_authentication_required"}

    non_admin_login = admin_env.test_client().post(
        "/api/admin/auth/login",
        json={"email_or_mobile": partner.email, "password": "anything"},
    )
    assert non_admin_login.status_code == 401
    assert non_admin_login.get_json() == {"error": "invalid_admin_credentials"}

    logout = admin_client.post("/api/admin/auth/logout")
    assert logout.status_code == 200
    assert logout.get_json() == {"logged_out": True}
    assert any(
        header.startswith("dpp_admin_session=") and "Path=/api/admin" in header
        for header in logout.headers.getlist("Set-Cookie")
    )
    assert admin_client.get("/api/admin/auth/me").status_code == 401
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT COUNT(*) FROM admin_sessions WHERE admin_user_id = %s AND revoked_at IS NULL",
            (admin.user_id,),
        )
        assert cursor.fetchone()[0] == 0


def test_admin_session_rejects_inactive_accounts_and_expired_sessions(admin_env, test_db_connection):
    inactive = create_admin_account(test_db_connection, "inactive-admin", admin_active=False)
    _set_password(test_db_connection, inactive.user_id)
    response = admin_env.test_client().post(
        "/api/admin/auth/login",
        json={"email_or_mobile": inactive.email, "password": ADMIN_PASSWORD},
    )
    assert response.status_code == 403
    assert response.get_json() == {"error": "admin_access_denied"}

    suspended = create_admin_account(
        test_db_connection, "suspended-admin", account_status="suspended"
    )
    _set_password(test_db_connection, suspended.user_id)
    response = admin_env.test_client().post(
        "/api/admin/auth/login",
        json={"email_or_mobile": suspended.email, "password": ADMIN_PASSWORD},
    )
    assert response.status_code == 403
    assert response.get_json() == {"error": "admin_access_denied"}

    active = create_admin_account(test_db_connection, "expiring-admin")
    client, _ = _login_admin(admin_env, test_db_connection, active)
    assert client.get("/api/admin/auth/me").status_code == 200

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE admin_users SET is_active = FALSE WHERE user_id = %s", (active.user_id,))
    revoked = client.get("/api/admin/auth/me")
    assert revoked.status_code == 403
    assert revoked.get_json() == {"error": "admin_access_denied"}

    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE admin_users SET is_active = TRUE WHERE user_id = %s", (active.user_id,))
        cursor.execute(
            "UPDATE admin_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE admin_user_id = %s",
            (active.user_id,),
        )
    expired = client.get("/api/admin/auth/me")
    assert expired.status_code == 401
    assert expired.get_json() == {"error": "admin_authentication_required"}


def test_admin_application_routes_require_admin_session(admin_env, test_db_connection):
    anonymous = admin_env.test_client()
    requests_to_check = (
        ("get", "/api/admin/partner-applications", None),
        ("get", "/api/admin/partner-applications/summary", None),
        ("get", "/api/admin/partner-applications/1", None),
        ("get", "/api/admin/partner-applications/1/photo", None),
        ("get", "/api/admin/partner-applications/1/documents/1/file", None),
        ("post", "/api/admin/partner-applications/1/review", {"target_status": "under_review"}),
    )
    for method, path, body in requests_to_check:
        if body is None:
            response = getattr(anonymous, method)(path)
        else:
            response = getattr(anonymous, method)(path, json=body)
        assert response.status_code == 401
        assert response.get_json() == {"error": "admin_authentication_required"}

    partner = create_account(
        test_db_connection, "admin-route-partner", roles=("partner",), active_role="partner"
    )
    partner_client = with_session(admin_env, partner.token)
    denied = partner_client.get("/api/admin/partner-applications")
    assert denied.status_code == 401
    assert denied.get_json() == {"error": "admin_authentication_required"}


def test_admin_application_list_filters_searches_and_paginates(admin_env, test_db_connection):
    asha = create_account(
        test_db_connection,
        "admin-list-asha",
        roles=("partner",),
        active_role=None,
        full_name="Asha Rao",
    )
    ravi = create_account(
        test_db_connection,
        "admin-list-ravi",
        roles=("partner",),
        active_role=None,
        full_name="Ravi Kumar",
    )
    neha = create_account(
        test_db_connection,
        "admin-list-neha",
        roles=("partner",),
        active_role=None,
        full_name="Neha Shah",
    )
    _insert_profile_row(test_db_connection, asha.user_id, kyc_status="submitted", city="Pune")
    _insert_profile_row(test_db_connection, ravi.user_id, kyc_status="under_review", city="Mumbai")
    _insert_profile_row(test_db_connection, neha.user_id, kyc_status="draft", city="Pune")

    admin = create_admin_account(test_db_connection, "list-admin")
    client, _ = _login_admin(admin_env, test_db_connection, admin)

    listing = client.get("/api/admin/partner-applications")
    assert listing.status_code == 200
    body = listing.get_json()
    assert body["pagination"] == {"total": 3, "limit": 20, "offset": 0, "has_more": False}
    assert {item["user_id"] for item in body["items"]} == {asha.user_id, ravi.user_id, neha.user_id}
    item = next(row for row in body["items"] if row["user_id"] == asha.user_id)
    assert item["full_name"] == "Asha Rao"
    assert item["city"] == "Pune"
    assert item["kyc_status"] == "submitted"
    assert item["approval_status"] == "pending"
    assert item["has_profile_photo"] is False
    assert "storage_key" not in json.dumps(body)

    submitted = client.get("/api/admin/partner-applications?status=submitted").get_json()
    assert [row["user_id"] for row in submitted["items"]] == [asha.user_id]
    under_review = client.get("/api/admin/partner-applications?status=under_review").get_json()
    assert [row["user_id"] for row in under_review["items"]] == [ravi.user_id]
    search = client.get("/api/admin/partner-applications?search=RAVI").get_json()
    assert [row["user_id"] for row in search["items"]] == [ravi.user_id]
    by_email = client.get(
        f"/api/admin/partner-applications?search={asha.email.split('@')[0]}"
    ).get_json()
    assert any(row["user_id"] == asha.user_id for row in by_email["items"])
    wildcard = client.get("/api/admin/partner-applications?search=%25").get_json()
    assert wildcard["items"] == []

    summary = client.get("/api/admin/partner-applications/summary")
    assert summary.status_code == 200
    assert summary.headers["Cache-Control"] == "private, no-store"
    assert summary.get_json() == {
        "status_counts": {
            "not_submitted": 0,
            "draft": 1,
            "submitted": 1,
            "under_review": 1,
            "approved": 0,
            "rejected": 0,
            "resubmission_required": 0,
        },
        "total": 3,
        "search": None,
    }
    filtered_summary = client.get(
        "/api/admin/partner-applications/summary?search=RAVI"
    ).get_json()
    assert filtered_summary["total"] == 1
    assert filtered_summary["search"] == "RAVI"
    assert filtered_summary["status_counts"]["under_review"] == 1
    assert filtered_summary["status_counts"]["submitted"] == 0
    invalid_summary = client.get(
        "/api/admin/partner-applications/summary?search=" + "x" * 101
    )
    assert invalid_summary.status_code == 400
    assert invalid_summary.get_json() == {"error": "invalid_filter"}

    page_one = client.get("/api/admin/partner-applications?limit=1&offset=0").get_json()
    assert len(page_one["items"]) == 1
    assert page_one["pagination"]["has_more"] is True
    page_last = client.get("/api/admin/partner-applications?limit=1&offset=2").get_json()
    assert len(page_last["items"]) == 1
    assert page_last["pagination"]["has_more"] is False

    for query, expected in (
        ("status=pending", "invalid_filter"),
        ("search=" + "x" * 101, "invalid_filter"),
        ("limit=0", "invalid_pagination"),
        ("limit=51", "invalid_pagination"),
        ("limit=abc", "invalid_pagination"),
        ("offset=-1", "invalid_pagination"),
    ):
        response = client.get(f"/api/admin/partner-applications?{query}")
        assert response.status_code == 400
        assert response.get_json() == {"error": expected}


def test_admin_application_detail_and_private_files(admin_env, test_db_connection):
    partner, partner_client = _submitted_partner(admin_env, test_db_connection, "admin-detail")
    admin = create_admin_account(test_db_connection, "detail-admin")
    admin_client, _ = _login_admin(admin_env, test_db_connection, admin)

    detail_response = admin_client.get(f"/api/admin/partner-applications/{partner.user_id}")
    assert detail_response.status_code == 200
    application = detail_response.get_json()["application"]
    assert application["user_id"] == partner.user_id
    assert application["account"] == {
        "full_name": partner.full_name,
        "email": partner.email,
        "mobile": partner.mobile,
    }
    assert application["profile"]["city"] == "Pune"
    assert application["profile"]["has_profile_photo"] is True
    assert application["kyc"]["status"] == "submitted"
    assert application["kyc"]["approval_status"] == "pending"
    assert application["kyc"]["submitted_at"] is not None
    assert {doc["document_type"] for doc in application["kyc"]["documents"]} == {
        "aadhaar",
        "pan",
        "address_proof",
    }
    assert all(doc["has_document_number"] for doc in application["kyc"]["documents"][:2])
    assert application["reviews"] == []
    assert application["allowed_review_targets"] == ["under_review"]

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT profile_photo_storage_key FROM partner_profiles WHERE user_id = %s",
            (partner.user_id,),
        )
        photo_key = cursor.fetchone()[0]
        cursor.execute(
            """SELECT file_storage_key, file_sha256, document_number_hash
               FROM partner_kyc_documents WHERE partner_profile_id = %s""",
            (partner.user_id,),
        )
        private_values = [value for row in cursor.fetchall() for value in row if value]
    serialized = json.dumps(detail_response.get_json())
    assert "storage_key" not in serialized
    assert "file_sha256" not in serialized
    for value in [photo_key, *private_values]:
        assert value not in serialized

    photo_response = admin_client.get(
        f"/api/admin/partner-applications/{partner.user_id}/photo"
    )
    assert photo_response.status_code == 200
    assert photo_response.data == image_bytes("PNG")
    assert photo_response.headers["Content-Type"].startswith("image/png")
    assert photo_response.headers["Cache-Control"] == "private, no-store"
    assert photo_response.headers["X-Content-Type-Options"] == "nosniff"

    aadhaar_doc = next(
        doc for doc in application["kyc"]["documents"] if doc["document_type"] == "aadhaar"
    )
    document_response = admin_client.get(
        f"/api/admin/partner-applications/{partner.user_id}/documents/{aadhaar_doc['id']}/file"
    )
    assert document_response.status_code == 200
    assert document_response.data == pdf_bytes()
    assert "attachment" in document_response.headers["Content-Disposition"]
    assert f"aadhaar-{aadhaar_doc['id']}-v1.pdf" in document_response.headers["Content-Disposition"]
    assert document_response.headers["Cache-Control"] == "private, no-store"
    assert document_response.headers["X-Content-Type-Options"] == "nosniff"

    missing_application = admin_client.get("/api/admin/partner-applications/99999999")
    assert missing_application.status_code == 404
    assert missing_application.get_json() == {"error": "partner_application_not_found"}

    missing_document = admin_client.get(
        f"/api/admin/partner-applications/{partner.user_id}/documents/99999999/file"
    )
    assert missing_document.status_code == 404
    assert missing_document.get_json() == {"error": "document_not_found"}

    no_photo = create_account(
        test_db_connection, "admin-detail-no-photo", roles=("partner",), active_role=None
    )
    _insert_profile_row(test_db_connection, no_photo.user_id, kyc_status="draft")
    no_photo_response = admin_client.get(
        f"/api/admin/partner-applications/{no_photo.user_id}/photo"
    )
    assert no_photo_response.status_code == 404
    assert no_photo_response.get_json() == {"error": "profile_photo_not_found"}


def test_admin_review_workflow_approves_and_unlocks_partner_role_switch(
    admin_env, test_db_connection
):
    partner, partner_client = _submitted_partner(admin_env, test_db_connection, "review-approve")
    admin = create_admin_account(test_db_connection, "review-admin", full_name="Reviewer One")
    admin_client, _ = _login_admin(admin_env, test_db_connection, admin)

    started = admin_client.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "under_review"},
    )
    assert started.status_code == 200, started.get_json()
    started_body = started.get_json()
    assert started_body["review"]["from_status"] == "submitted"
    assert started_body["review"]["to_status"] == "under_review"
    assert started_body["review"]["reviewer_user_id"] == admin.user_id
    assert started_body["review"]["reviewer_user_id"] != partner.user_id
    assert started_body["application"]["kyc"]["status"] == "under_review"
    assert started_body["application"]["allowed_review_targets"] == [
        "approved",
        "rejected",
        "resubmission_required",
    ]

    approved = admin_client.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "approved"},
    )
    assert approved.status_code == 200, approved.get_json()
    approved_body = approved.get_json()
    assert approved_body["review"]["from_status"] == "under_review"
    assert approved_body["review"]["to_status"] == "approved"
    assert approved_body["application"]["kyc"]["status"] == "approved"
    assert approved_body["application"]["kyc"]["approval_status"] == "approved"
    assert approved_body["application"]["allowed_review_targets"] == []
    assert [review["to_status"] for review in approved_body["application"]["reviews"]] == [
        "approved",
        "under_review",
    ]
    assert approved_body["application"]["reviews"][0]["reviewer_full_name"] == "Reviewer One"

    assert partner_client.get("/api/partner/kyc").get_json()["status"] == "approved"
    switched = partner_client.post("/api/auth/switch-role", json={"role": "partner"})
    assert switched.status_code == 200
    assert switched.get_json() == {"active_role": "partner"}

    repeated = admin_client.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "approved"},
    )
    assert repeated.status_code == 409
    assert repeated.get_json() == {"error": "invalid_kyc_transition"}


def test_admin_review_reject_resubmission_and_input_guards(admin_env, test_db_connection):
    rejected_partner, _ = _submitted_partner(admin_env, test_db_connection, "review-reject")
    resubmit_partner, resubmit_client = _submitted_partner(
        admin_env,
        test_db_connection,
        "review-resubmit",
        aadhaar_number="345678901234",
        pan_number="FGHIJ5678K",
    )
    admin = create_admin_account(test_db_connection, "review-actions-admin")
    admin_client, _ = _login_admin(admin_env, test_db_connection, admin)

    assert admin_client.post(
        f"/api/admin/partner-applications/{rejected_partner.user_id}/review",
        json={"target_status": "under_review"},
    ).status_code == 200

    spoofed = admin_client.post(
        f"/api/admin/partner-applications/{rejected_partner.user_id}/review",
        json={"target_status": "rejected", "reason": "Clear reason", "reviewer_user_id": 1},
    )
    assert spoofed.status_code == 400
    assert spoofed.get_json() == {"error": "invalid_review_data"}

    for payload in (
        {"target_status": "rejected"},
        {"target_status": "rejected", "reason": "   "},
        {"target_status": "resubmission_required", "reason": "Fix docs"},
        {"target_status": "resubmission_required", "required_document_types": ["pan"]},
        {
            "target_status": "resubmission_required",
            "reason": "Fix docs",
            "required_document_types": ["voter_id"],
        },
        {
            "target_status": "resubmission_required",
            "reason": "Fix docs",
            "required_document_types": ["pan", "pan"],
        },
    ):
        response = admin_client.post(
            f"/api/admin/partner-applications/{rejected_partner.user_id}/review",
            json=payload,
        )
        assert response.status_code == 400
        assert response.get_json() == {"error": "invalid_review_data"}

    rejected = admin_client.post(
        f"/api/admin/partner-applications/{rejected_partner.user_id}/review",
        json={"target_status": "rejected", "reason": "  PAN image is unreadable  "},
    )
    assert rejected.status_code == 200, rejected.get_json()
    rejected_body = rejected.get_json()
    assert rejected_body["application"]["kyc"]["status"] == "rejected"
    assert rejected_body["application"]["kyc"]["approval_status"] == "rejected"
    assert rejected_body["review"]["reason"] == "PAN image is unreadable"
    assert rejected_body["application"]["allowed_review_targets"] == []

    assert admin_client.post(
        f"/api/admin/partner-applications/{resubmit_partner.user_id}/review",
        json={"target_status": "under_review"},
    ).status_code == 200
    resubmission = admin_client.post(
        f"/api/admin/partner-applications/{resubmit_partner.user_id}/review",
        json={
            "target_status": "resubmission_required",
            "reason": "  Replace PAN and address proof  ",
            "required_document_types": ["pan", "address_proof"],
        },
    )
    assert resubmission.status_code == 200, resubmission.get_json()
    resubmission_body = resubmission.get_json()
    assert resubmission_body["application"]["kyc"]["status"] == "resubmission_required"
    assert resubmission_body["review"]["required_document_types"] == ["pan", "address_proof"]
    assert resubmission_body["review"]["reason"] == "Replace PAN and address proof"
    assert resubmission_body["application"]["allowed_review_targets"] == []

    partner_state = resubmit_client.get("/api/partner/kyc").get_json()
    assert partner_state["status"] == "resubmission_required"
    assert partner_state["replacement_required_document_types"] == ["pan", "address_proof"]
    assert partner_state["can_upload"] is True

    pan_replacement = upload_document(
        resubmit_client, "pan", pdf_bytes(), document_number="FGHIJ5678K"
    )
    assert pan_replacement.status_code == 201
    address_replacement = upload_document(
        resubmit_client,
        "address_proof",
        image_bytes("JPEG"),
        filename="new-address.jpg",
        mimetype="image/jpeg",
    )
    assert address_replacement.status_code == 201
    resubmitted = resubmit_client.post("/api/partner/kyc/submit")
    assert resubmitted.status_code == 200
    assert resubmitted.get_json()["status"] == "submitted"

    detail = admin_client.get(
        f"/api/admin/partner-applications/{resubmit_partner.user_id}"
    ).get_json()["application"]
    assert detail["allowed_review_targets"] == ["under_review"]


def test_review_requires_active_admin_and_forbids_self_review(admin_env, test_db_connection):
    partner = create_account(test_db_connection, "review-guard-partner")
    _insert_profile_row(test_db_connection, partner.user_id)

    inactive_admin = create_admin_account(
        test_db_connection, "review-guard-inactive-admin", admin_active=False
    )
    with pytest.raises(PartnerKycError) as exc:
        partner_kyc_service.review_transition(
            inactive_admin.user_id, partner.user_id, "under_review"
        )
    assert (exc.value.code, exc.value.status) == ("reviewer_not_authorized", 403)

    self_admin = create_admin_account(test_db_connection, "review-guard-self-admin")
    _insert_profile_row(test_db_connection, self_admin.user_id)
    self_client, _ = _login_admin(admin_env, test_db_connection, self_admin)
    response = self_client.post(
        f"/api/admin/partner-applications/{self_admin.user_id}/review",
        json={"target_status": "under_review"},
    )
    assert response.status_code == 403
    assert response.get_json() == {"error": "self_review_forbidden"}


def test_create_admin_cli_prompts_hidden_password_and_handles_mismatch(
    monkeypatch, capsys
):
    import create_admin

    provisioned = []
    monkeypatch.setattr(create_admin, "init_db_pool", lambda: None)
    monkeypatch.setattr(create_admin, "close_db_pool", lambda: None)
    monkeypatch.setattr(
        create_admin,
        "provision_admin",
        lambda *args: provisioned.append(args)
        or {"id": 7, "email": "cli-admin@example.test"},
    )

    prompts = iter(["CLI Admin", "cli-admin@example.test", "+919876543210"])
    monkeypatch.setattr("builtins.input", lambda label: next(prompts))
    monkeypatch.setattr(create_admin, "getpass", lambda label: "cli-admin-password")
    assert create_admin.main() == 0
    assert provisioned == [
        ("CLI Admin", "cli-admin@example.test", "+919876543210", "cli-admin-password")
    ]
    captured = capsys.readouterr()
    assert "cli-admin-password" not in captured.out + captured.err
    assert "cli-admin@example.test" in captured.out

    provisioned.clear()
    prompts = iter(["CLI Admin", "cli-admin@example.test", "+919876543210"])
    monkeypatch.setattr("builtins.input", lambda label: next(prompts))
    passwords = iter(["first-password", "second-password"])
    monkeypatch.setattr(create_admin, "getpass", lambda label: next(passwords))
    assert create_admin.main() == 1
    assert provisioned == []
    captured = capsys.readouterr()
    assert "passwords do not match" in captured.err.lower()
    assert "first-password" not in captured.out + captured.err
    assert "second-password" not in captured.out + captured.err
