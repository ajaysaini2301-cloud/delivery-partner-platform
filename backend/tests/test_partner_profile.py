"""Integration tests for Partner profile APIs, authorization and private photos."""

import pytest

from app.services import authorization
from app.services.authorization import AuthError
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_account,
    create_test_app,
    image_bytes,
    parse_dev_otp,
    patch_database,
    profile_payload,
    upload_photo,
    with_session,
)


@pytest.fixture
def partner_env(monkeypatch, test_db_connection, tmp_path):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", str(tmp_path / "private"))
    monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", "aadhaar,pan,address_proof")
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def test_profile_and_kyc_routes_require_partner_onboarding_access(partner_env, test_db_connection):
    anonymous = partner_env.test_client()
    for method, path in (
        ("get", "/api/partner/profile"),
        ("put", "/api/partner/profile"),
        ("get", "/api/partner/kyc"),
        ("post", "/api/partner/kyc/submit"),
    ):
        response = getattr(anonymous, method)(path, json={} if method in {"put", "post"} else None)
        assert response.status_code == 401
        assert response.get_json() == {"error": "unauthenticated"}

    customer = create_account(test_db_connection, "customer-only", roles=("customer",), active_role="customer")
    customer_response = with_session(partner_env, customer.token).get("/api/partner/profile")
    assert customer_response.status_code == 403
    assert customer_response.get_json() == {"error": "role_not_assigned"}

    pending = create_account(test_db_connection, "pending-partner", roles=("partner",), active_role=None)
    pending_response = with_session(partner_env, pending.token).get("/api/partner/profile")
    assert pending_response.status_code == 200
    assert pending_response.get_json()["profile"] is None
    assert pending_response.get_json()["profile_completion"]["percentage"] == 0
    assert pending_response.get_json()["kyc"]["status"] == "not_submitted"

    suspended = create_account(
        test_db_connection, "suspended-partner", roles=("partner",), active_role=None, account_status="suspended"
    )
    suspended_response = with_session(partner_env, suspended.token).get("/api/partner/profile")
    assert suspended_response.status_code == 403
    assert suspended_response.get_json() == {"error": "account_unavailable"}


def test_profile_create_update_and_read_only_account_fields(partner_env, test_db_connection, tmp_path):
    account = create_account(test_db_connection, "profile-crud", full_name="Asha Partner")
    client = with_session(partner_env, account.token)

    empty = client.get("/api/partner/profile")
    assert empty.status_code == 200
    assert empty.get_json()["account"] == {
        "full_name": "Asha Partner",
        "email": account.email,
        "mobile": account.mobile,
    }
    assert empty.get_json()["profile_completion"]["missing_fields"] == [
        "date_of_birth", "gender", "address_line", "city", "state", "pincode", "profile_photo",
    ]

    invalid = client.put("/api/partner/profile", json=profile_payload(pincode="012345"))
    assert invalid.status_code == 400
    assert invalid.get_json() == {"error": "invalid_profile_data"}

    underage = client.put("/api/partner/profile", json=profile_payload(date_of_birth="2020-01-01"))
    assert underage.status_code == 400

    forbidden = client.put(
        "/api/partner/profile",
        json={**profile_payload(), "email": "changed@example.test"},
    )
    assert forbidden.status_code == 400
    assert forbidden.get_json() == {"error": "account_fields_read_only"}

    created = client.put("/api/partner/profile", json=profile_payload())
    assert created.status_code == 200
    body = created.get_json()
    assert body["profile"]["city"] == "Pune"
    assert body["profile"]["has_profile_photo"] is False
    assert body["profile"]["editable"] is True
    assert body["profile_completion"] == {
        "completed": False,
        "percentage": 86,
        "missing_fields": ["profile_photo"],
        "required_fields": [
            "date_of_birth", "gender", "address_line", "city", "state", "pincode", "profile_photo",
        ],
    }
    assert body["kyc"] == {"status": "not_submitted", "approval_status": "pending"}

    updated = client.put("/api/partner/profile", json=profile_payload(city="Mumbai", pincode="400001"))
    assert updated.status_code == 200
    assert updated.get_json()["profile"]["city"] == "Mumbai"
    assert updated.get_json()["profile"]["pincode"] == "400001"

    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT email, mobile, full_name FROM users WHERE id = %s", (account.user_id,))
        assert cursor.fetchone() == (account.email, account.mobile, "Asha Partner")
        cursor.execute("SELECT profile_photo_storage_key FROM partner_profiles WHERE user_id = %s", (account.user_id,))
        assert cursor.fetchone()[0] is None


