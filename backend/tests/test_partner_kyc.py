"""Integration tests for Partner KYC uploads, private access and lifecycle APIs."""

import logging

import pytest

from app.services import partner_kyc_service
from app.services.partner_kyc_service import PartnerKycError
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_account,
    create_admin_account,
    create_complete_profile,
    create_ready_draft,
    create_test_app,
    image_bytes,
    patch_database,
    pdf_bytes,
    profile_payload,
    upload_document,
    with_session,
)


@pytest.fixture
def partner_env(monkeypatch, test_db_connection, tmp_path):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", str(tmp_path / "private"))
    monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", "aadhaar,pan,address_proof")
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def test_kyc_requires_profile_complete_documents_and_valid_submission(partner_env, test_db_connection, tmp_path):
    account = create_account(test_db_connection, "kyc-required-flow")
    client = with_session(partner_env, account.token)

    initial = client.get("/api/partner/kyc")
    assert initial.status_code == 200
    body = initial.get_json()
    assert body["status"] == "not_submitted"
    assert body["profile_required"] is True
    assert body["can_upload"] is False
    assert body["can_submit"] is False
    assert body["outstanding_document_types"] == ["aadhaar", "pan", "address_proof"]

    no_profile = upload_document(client, "aadhaar", pdf_bytes(), document_number="234567890123")
    assert no_profile.status_code == 409
    assert no_profile.get_json() == {"error": "profile_required"}
    assert client.post("/api/partner/kyc/submit").get_json() == {"error": "profile_required"}
    assert not (tmp_path / "private" / "kyc").exists()

    assert client.put("/api/partner/profile", json=profile_payload()).status_code == 200

    response = upload_document(client, "aadhaar", pdf_bytes(), document_number="234567890123")
    assert response.status_code == 201
    assert response.get_json()["status"] == "draft"
    response = upload_document(client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert response.status_code == 201
    response = upload_document(
        client,
        "address_proof",
        image_bytes("PNG"),
        filename="address.png",
        mimetype="image/png",
    )
    assert response.status_code == 201
    draft = response.get_json()
    assert draft["profile_complete"] is False
    assert draft["profile_missing_fields"] == ["profile_photo"]
    assert draft["can_submit"] is False
    assert draft["outstanding_document_types"] == []

    incomplete = client.post("/api/partner/kyc/submit")
    assert incomplete.status_code == 409
    assert incomplete.get_json() == {"error": "profile_incomplete"}

    from partner_test_helpers import upload_photo

    assert upload_photo(client, image_bytes("JPEG"), filename="photo.jpg", mimetype="image/jpeg").status_code == 200
    ready = client.get("/api/partner/kyc").get_json()
    assert ready["profile_complete"] is True
    assert ready["can_submit"] is True

    submitted = client.post("/api/partner/kyc/submit")
    assert submitted.status_code == 200
    submitted_body = submitted.get_json()
    assert submitted_body["status"] == "submitted"
    assert submitted_body["approval_status"] == "pending"
    assert submitted_body["submitted_at"] is not None
    assert submitted_body["can_upload"] is False
    assert submitted_body["can_submit"] is False

    blocked_upload = upload_document(
        client, "pan", image_bytes("PNG"), filename="pan.png", mimetype="image/png", document_number="ABCDE1234F"
    )
    assert blocked_upload.status_code == 409
    assert blocked_upload.get_json() == {"error": "kyc_locked"}
    blocked_submit = client.post("/api/partner/kyc/submit")
    assert blocked_submit.status_code == 409
    assert blocked_submit.get_json() == {"error": "kyc_locked"}


def test_kyc_document_upload_versioning_private_storage_and_no_number_exposure(
    partner_env, test_db_connection, tmp_path, caplog
):
    caplog.set_level(logging.DEBUG)
    account = create_account(test_db_connection, "kyc-upload-version")
    client = with_session(partner_env, account.token)
    create_complete_profile(client)

    first_pdf = pdf_bytes()
    first = upload_document(
        client,
        "aadhaar",
        first_pdf,
        filename="aadhaar.pdf",
        mimetype="application/pdf",
        document_number="2345 6789 0123",
    )
    assert first.status_code == 201
    first_text = first.get_data(as_text=True)
    for sensitive in ("234567890123", "2345 6789 0123", "file_storage_key", "document_number_hash", "kyc/"):
        assert sensitive not in first_text
    body = first.get_json()
    assert body["status"] == "draft"
    assert len(body["documents"]) == 1
    first_document = body["documents"][0]
    assert first_document["document_type"] == "aadhaar"
    assert first_document["version"] == 1
    assert first_document["has_document_number"] is True

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT partner_profile_id, document_type, document_number_hash, file_storage_key,
                      file_sha256, mime_type, version, is_current
               FROM partner_kyc_documents WHERE id = %s""",
            (first_document["id"],),
        )
        row = cursor.fetchone()
    assert row[0] == account.user_id
    assert len(row[2]) == 64
    assert "234567890123" not in row[2]
    assert row[3].startswith("kyc/") and "aadhaar" not in row[3]
    assert len(row[4]) == 64
    assert (row[5], row[6], row[7]) == ("application/pdf", 1, True)
    first_path = tmp_path / "private" / row[3]
    assert first_path.read_bytes() == first_pdf

    second_image = image_bytes("JPEG")
    second = upload_document(
        client,
        "aadhaar",
        second_image,
        filename="aadhaar.jpg",
        mimetype="image/jpeg",
        document_number="2345-6789-0123",
    )
    assert second.status_code == 201
    documents = second.get_json()["documents"]
    assert len(documents) == 1
    assert documents[0]["id"] != first_document["id"]
    assert documents[0]["version"] == 2
    assert documents[0]["mime_type"] == "image/jpeg"

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT id, is_current, superseded_at, file_storage_key, document_number_hash
               FROM partner_kyc_documents
               WHERE partner_profile_id = %s AND document_type = 'aadhaar'
               ORDER BY version""",
            (account.user_id,),
        )
        history = cursor.fetchall()
    assert len(history) == 2
    assert history[0][1] is False and history[0][2] is not None
    assert history[1][1] is True and history[1][2] is None
    assert history[0][4] == history[1][4]
    assert history[0][3] == row[3]
    assert first_path.exists()
    assert (tmp_path / "private" / history[1][3]).read_bytes() == second_image
    assert "234567890123" not in caplog.text
    assert "2345 6789 0123" not in caplog.text

    pan = upload_document(client, "pan", pdf_bytes(), document_number="abcde1234f")
    assert pan.status_code == 201
    pan_document = pan.get_json()["documents"][1]
    assert pan_document["document_type"] == "pan" and pan_document["has_document_number"] is True

    address = upload_document(
        client,
        "address_proof",
        image_bytes("PNG"),
        filename="address.png",
        mimetype="image/png",
    )
    assert address.status_code == 201
    assert address.get_json()["documents"][2]["has_document_number"] is False


