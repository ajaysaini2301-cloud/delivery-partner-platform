"""Partner KYC status, document metadata and review transition rules."""

from __future__ import annotations

import hashlib
import hmac
import os
import re

from psycopg2.errors import UniqueViolation

from app.services.authorization import AccountContext
from app.services.partner_profile_service import (
    EDITABLE_KYC_STATUSES,
    compute_profile_completion,
)
from app.utils.db_connection import get_db_connection
from app.utils.upload_storage import (
    PrivateStorageError,
    delete_private_file,
    read_private_file,
    save_private_file,
)
from app.utils.upload_validation import validate_kyc_document

SUPPORTED_DOCUMENT_TYPES = ("aadhaar", "pan", "address_proof")
ALL_KYC_STATUSES = (
    "not_submitted",
    "draft",
    "submitted",
    "under_review",
    "approved",
    "rejected",
    "resubmission_required",
)
_REVIEW_TARGETS = ("under_review", "approved", "rejected", "resubmission_required")
_REASON_REQUIRED_TARGETS = ("rejected", "resubmission_required")
_PAN_PATTERN = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
_AADHAAR_PATTERN = re.compile(r"^[2-9][0-9]{11}$")
_DOCUMENT_EXTENSIONS = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
}


class PartnerKycError(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code = code
        self.status = status
        super().__init__(code)


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def required_document_types() -> list[str]:
    raw = os.getenv("KYC_REQUIRED_DOCUMENT_TYPES", ",".join(SUPPORTED_DOCUMENT_TYPES))
    requested = {part.strip().lower() for part in raw.split(",") if part.strip()}
    if not requested or not requested.issubset(SUPPORTED_DOCUMENT_TYPES):
        raise RuntimeError("KYC_REQUIRED_DOCUMENT_TYPES configuration is invalid")
    return [document_type for document_type in SUPPORTED_DOCUMENT_TYPES if document_type in requested]


def _validate_document_type(document_type: object) -> str:
    if not isinstance(document_type, str):
        raise PartnerKycError("invalid_document_type", 400)
    normalized = document_type.strip().lower()
    if normalized not in SUPPORTED_DOCUMENT_TYPES:
        raise PartnerKycError("invalid_document_type", 400)
    return normalized


def _document_number_digest(document_type: str, normalized_number: str) -> str:
    secret = os.getenv("SECRET_KEY", "")
    if len(secret) < 32:
        raise PartnerKycError("server_configuration_error", 500)
    payload = f"kyc-document-number:{document_type}:{normalized_number}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def _validated_number_hash(document_type: str, raw_number: object) -> str | None:
    if document_type == "address_proof":
        if raw_number is not None and not isinstance(raw_number, str):
            raise PartnerKycError("document_number_not_supported", 400)
        if isinstance(raw_number, str) and raw_number.strip():
            raise PartnerKycError("document_number_not_supported", 400)
        return None

    if not isinstance(raw_number, str) or not raw_number.strip():
        raise PartnerKycError("invalid_document_number", 400)
    if document_type == "pan":
        normalized = raw_number.strip().upper()
        if not _PAN_PATTERN.fullmatch(normalized):
            raise PartnerKycError("invalid_document_number", 400)
    else:
        normalized = re.sub(r"[\s-]", "", raw_number.strip())
        if not _AADHAAR_PATTERN.fullmatch(normalized):
            raise PartnerKycError("invalid_document_number", 400)
    return _document_number_digest(document_type, normalized)


def _empty_kyc_payload(required: list[str]) -> dict:
    return {
        "status": "not_submitted",
        "approval_status": "pending",
        "required_document_types": required,
        "supported_document_types": list(SUPPORTED_DOCUMENT_TYPES),
        "documents": [],
        "outstanding_document_types": list(required),
        "replacement_required_document_types": [],
        "latest_review": None,
        "profile_required": True,
        "profile_complete": False,
        "profile_missing_fields": compute_profile_completion(None)["missing_fields"],
        "can_edit_profile": True,
        "can_upload": False,
        "can_submit": False,
        "submitted_at": None,
    }


def _build_kyc_payload(conn, account: AccountContext) -> dict:
    required = required_document_types()
    profile = conn.execute(
        """SELECT kyc_status, approval_status, submitted_at,
                  profile_photo_storage_key IS NOT NULL AS has_profile_photo
           FROM partner_profiles WHERE user_id = %s""",
        (account.user_id,),
    ).fetchone()
    if profile is None:
        return _empty_kyc_payload(required)

    kyc_status, approval_status, submitted_at, has_profile_photo = profile
    doc_rows = conn.execute(
        """SELECT id, document_type, version, mime_type, file_size_bytes,
                  document_number_hash IS NOT NULL AS has_document_number, uploaded_at
           FROM partner_kyc_documents
           WHERE partner_profile_id = %s AND is_current = TRUE
           ORDER BY CASE document_type
                        WHEN 'aadhaar' THEN 1
                        WHEN 'pan' THEN 2
                        ELSE 3
                    END""",
        (account.user_id,),
    ).fetchall()

    review_row = conn.execute(
        """SELECT from_kyc_status, to_kyc_status, reason, required_document_types, created_at
           FROM partner_approval_reviews
           WHERE partner_profile_id = %s
           ORDER BY created_at DESC, id DESC LIMIT 1""",
        (account.user_id,),
    ).fetchone()
    latest_review = None
    review_created_at = None
    if review_row is not None:
        latest_review = {
            "from_status": review_row[0],
            "to_status": review_row[1],
            "reason": review_row[2],
            "required_document_types": list(review_row[3] or []),
            "created_at": _iso(review_row[4]),
        }
        review_created_at = review_row[4]

    replacement_required: list[str] = []
    if (
        latest_review is not None
        and latest_review["to_status"] == "resubmission_required"
        and kyc_status == "resubmission_required"
    ):
        flagged = set(latest_review["required_document_types"])
        replacement_required = [doc_type for doc_type in SUPPORTED_DOCUMENT_TYPES if doc_type in flagged]

    required_set = set(required)
    documents = []
    current_by_type: dict[str, tuple[dict, bool]] = {}
    for doc_id, document_type, version, mime_type, file_size_bytes, has_document_number, uploaded_at in doc_rows:
        needs_replacement = document_type in replacement_required and (
            review_created_at is None or uploaded_at <= review_created_at
        )
        document = {
            "id": doc_id,
            "document_type": document_type,
            "version": version,
            "mime_type": mime_type,
            "file_size_bytes": file_size_bytes,
            "has_document_number": has_document_number,
            "is_required": document_type in required_set,
            "needs_replacement": needs_replacement,
            "uploaded_at": _iso(uploaded_at),
        }
        documents.append(document)
        current_by_type[document_type] = (document, uploaded_at)

    outstanding_set: set[str] = set()
    for document_type in required:
        current = current_by_type.get(document_type)
        if current is None or current[0]["needs_replacement"]:
            outstanding_set.add(document_type)
    for document_type in replacement_required:
        current = current_by_type.get(document_type)
        if current is None or current[0]["needs_replacement"]:
            outstanding_set.add(document_type)
    outstanding = [document_type for document_type in SUPPORTED_DOCUMENT_TYPES if document_type in outstanding_set]

    completion = compute_profile_completion(bool(has_profile_photo))
    profile_complete = completion["completed"]
    can_upload = kyc_status in EDITABLE_KYC_STATUSES
    can_submit = (
        kyc_status in ("draft", "resubmission_required")
        and profile_complete
        and not outstanding
    )
    return {
        "status": kyc_status,
        "approval_status": approval_status,
        "required_document_types": required,
        "supported_document_types": list(SUPPORTED_DOCUMENT_TYPES),
        "documents": documents,
        "outstanding_document_types": outstanding,
        "replacement_required_document_types": replacement_required,
        "latest_review": latest_review,
        "profile_required": False,
        "profile_complete": profile_complete,
        "profile_missing_fields": completion["missing_fields"],
        "can_edit_profile": kyc_status in EDITABLE_KYC_STATUSES,
        "can_upload": can_upload,
        "can_submit": can_submit,
        "submitted_at": _iso(submitted_at),
    }


def get_kyc(account: AccountContext) -> dict:
    with get_db_connection() as conn:
        return _build_kyc_payload(conn, account)


def upload_kyc_document(
    account: AccountContext,
    document_type: object,
    document_number: object,
    file_data: bytes,
    filename: str | None,
    declared_mime: str | None,
) -> dict:
    normalized_type = _validate_document_type(document_type)
    number_hash = _validated_number_hash(normalized_type, document_number)
    validated = validate_kyc_document(file_data, filename, declared_mime)
    data = bytes(file_data)
    file_sha256 = hashlib.sha256(data).hexdigest()

    # Fail before touching private storage when onboarding is unavailable. The
    # locked FOR UPDATE check inside the transaction remains authoritative.
    with get_db_connection() as conn:
        precheck = conn.execute(
            "SELECT kyc_status FROM partner_profiles WHERE user_id = %s",
            (account.user_id,),
        ).fetchone()
    if precheck is None:
        raise PartnerKycError("profile_required", 409)
    if precheck[0] not in EDITABLE_KYC_STATUSES:
        raise PartnerKycError("kyc_locked", 409)

    new_key = None
    try:
        new_key = save_private_file("kyc", data, validated.extension)
        with get_db_connection() as conn:
            with conn.transaction():
                conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (account.user_id,)).fetchone()
                profile = conn.execute(
                    "SELECT kyc_status FROM partner_profiles WHERE user_id = %s FOR UPDATE",
                    (account.user_id,),
                ).fetchone()
                if profile is None:
                    raise PartnerKycError("profile_required", 409)
                kyc_status = profile[0]
                if kyc_status not in EDITABLE_KYC_STATUSES:
                    raise PartnerKycError("kyc_locked", 409)

                version = conn.execute(
                    """SELECT COALESCE(MAX(version), 0) + 1
                       FROM partner_kyc_documents
                       WHERE partner_profile_id = %s AND document_type = %s""",
                    (account.user_id, normalized_type),
                ).fetchone()[0]
                conn.execute(
                    """UPDATE partner_kyc_documents
                       SET is_current = FALSE, superseded_at = NOW()
                       WHERE partner_profile_id = %s AND document_type = %s AND is_current""",
                    (account.user_id, normalized_type),
                )
                conn.execute(
                    """INSERT INTO partner_kyc_documents
                           (partner_profile_id, document_type, document_number_hash,
                            file_storage_key, file_sha256, mime_type, file_size_bytes, version)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                    (
                        account.user_id,
                        normalized_type,
                        number_hash,
                        new_key,
                        file_sha256,
                        validated.mime_type,
                        len(data),
                        version,
                    ),
                )
                if kyc_status == "not_submitted":
                    conn.execute(
                        """UPDATE partner_profiles
                           SET kyc_status = 'draft', updated_at = NOW()
                           WHERE user_id = %s""",
                        (account.user_id,),
                    )
                else:
                    conn.execute(
                        "UPDATE partner_profiles SET updated_at = NOW() WHERE user_id = %s",
                        (account.user_id,),
                    )
                return _build_kyc_payload(conn, account)
    except UniqueViolation as exc:
        if new_key:
            delete_private_file(new_key)
        if getattr(exc.diag, "constraint_name", None) == "partner_kyc_documents_current_number_unique_idx":
            raise PartnerKycError("duplicate_document_number", 409) from None
        raise
    except Exception:
        if new_key:
            delete_private_file(new_key)
        raise


def submit_kyc(account: AccountContext) -> dict:
    with get_db_connection() as conn:
        with conn.transaction():
            conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (account.user_id,)).fetchone()
            profile = conn.execute(
                "SELECT kyc_status FROM partner_profiles WHERE user_id = %s FOR UPDATE",
                (account.user_id,),
            ).fetchone()
            if profile is None:
                raise PartnerKycError("profile_required", 409)
            kyc_status = profile[0]
            if kyc_status in ("submitted", "under_review", "approved", "rejected"):
                raise PartnerKycError("kyc_locked", 409)

            payload = _build_kyc_payload(conn, account)
            if not payload["profile_complete"]:
                raise PartnerKycError("profile_incomplete", 409)
            if payload["outstanding_document_types"]:
                raise PartnerKycError("required_documents_missing", 409)
            if kyc_status not in ("draft", "resubmission_required"):
                raise PartnerKycError("kyc_locked", 409)

            conn.execute(
                """UPDATE partner_profiles
                   SET kyc_status = 'submitted', submitted_at = NOW(), updated_at = NOW()
                   WHERE user_id = %s""",
                (account.user_id,),
            )
            return _build_kyc_payload(conn, account)


def get_document_file(account: AccountContext, document_id: int) -> dict:
    if isinstance(document_id, bool) or not isinstance(document_id, int) or document_id < 1:
        raise PartnerKycError("document_not_found", 404)
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT d.document_type, d.version, d.mime_type, d.file_storage_key
               FROM partner_kyc_documents d
               JOIN partner_profiles p ON p.user_id = d.partner_profile_id
               WHERE d.id = %s AND p.user_id = %s""",
            (document_id, account.user_id),
        ).fetchone()
    if row is None:
        raise PartnerKycError("document_not_found", 404)
    try:
        data = read_private_file(row[3])
    except PrivateStorageError:
        raise PartnerKycError("document_file_unavailable", 404) from None
    extension = _DOCUMENT_EXTENSIONS.get(row[2], "")
    return {
        "data": data,
        "mime_type": row[2],
        "download_name": f"{row[0]}-{document_id}-v{row[1]}{extension}",
    }