def test_private_profile_photo_upload_progress_state_and_fetch(partner_env, test_db_connection, tmp_path):
    account = create_account(test_db_connection, "photo-upload")
    client = with_session(partner_env, account.token)

    missing_profile = upload_photo(client, image_bytes("PNG"))
    assert missing_profile.status_code == 409
    assert missing_profile.get_json() == {"error": "profile_required"}

    assert client.put("/api/partner/profile", json=profile_payload()).status_code == 200

    no_file = client.post("/api/partner/profile/photo", data={}, content_type="multipart/form-data")
    assert no_file.status_code == 400
    assert no_file.get_json() == {"error": "file_required"}

    bad_content = upload_photo(client, b"not a real png", filename="photo.png", mimetype="image/png")
    assert bad_content.status_code == 400
    assert bad_content.get_json() == {"error": "invalid_file_content"}

    bad_extension = upload_photo(client, image_bytes("PNG"), filename="photo.pdf", mimetype="image/png")
    assert bad_extension.status_code == 415
    assert bad_extension.get_json() == {"error": "unsupported_file_type"}

    png = image_bytes("PNG")
    uploaded = upload_photo(client, png, filename="my-real-name.png", mimetype="image/png")
    assert uploaded.status_code == 200
    body = uploaded.get_json()
    assert body["profile"]["has_profile_photo"] is True
    assert body["profile_completion"]["completed"] is True
    assert body["profile_completion"]["percentage"] == 100

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT profile_photo_storage_key, profile_photo_mime_type, profile_photo_size_bytes
               FROM partner_profiles WHERE user_id = %s""",
            (account.user_id,),
        )
        storage_key, mime_type, size_bytes = cursor.fetchone()
    assert storage_key.startswith("profile-photos/")
    assert "my-real-name" not in storage_key
    assert mime_type == "image/png"
    assert size_bytes == len(png)
    stored_path = tmp_path / "private" / storage_key
    assert stored_path.read_bytes() == png
    assert "profile_photo_storage_key" not in uploaded.get_data(as_text=True)

    fetched = client.get("/api/partner/profile/photo")
    assert fetched.status_code == 200
    assert fetched.data == png
    assert fetched.mimetype == "image/png"
    assert fetched.headers["Cache-Control"] == "private, no-store"
    assert fetched.headers["X-Content-Type-Options"] == "nosniff"

    webp = image_bytes("WEBP")
    replaced = upload_photo(client, webp, filename="new.webp", mimetype="image/webp")
    assert replaced.status_code == 200
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT profile_photo_storage_key FROM partner_profiles WHERE user_id = %s",
            (account.user_id,),
        )
        new_key = cursor.fetchone()[0]
    assert new_key != storage_key
    assert not stored_path.exists()
    assert (tmp_path / "private" / new_key).read_bytes() == webp
    assert client.get("/api/partner/profile/photo").data == webp


def test_profile_photo_is_owner_scoped(partner_env, test_db_connection):
    first = create_account(test_db_connection, "photo-owner-a")
    second = create_account(test_db_connection, "photo-owner-b")
    first_client = with_session(partner_env, first.token)
    second_client = with_session(partner_env, second.token)

    assert first_client.put("/api/partner/profile", json=profile_payload()).status_code == 200
    assert first_client.put("/api/partner/profile", json=profile_payload()).status_code == 200
    first_photo = image_bytes("PNG")
    assert upload_photo(first_client, first_photo).status_code == 200

    missing = second_client.get("/api/partner/profile/photo")
    assert missing.status_code == 404
    assert missing.get_json() == {"error": "profile_photo_not_found"}

    assert second_client.put("/api/partner/profile", json=profile_payload(city="Delhi")).status_code == 200
    second_photo = image_bytes("JPEG")
    assert upload_photo(second_client, second_photo, filename="p.jpg", mimetype="image/jpeg").status_code == 200
    own = second_client.get("/api/partner/profile/photo")
    assert own.status_code == 200
    assert own.data == second_photo
    assert own.data != first_photo

    # Payload cannot target another account or alter verified identity fields.
    targeted = second_client.put(
        "/api/partner/profile",
        json={**profile_payload(city="Chennai"), "user_id": first.user_id},
    )
    assert targeted.status_code == 400
    assert targeted.get_json() == {"error": "invalid_profile_data"}
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT city FROM partner_profiles WHERE user_id = %s", (first.user_id,))
        assert cursor.fetchone()[0] == "Pune"


def test_public_partner_photo_requires_sign_in_and_approved_account(partner_env, test_db_connection):
    partner = create_account(test_db_connection, "photo-public-p")
    partner_client = with_session(partner_env, partner.token)
    assert partner_client.put("/api/partner/profile", json=profile_payload()).status_code == 200
    photo = image_bytes("PNG")
    assert upload_photo(partner_client, photo).status_code == 200

    viewer = create_account(
        test_db_connection, "photo-public-c", roles=("customer",), active_role="customer"
    )
    viewer_client = with_session(partner_env, viewer.token)
    anonymous = partner_env.test_client()

    assert anonymous.get(f"/api/partners/{partner.user_id}/photo").status_code == 401

    # A pending Partner's photo is not exposed to other accounts.
    pending = viewer_client.get(f"/api/partners/{partner.user_id}/photo")
    assert pending.status_code == 404
    assert pending.get_json() == {"error": "profile_photo_not_found"}

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """UPDATE partner_profiles SET kyc_status = 'approved', approval_status = 'approved'
               WHERE user_id = %s""",
            (partner.user_id,),
        )
    fetched = viewer_client.get(f"/api/partners/{partner.user_id}/photo")
    assert fetched.status_code == 200
    assert fetched.data == photo
    assert fetched.mimetype == "image/png"
    assert fetched.headers["Cache-Control"] == "private, max-age=300"
    assert fetched.headers["X-Content-Type-Options"] == "nosniff"
    # The Partner's own photo endpoint keeps its no-store caching.
    own = partner_client.get("/api/partner/profile/photo")
    assert own.data == photo and own.headers["Cache-Control"] == "private, no-store"

    # An approved Partner without a photo returns 404.
    other = create_account(test_db_connection, "photo-public-empty")
    other_client = with_session(partner_env, other.token)
    assert other_client.put("/api/partner/profile", json=profile_payload()).status_code == 200
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """UPDATE partner_profiles SET kyc_status = 'approved', approval_status = 'approved'
               WHERE user_id = %s""",
            (other.user_id,),
        )
    assert viewer_client.get(f"/api/partners/{other.user_id}/photo").status_code == 404

    # Suspended accounts are not exposed.
    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE users SET account_status = 'suspended' WHERE id = %s", (partner.user_id,))
    assert viewer_client.get(f"/api/partners/{partner.user_id}/photo").status_code == 404


@pytest.mark.parametrize("locked_status", ["submitted", "under_review", "approved", "rejected"])
def test_profile_and_photo_are_locked_during_review_and_final_states(
    partner_env, test_db_connection, locked_status
):
    account = create_account(test_db_connection, f"locked-{locked_status}")
    client = with_session(partner_env, account.token)
    assert client.put("/api/partner/profile", json=profile_payload()).status_code == 200
    assert upload_photo(client, image_bytes("PNG")).status_code == 200
    approval_status = {"approved": "approved", "rejected": "rejected"}.get(locked_status, "pending")
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "UPDATE partner_profiles SET kyc_status = %s, approval_status = %s WHERE user_id = %s",
            (locked_status, approval_status, account.user_id),
        )

    update = client.put("/api/partner/profile", json=profile_payload(city="Nagpur"))
    assert update.status_code == 409
    assert update.get_json() == {"error": "kyc_locked"}

    photo = upload_photo(client, image_bytes("JPEG"), filename="new.jpg", mimetype="image/jpeg")
    assert photo.status_code == 409
    assert photo.get_json() == {"error": "kyc_locked"}

    payload = client.get("/api/partner/profile").get_json()
    assert payload["profile"]["editable"] is False
    assert payload["profile"]["city"] == "Pune"


def test_pending_and_approved_partner_status_loader_is_db_authoritative(
    partner_env, test_db_connection, monkeypatch
):
    pending = create_account(test_db_connection, "approval-loader", active_role="partner")
    adapter = patch_database(monkeypatch, test_db_connection)
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles
                   (user_id, date_of_birth, gender, address_line, city, state, pincode)
               VALUES (%s, '1995-05-15', 'female', '12 Lake View Road', 'Pune', 'Maharashtra', '411001')""",
            (pending.user_id,),
        )

    pending_account = authorization.load_account_for_session(adapter, authorization.token_hash(pending.token))
    assert pending_account.partner_approval_status == "pending"
    with pytest.raises(AuthError) as exc:
        authorization.require_approved_partner(pending_account)
    assert (exc.value.code, exc.value.status) == ("partner_approval_required", 403)

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "UPDATE partner_profiles SET kyc_status = 'approved', approval_status = 'approved' WHERE user_id = %s",
            (pending.user_id,),
        )
    approved_account = authorization.load_account_for_session(adapter, authorization.token_hash(pending.token))
    assert approved_account.partner_approval_status == "approved"
    authorization.require_approved_partner(approved_account)