def test_invalid_kyc_uploads_are_rejected_without_creating_rows_or_files(
    partner_env, test_db_connection, tmp_path
):
    account = create_account(test_db_connection, "kyc-invalid-uploads")
    client = with_session(partner_env, account.token)
    create_complete_profile(client)

    cases = [
        ("document_type", upload_document(client, "voter_id", pdf_bytes(), document_number="123"), 400, "invalid_document_type"),
        ("missing pan number", upload_document(client, "pan", pdf_bytes()), 400, "invalid_document_number"),
        ("invalid pan", upload_document(client, "pan", pdf_bytes(), document_number="12345"), 400, "invalid_document_number"),
        ("invalid aadhaar", upload_document(client, "aadhaar", pdf_bytes(), document_number="123456789012"), 400, "invalid_document_number"),
        (
            "address number",
            upload_document(client, "address_proof", pdf_bytes(), document_number="123"),
            400,
            "document_number_not_supported",
        ),
        (
            "wrong extension",
            upload_document(
                client, "pan", image_bytes("PNG"), filename="pan.txt", mimetype="image/png", document_number="ABCDE1234F"
            ),
            415,
            "unsupported_file_type",
        ),
        (
            "forged pdf",
            upload_document(
                client, "pan", b"%PDF-1.4\nnot a pdf", filename="pan.pdf", mimetype="application/pdf", document_number="ABCDE1234F"
            ),
            400,
            "invalid_file_content",
        ),
        (
            "truncated image",
            upload_document(
                client,
                "address_proof",
                image_bytes("PNG")[:-10],
                filename="address.png",
                mimetype="image/png",
            ),
            400,
            "invalid_file_content",
        ),
    ]
    for label, response, expected_status, expected_code in cases:
        assert response.status_code == expected_status, (label, response.get_json())
        assert response.get_json() == {"error": expected_code}, label

    missing_file = client.post(
        "/api/partner/kyc/documents",
        data={"document_type": "pan", "document_number": "ABCDE1234F"},
        content_type="multipart/form-data",
    )
    assert missing_file.status_code == 400
    assert missing_file.get_json() == {"error": "document_required"}

    kyc = client.get("/api/partner/kyc").get_json()
    assert kyc["status"] == "not_submitted"
    assert kyc["documents"] == []
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM partner_kyc_documents WHERE partner_profile_id = %s", (account.user_id,))
        assert cursor.fetchone()[0] == 0
    kyc_folder = tmp_path / "private" / "kyc"
    assert not kyc_folder.exists() or list(kyc_folder.iterdir()) == []


