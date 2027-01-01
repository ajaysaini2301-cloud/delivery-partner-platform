"""Internal review transition, schema constraint and configuration tests."""

from __future__ import annotations

from contextlib import contextmanager

import psycopg2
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
    patch_database,
    pdf_bytes,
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


@contextmanager
def _savepoint(connection, name):
    with connection.cursor() as cursor:
        cursor.execute(f"SAVEPOINT {name}")
    try:
        yield
    except Exception:
        with connection.cursor() as cursor:
            cursor.execute(f"ROLLBACK TO SAVEPOINT {name}")
        raise
    finally:
        with connection.cursor() as cursor:
            cursor.execute(f"RELEASE SAVEPOINT {name}")


def _insert_profile(connection, user_id: int, kyc_status: str = "submitted", approval_status: str = "pending"):
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles
                   (user_id, date_of_birth, gender, address_line, city, state, pincode,
                    kyc_status, approval_status)
               VALUES (%s, '1995-05-15', 'female', '12 Lake View Road', 'Pune',
                       'Maharashtra', '411001', %s, %s)""",
            (user_id, kyc_status, approval_status),
        )


def _expect_transition_error(code, status, callback):
    with pytest.raises(PartnerKycError) as exc:
        callback()
    assert (exc.value.code, exc.value.status) == (code, status)


def test_review_transition_validates_inputs_and_requires_db_state(partner_env, test_db_connection):
    partner = create_account(test_db_connection, "transition-partner")
    reviewer = create_admin_account(test_db_connection, "transition-reviewer")
    other = create_account(test_db_connection, "transition-other", roles=(), active_role=None)
    _insert_profile(test_db_connection, partner.user_id)

    _expect_transition_error(
        "invalid_review_data", 400, lambda: partner_kyc_service.review_transition(True, partner.user_id, "under_review")
    )
    _expect_transition_error(
        "invalid_review_data", 400, lambda: partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "draft")
    )
    _expect_transition_error(
        "self_review_forbidden",
        403,
        lambda: partner_kyc_service.review_transition(partner.user_id, partner.user_id, "under_review"),
    )
    _expect_transition_error(
        "reviewer_not_found", 404, lambda: partner_kyc_service.review_transition(999_999_999, partner.user_id, "under_review")
    )
    _expect_transition_error(
        "reviewer_not_authorized",
        403,
        lambda: partner_kyc_service.review_transition(other.user_id, partner.user_id, "under_review"),
    )
    _expect_transition_error(
        "partner_profile_not_found", 404, lambda: partner_kyc_service.review_transition(reviewer.user_id, other.user_id, "under_review")
    )
    _expect_transition_error(
        "invalid_kyc_transition", 409, lambda: partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "approved")
    )

    started = partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")
    assert (started["from_status"], started["to_status"]) == ("submitted", "under_review")
    assert started["required_document_types"] == []
    assert started["reason"] is None

    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "resubmission_required"),
    )
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(
            reviewer.user_id, partner.user_id, "resubmission_required", reason="Missing docs"
        ),
    )
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(
            reviewer.user_id,
            partner.user_id,
            "resubmission_required",
            reason="Missing docs",
            required_document_types=["voter_id"],
        ),
    )
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(
            reviewer.user_id,
            partner.user_id,
            "resubmission_required",
            reason="Missing docs",
            required_document_types=["pan", "pan"],
        ),
    )
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(
            reviewer.user_id, partner.user_id, "approved", required_document_types=["pan"]
        ),
    )
    _expect_transition_error(
        "invalid_kyc_transition",
        409,
        lambda: partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review"),
    )
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "approved", reason="x" * 1001),
    )

    # Whitespace-only reasons are treated as absent.
    _expect_transition_error(
        "invalid_review_data",
        400,
        lambda: partner_kyc_service.review_transition(
            reviewer.user_id, partner.user_id, "resubmission_required", reason="   ", required_document_types=["pan"]
        ),
    )

    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT kyc_status, approval_status FROM partner_profiles WHERE user_id = %s", (partner.user_id,))
        assert cursor.fetchone() == ("under_review", "pending")
        cursor.execute(
            "SELECT COUNT(*) FROM partner_approval_reviews WHERE partner_profile_id = %s", (partner.user_id,)
        )
        assert cursor.fetchone()[0] == 1


def test_required_document_types_configuration(monkeypatch):
    monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", " pan , PAN,address_proof ")
    assert partner_kyc_service.required_document_types() == ["pan", "address_proof"]
    for invalid in ("", "   ", "voter_id", "pan,voter_id"):
        monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", invalid)
        with pytest.raises(RuntimeError):
            partner_kyc_service.required_document_types()


def test_only_configured_required_documents_gate_submission(partner_env, test_db_connection, monkeypatch):
    monkeypatch.setenv("KYC_REQUIRED_DOCUMENT_TYPES", "pan")
    account = create_account(test_db_connection, "kyc-config-subset")
    client = with_session(partner_env, account.token)
    create_complete_profile(client)

    initial = client.get("/api/partner/kyc").get_json()
    assert initial["required_document_types"] == ["pan"]
    assert initial["outstanding_document_types"] == ["pan"]
    assert initial["can_submit"] is False

    optional = upload_document(client, "aadhaar", pdf_bytes(), document_number="234567890123")
    assert optional.status_code == 201
    optional_body = optional.get_json()
    aadhaar_doc = next(doc for doc in optional_body["documents"] if doc["document_type"] == "aadhaar")
    assert aadhaar_doc["is_required"] is False
    assert optional_body["outstanding_document_types"] == ["pan"]
    assert optional_body["can_submit"] is False

    required = upload_document(client, "pan", pdf_bytes(), document_number="ABCDE1234F")
    assert required.status_code == 201
    ready = required.get_json()
    pan_doc = next(doc for doc in ready["documents"] if doc["document_type"] == "pan")
    assert pan_doc["is_required"] is True
    assert ready["outstanding_document_types"] == []
    assert ready["can_submit"] is True

    submitted = client.post("/api/partner/kyc/submit")
    assert submitted.status_code == 200
    assert submitted.get_json()["status"] == "submitted"


def test_profile_review_history_is_append_only_and_schema_rejects_inconsistent_rows(
    partner_env, test_db_connection
):
    partner = create_account(test_db_connection, "constraints-partner")
    reviewer = create_admin_account(test_db_connection, "constraints-reviewer")
    _insert_profile(test_db_connection, partner.user_id)

    with pytest.raises(psycopg2.errors.CheckViolation):
        with _savepoint(test_db_connection, "sp_bad_approval"):
            with test_db_connection.cursor() as cursor:
                cursor.execute(
                    "UPDATE partner_profiles SET kyc_status = 'approved' WHERE user_id = %s",
                    (partner.user_id,),
                )
    with pytest.raises(psycopg2.errors.CheckViolation):
        with _savepoint(test_db_connection, "sp_bad_review_shape"):
            with test_db_connection.cursor() as cursor:
                cursor.execute(
                    """INSERT INTO partner_approval_reviews
                           (partner_profile_id, reviewer_user_id, from_kyc_status, to_kyc_status, reason)
                       VALUES (%s, %s, 'submitted', 'approved', 'Not allowed')""",
                    (partner.user_id, reviewer.user_id),
                )

    review = partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")

    with pytest.raises(psycopg2.errors.RaiseException, match="append-only"):
        with _savepoint(test_db_connection, "sp_review_update"):
            with test_db_connection.cursor() as cursor:
                cursor.execute("UPDATE partner_approval_reviews SET reason = 'tampered' WHERE id = %s", (review["id"],))
    with pytest.raises(psycopg2.errors.RaiseException, match="append-only"):
        with _savepoint(test_db_connection, "sp_review_delete"):
            with test_db_connection.cursor() as cursor:
                cursor.execute("DELETE FROM partner_approval_reviews WHERE id = %s", (review["id"],))

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "SELECT from_kyc_status, to_kyc_status, reason FROM partner_approval_reviews WHERE id = %s",
            (review["id"],),
        )
        assert cursor.fetchone() == ("submitted", "under_review", None)


def test_current_document_uniqueness_and_type_number_constraints(test_db_connection):
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT version FROM schema_migrations ORDER BY version")
        assert [row[0] for row in cursor.fetchall()] == [
            "001_account_active_role",
            "002_partner_profile_kyc",
            "003_admin_access",
            "004_partner_availability",
            "005_delivery_requests",
            "006_login_attempts",
            "007_passwordless_auth",
            "008_delivery_match_radius",
            "009_multi_service_connection",
            "010_partner_created_services",
            "011_service_search_auto_send",
            "012_partner_working_schedule",
            "013_partner_work_schedules",
            "014_request_attachments",
            "015_partner_work_status",
        ]
    first = create_account(test_db_connection, "constraints-doc-a")
    second = create_account(test_db_connection, "constraints-doc-b")
    _insert_profile(test_db_connection, first.user_id, kyc_status="draft")
    _insert_profile(test_db_connection, second.user_id, kyc_status="draft")
    number_hash = "a" * 64

    def _insert_document(profile_id, document_type, document_number_hash, storage_key, version=1):
        with test_db_connection.cursor() as cursor:
            cursor.execute(
                """INSERT INTO partner_kyc_documents
                       (partner_profile_id, document_type, document_number_hash, file_storage_key,
                        file_sha256, mime_type, file_size_bytes, version)
                   VALUES (%s, %s, %s, %s, %s, 'application/pdf', 10, %s)""",
                (profile_id, document_type, document_number_hash, storage_key, "b" * 64, version),
            )

    _insert_document(first.user_id, "pan", number_hash, "kyc/first.pdf")

    with pytest.raises(psycopg2.errors.UniqueViolation) as exc:
        with _savepoint(test_db_connection, "sp_dup_number"):
            _insert_document(second.user_id, "pan", number_hash, "kyc/second.pdf")
    assert exc.value.diag.constraint_name == "partner_kyc_documents_current_number_unique_idx"

    with pytest.raises(psycopg2.errors.UniqueViolation) as exc:
        with _savepoint(test_db_connection, "sp_dup_type"):
            _insert_document(first.user_id, "pan", "c" * 64, "kyc/third.pdf", version=2)
    assert exc.value.diag.constraint_name == "partner_kyc_documents_current_type_unique_idx"

    with pytest.raises(psycopg2.errors.CheckViolation):
        with _savepoint(test_db_connection, "sp_bad_doc_number"):
            _insert_document(first.user_id, "address_proof", number_hash, "kyc/address.pdf")

    with pytest.raises(psycopg2.errors.CheckViolation):
        with _savepoint(test_db_connection, "sp_bad_doc_mime"):
            with test_db_connection.cursor() as cursor:
                cursor.execute(
                    """INSERT INTO partner_kyc_documents
                           (partner_profile_id, document_type, document_number_hash, file_storage_key,
                            file_sha256, mime_type, file_size_bytes, version)
                       VALUES (%s, 'pan', %s, 'kyc/svg.pdf', %s, 'image/svg+xml', 10, 5)""",
                    (first.user_id, "d" * 64, "e" * 64),
                )

    # A replacement supersedes the old current row and may reuse its number hash.
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """UPDATE partner_kyc_documents
               SET is_current = FALSE, superseded_at = clock_timestamp()
               WHERE partner_profile_id = %s AND document_type = 'pan' AND is_current""",
            (first.user_id,),
        )
    _insert_document(first.user_id, "pan", number_hash, "kyc/fourth.pdf", version=2)


def test_kyc_routes_reject_non_partner_accounts(partner_env, test_db_connection):
    anonymous = partner_env.test_client()
    assert anonymous.get("/api/partner/kyc").status_code == 401
    assert anonymous.post("/api/partner/kyc/submit").status_code == 401

    customer = create_account(test_db_connection, "kyc-customer", roles=("customer",), active_role="customer")
    assert with_session(partner_env, customer.token).get("/api/partner/kyc").get_json() == {"error": "role_not_assigned"}

    suspended = create_account(
        test_db_connection, "kyc-suspended", roles=("partner",), active_role=None, account_status="suspended"
    )
    assert with_session(partner_env, suspended.token).get("/api/partner/kyc").status_code == 403


def test_resubmission_reason_is_trimmed_and_kept_in_review_history(partner_env, test_db_connection):
    partner = create_account(test_db_connection, "transition-trim-partner")
    reviewer = create_admin_account(test_db_connection, "transition-trim-reviewer")
    client = with_session(partner_env, partner.token)
    create_ready_draft(client)
    assert client.post("/api/partner/kyc/submit").status_code == 200
    partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "under_review")

    review = partner_kyc_service.review_transition(
        reviewer.user_id,
        partner.user_id,
        "resubmission_required",
        reason="  Re-upload the PAN card clearly  ",
        required_document_types=["pan", "address_proof"],
    )
    assert review["reason"] == "Re-upload the PAN card clearly"
    assert review["required_document_types"] == ["pan", "address_proof"]

    state = client.get("/api/partner/kyc").get_json()
    assert state["latest_review"]["required_document_types"] == ["pan", "address_proof"]
    assert state["replacement_required_document_types"] == ["pan", "address_proof"]

    # Approval must not be reachable from resubmission_required.
    with pytest.raises(PartnerKycError) as exc:
        partner_kyc_service.review_transition(reviewer.user_id, partner.user_id, "approved")
    assert (exc.value.code, exc.value.status) == ("invalid_kyc_transition", 409)