def test_login_payload_includes_partner_approval_status(
    partner_env, test_db_connection, monkeypatch, capsys
):
    monkeypatch.setenv("DEV_MODE", "true")
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.setenv("APP_ENV", "development")
    partner_env.config["SESSION_COOKIE_SECURE"] = False
    account = create_account(test_db_connection, "login-approval-status")
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles
                   (user_id, date_of_birth, gender, address_line, city, state, pincode)
               VALUES (%s, '1995-05-15', 'female', '12 Lake View Road', 'Pune', 'Maharashtra', '411001')""",
            (account.user_id,),
        )

    client = partner_env.test_client()
    request_otp = client.post("/api/auth/login", json={"email_or_mobile": account.email})
    assert request_otp.status_code == 200, request_otp.get_json()
    otp = parse_dev_otp(capsys.readouterr().out, "login")
    logged_in = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": account.email, "otp": otp},
    )
    assert logged_in.status_code == 200, logged_in.get_json()
    assert logged_in.get_json()["user"]["partner_approval_status"] == "pending"

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "UPDATE partner_profiles SET kyc_status = 'approved', approval_status = 'approved' WHERE user_id = %s",
            (account.user_id,),
        )
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.get_json()["user"]["partner_approval_status"] == "approved"


def test_login_session_cookie_is_sent_to_partner_routes_and_cleared_on_logout(
    partner_env, test_db_connection, monkeypatch, capsys
):
    monkeypatch.setenv("DEV_MODE", "true")
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.setenv("APP_ENV", "development")
    partner_env.config["SESSION_COOKIE_SECURE"] = False
    account = create_account(test_db_connection, "login-cookie-path")

    client = partner_env.test_client()
    request_otp = client.post(
        "/api/auth/login",
        json={"email_or_mobile": account.email, "password": "ignored-legacy-password"},
    )
    assert request_otp.status_code == 200, request_otp.get_json()
    assert "user" not in request_otp.get_json()
    otp = parse_dev_otp(capsys.readouterr().out, "login")

    login = client.post(
        "/api/auth/login/verify-otp",
        json={"email_or_mobile": account.email, "otp": otp},
    )
    assert login.status_code == 200, login.get_json()
    assert login.get_json()["user"]["email"] == account.email
    login_cookies = login.headers.getlist("Set-Cookie")
    assert any(
        header.startswith(f"{authorization.SESSION_COOKIE}=")
        and "Path=/api" in header
        and "Path=/api/auth" not in header
        for header in login_cookies
    )
    assert any(
        header.startswith(f"{authorization.SESSION_COOKIE}=;")
        and "Path=/api/auth" in header
        for header in login_cookies
    )

    profile = client.get("/api/partner/profile")
    assert profile.status_code == 200, profile.get_json()
    assert profile.get_json()["profile"] is None

    logout = client.post("/api/auth/logout")
    assert logout.status_code == 200
    logout_cookies = logout.headers.getlist("Set-Cookie")
    assert any(
        header.startswith(f"{authorization.SESSION_COOKIE}=") and "Path=/api;" in header
        for header in logout_cookies
    )
    assert any(
        header.startswith(f"{authorization.SESSION_COOKIE}=") and "Path=/api/auth" in header
        for header in logout_cookies
    )
    assert client.get("/api/partner/profile").status_code == 401