def test_duplicate_current_document_number_is_rejected_and_file_cleaned_up(partner_env, test_db_connection, tmp_path):
    first = create_account(test_db_connection, "kyc-dup-first")
    second = create_account(test_db_connection, "kyc-dup-second")
    first_client = with_session(partner_env, first.token)
    second_client = with_session(partner_env, second.token)
    create_complete_profile(first_client)
    create_complete_profile(second_client)

    accepted = upload_document(first_client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert accepted.status_code == 201
    kyc_folder = tmp_path / "private" / "kyc"
    assert len(list(kyc_folder.iterdir())) == 1

    duplicate = upload_document(second_client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert duplicate.status_code == 409
    assert duplicate.get_json() == {"error": "duplicate_document_number"}
    assert len(list(kyc_folder.iterdir())) == 1
    second_kyc = second_client.get("/api/partner/kyc").get_json()
    assert second_kyc["status"] == "not_submitted"
    assert second_kyc["documents"] == []


def test_kyc_documents_are_private_owner_scoped_downloads(partner_env, test_db_connection):
    owner = create_account(test_db_connection, "kyc-owner")
    stranger = create_account(test_db_connection, "kyc-stranger")
    owner_client = with_session(partner_env, owner.token)
    stranger_client = with_session(partner_env, stranger.token)

    create_complete_profile(owner_client)
    create_complete_profile(stranger_client)
    pdf = pdf_bytes()
    uploaded = upload_document(owner_client, "pan", pdf, document_number="ABCDE1234F")
    assert uploaded.status_code == 201
    document_id = uploaded.get_json()["documents"][0]["id"]

    own_file = owner_client.get(f"/api/partner/kyc/documents/{document_id}/file")
    assert own_file.status_code == 200
    assert own_file.data == pdf
    assert own_file.mimetype == "application/pdf"
    assert "attachment" in own_file.headers["Content-Disposition"]
    assert own_file.headers["Cache-Control"] == "private, no-store"
    assert own_file.headers["X-Content-Type-Options"] == "nosniff"
    assert str(document_id) in own_file.headers["Content-Disposition"]

    stranger_upload = upload_document(
        stranger_client,
        "pan",
        image_bytes("PNG"),
        filename="stranger-pan.png",
        mimetype="image/png",
        document_number="FGHIJ5678K",
    )
    assert stranger_upload.status_code == 201
    stranger_doc_id = stranger_upload.get_json()["documents"][0]["id"]

    idor = stranger_client.get(f"/api/partner/kyc/documents/{document_id}/file")
    assert idor.status_code == 404
    assert idor.get_json() == {"error": "document_not_found"}
    assert idor.data != pdf

    own_stranger_file = stranger_client.get(f"/api/partner/kyc/documents/{stranger_doc_id}/file")
    assert own_stranger_file.status_code == 200
    assert own_stranger_file.data == image_bytes("PNG")

    missing = owner_client.get("/api/partner/kyc/documents/999999999/file")
    assert missing.status_code == 404
    assert missing.get_json() == {"error": "document_not_found"}


def test_partner_submission_payload_cannot_force_approval_status(partner_env, test_db_connection):
    account = create_account(test_db_connection, "kyc-force-status")
    client = with_session(partner_env, account.token)
    create_ready_draft(client)

    response = client.post(
        "/api/partner/kyc/submit",
        json={
            "status": "approved",
            "kyc_status": "approved",
            "approval_status": "approved",
            "reviewer_user_id": 1,
        },
    )
    assert response.status_code == 200
    body = response.get_json()
    assert body["status"] == "submitted"
    assert body["approval_status"] == "pending"
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT kyc_status, approval_status FROM partner_profiles WHERE user_id = %s",
            (account.user_id,),
        )
        assert cursor.fetchone() == ("submitted", "pending")
        cursor.execute("SELECT COUNT(*) FROM partner_approval_reviews WHERE partner_profile_id = %s", (account.user_id,))
        assert cursor.fetchone()[0] == 0


def test_resubmission_flow_history_approval_and_partner_role_activation(partner_env, test_db_connection, tmp_path):
    partner = create_account(test_db_connection, "kyc-resubmit-partner")
    reviewer = create_admin_account(test_db_connection, "kyc-resubmit-reviewer")
    client = with_session(partner_env, partner.token)
    create_ready_draft(client)
    submitted = client.post("/api/partner/kyc/submit")
    assert submitted.status_code == 200

    with pytest.raises(PartnerKycError) as exc:
        partner_kyc_service.review_transition(partner.user_id, partner.user_id, "under_review")
    assert (exc.value.code, exc.value.status) == ("self_review_forbidden", 403)

    started = partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")
    assert (started["from_status"], started["to_status"]) == ("submitted", "under_review")
    under_review = client.get("/api/partner/kyc").get_json()
    assert under_review["status"] == "under_review"
    assert under_review["can_upload"] is False
    locked = upload_document(client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert locked.status_code == 409

    requested = partner_kyc_service.review_transition(
        reviewer.user_id,
        partner.user_id,
        "resubmission_required",
        reason="PAN image is unreadable",
        required_document_types=["pan"],
    )
    assert requested["to_status"] == "resubmission_required"
    resubmission = client.get("/api/partner/kyc").get_json()
    assert resubmission["status"] == "resubmission_required"
    assert resubmission["replacement_required_document_types"] == ["pan"]
    assert resubmission["outstanding_document_types"] == ["pan"]
    assert resubmission["can_submit"] is False
    assert resubmission["can_edit_profile"] is True
    assert resubmission["latest_review"]["reason"] == "PAN image is unreadable"
    pan_document = next(doc for doc in resubmission["documents"] if doc["document_type"] == "pan")
    assert pan_document["needs_replacement"] is True

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT id, file_storage_key FROM partner_kyc_documents
               WHERE partner_profile_id = %s AND document_type = 'pan'""",
            (partner.user_id,),
        )
        old_pan_row = cursor.fetchone()
    old_pan_path = tmp_path / "private" / old_pan_row[1]

    early_submit = client.post("/api/partner/kyc/submit")
    assert early_submit.status_code == 409
    assert early_submit.get_json() == {"error": "required_documents_missing"}

    replacement_pdf = pdf_bytes()
    replaced = upload_document(
        client, "pan", replacement_pdf, filename="pan-new.pdf", mimetype="application/pdf", document_number="ABCDE1234F"
    )
    assert replaced.status_code == 201
    after_replace = replaced.get_json()
    assert after_replace["status"] == "resubmission_required"
    assert after_replace["outstanding_document_types"] == []
    assert after_replace["can_submit"] is True
    new_pan = next(doc for doc in after_replace["documents"] if doc["document_type"] == "pan")
    assert new_pan["version"] == 2
    assert new_pan["needs_replacement"] is False
    assert old_pan_path.exists()

    profile_edit = client.put("/api/partner/profile", json=profile_payload(city="Thane"))
    assert profile_edit.status_code == 200

    resubmitted = client.post("/api/partner/kyc/submit")
    assert resubmitted.status_code == 200
    assert resubmitted.get_json()["status"] == "submitted"

    partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")
    approved = partner_kyc_service.review_transition(
        reviewer.user_id, partner.user_id, "approved", reason="Documents verified"
    )
    assert approved["to_status"] == "approved"
    final = client.get("/api/partner/kyc").get_json()
    assert final["status"] == "approved"
    assert final["approval_status"] == "approved"
    assert final["can_upload"] is False and final["can_edit_profile"] is False

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT from_kyc_status, to_kyc_status, reason, required_document_types
               FROM partner_approval_reviews WHERE partner_profile_id = %s ORDER BY id""",
            (partner.user_id,),
        )
        history = cursor.fetchall()
    assert [(row[0], row[1]) for row in history] == [
        ("submitted", "under_review"),
        ("under_review", "resubmission_required"),
        ("submitted", "under_review"),
        ("under_review", "approved"),
    ]
    assert history[1][3] == ["pan"]
    assert history[3][2] == "Documents verified"

    # Approval unlocks the existing server-side partner role switch.
    switched = client.post("/api/auth/switch-role", json={"role": "partner"})
    assert switched.status_code == 200
    assert switched.get_json() == {"active_role": "partner"}
    me = client.get("/api/auth/me").get_json()["user"]
    assert me["active_role"] == "partner"

    locked_upload = upload_document(client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert locked_upload.status_code == 409
    locked_profile = client.put("/api/partner/profile", json=profile_payload(city="Nashik"))
    assert locked_profile.status_code == 409


def test_rejected_kyc_is_final_and_blocks_partner_activation(partner_env, test_db_connection):
    partner = create_account(test_db_connection, "kyc-rejected-partner")
    reviewer = create_admin_account(test_db_connection, "kyc-rejected-reviewer")
    client = with_session(partner_env, partner.token)
    create_ready_draft(client)
    assert client.post("/api/partner/kyc/submit").status_code == 200
    partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")
    rejected = partner_kyc_service.review_transition(
        reviewer.user_id, partner.user_id, "rejected", reason="Submitted details are not valid"
    )
    assert rejected["to_status"] == "rejected"

    state = client.get("/api/partner/kyc").get_json()
    assert state["status"] == "rejected"
    assert state["approval_status"] == "rejected"
    assert state["can_upload"] is False
    assert state["can_edit_profile"] is False
    assert state["latest_review"]["reason"] == "Submitted details are not valid"

    upload = upload_document(client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert upload.status_code == 409
    assert upload.get_json() == {"error": "kyc_locked"}
    submit = client.post("/api/partner/kyc/submit")
    assert submit.status_code == 409
    assert submit.get_json() == {"error": "kyc_locked"}
    edit = client.put("/api/partner/profile", json=profile_payload(city="Surat"))
    assert edit.status_code == 409

    switched = client.post("/api/auth/switch-role", json={"role": "partner"})
    assert switched.status_code == 403
    assert switched.get_json() == {"error": "partner_approval_required"}