def review_transition(
    reviewer_user_id: int,
    partner_profile_id: int,
    target_status: str,
    reason: str | None = None,
    required_document_types: list[str] | tuple[str, ...] | None = None,
) -> dict:
    """Internal Admin review transition; Admin routes pass an authenticated Admin id.

    This function still rejects invalid transitions, self-review and malformed
    review data, and requires the reviewer to be an active Admin account.
    """
    if (
        isinstance(reviewer_user_id, bool)
        or not isinstance(reviewer_user_id, int)
        or reviewer_user_id < 1
        or isinstance(partner_profile_id, bool)
        or not isinstance(partner_profile_id, int)
        or partner_profile_id < 1
    ):
        raise PartnerKycError("invalid_review_data", 400)
    if reviewer_user_id == partner_profile_id:
        raise PartnerKycError("self_review_forbidden", 403)
    if not isinstance(target_status, str) or target_status not in _REVIEW_TARGETS:
        raise PartnerKycError("invalid_review_data", 400)

    clean_reason = None
    if reason is not None:
        if not isinstance(reason, str):
            raise PartnerKycError("invalid_review_data", 400)
        clean_reason = reason.strip() or None
        if clean_reason is not None and len(clean_reason) > 1000:
            raise PartnerKycError("invalid_review_data", 400)
    if target_status in _REASON_REQUIRED_TARGETS and clean_reason is None:
        raise PartnerKycError("invalid_review_data", 400)

    requested_docs = required_document_types if required_document_types is not None else []
    if not isinstance(requested_docs, (list, tuple)):
        raise PartnerKycError("invalid_review_data", 400)
    if any(not isinstance(item, str) for item in requested_docs):
        raise PartnerKycError("invalid_review_data", 400)
    requested_set = {item.strip().lower() for item in requested_docs}
    if len(requested_set) != len(requested_docs) or not requested_set.issubset(SUPPORTED_DOCUMENT_TYPES):
        raise PartnerKycError("invalid_review_data", 400)
    if target_status == "resubmission_required":
        if not requested_set:
            raise PartnerKycError("invalid_review_data", 400)
    elif requested_set:
        raise PartnerKycError("invalid_review_data", 400)
    clean_required_docs = [item for item in SUPPORTED_DOCUMENT_TYPES if item in requested_set]

    with get_db_connection() as conn:
        with conn.transaction():
            reviewer = conn.execute(
                """SELECT u.account_status, COALESCE(a.is_active, FALSE)
                   FROM users u
                   LEFT JOIN admin_users a ON a.user_id = u.id
                   WHERE u.id = %s""",
                (reviewer_user_id,),
            ).fetchone()
            if reviewer is None:
                raise PartnerKycError("reviewer_not_found", 404)
            if reviewer[0] != "active" or not reviewer[1]:
                raise PartnerKycError("reviewer_not_authorized", 403)
            profile = conn.execute(
                "SELECT kyc_status FROM partner_profiles WHERE user_id = %s FOR UPDATE",
                (partner_profile_id,),
            ).fetchone()
            if profile is None:
                raise PartnerKycError("partner_profile_not_found", 404)
            current_status = profile[0]
            expected_status = "submitted" if target_status == "under_review" else "under_review"
            if current_status != expected_status:
                raise PartnerKycError("invalid_kyc_transition", 409)

            review = conn.execute(
                """INSERT INTO partner_approval_reviews
                       (partner_profile_id, reviewer_user_id, from_kyc_status,
                        to_kyc_status, reason, required_document_types)
                   VALUES (%s, %s, %s, %s, %s, %s)
                   RETURNING id, created_at""",
                (
                    partner_profile_id,
                    reviewer_user_id,
                    current_status,
                    target_status,
                    clean_reason,
                    clean_required_docs,
                ),
            ).fetchone()
            approval_status = {"approved": "approved", "rejected": "rejected"}.get(
                target_status, "pending"
            )
            conn.execute(
                """UPDATE partner_profiles
                   SET kyc_status = %s, approval_status = %s, updated_at = NOW()
                   WHERE user_id = %s""",
                (target_status, approval_status, partner_profile_id),
            )
            service_review = None
            if target_status == "approved":
                from app.services import catalog_service

                # Combined approval: KYC and the partner's pending service are approved together.
                service_review = catalog_service.approve_pending_service_in_tx(
                    conn,
                    reviewer_user_id,
                    partner_profile_id,
                    reason=clean_reason,
                )
            return {
                "id": review[0],
                "partner_profile_id": partner_profile_id,
                "reviewer_user_id": reviewer_user_id,
                "from_status": current_status,
                "to_status": target_status,
                "reason": clean_reason,
                "required_document_types": clean_required_docs,
                "created_at": _iso(review[1]),
                "service_review": service_review,
            }
