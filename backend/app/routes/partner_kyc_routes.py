"""Partner KYC HTTP routes. Review transitions are intentionally not exposed here."""

from io import BytesIO

from flask import Blueprint, g, jsonify, request, send_file

from app.services import partner_kyc_service
from app.services.partner_kyc_service import PartnerKycError
from app.utils.route_guards import require_partner_onboarding
from app.utils.upload_validation import (
    MAX_KYC_DOCUMENT_BYTES,
    UploadValidationError,
    read_bounded_stream,
)

partner_kyc_bp = Blueprint("partner_kyc", __name__, url_prefix="/api/partner/kyc")


def _error(code: str, status: int):
    return jsonify({"error": code}), status


@partner_kyc_bp.get("")
@require_partner_onboarding
def get_kyc():
    return jsonify(partner_kyc_service.get_kyc(g.account))


@partner_kyc_bp.post("/documents")
@require_partner_onboarding
def upload_document():
    upload = request.files.get("document")
    if upload is None or not upload.filename:
        return _error("document_required", 400)
    try:
        data = read_bounded_stream(upload.stream, MAX_KYC_DOCUMENT_BYTES)
        payload = partner_kyc_service.upload_kyc_document(
            g.account,
            request.form.get("document_type"),
            request.form.get("document_number"),
            data,
            upload.filename,
            upload.mimetype,
        )
    except (PartnerKycError, UploadValidationError) as exc:
        return _error(exc.code, exc.status)
    return jsonify(payload), 201


@partner_kyc_bp.get("/documents/<int:document_id>/file")
@require_partner_onboarding
def get_document_file(document_id: int):
    try:
        document = partner_kyc_service.get_document_file(g.account, document_id)
    except PartnerKycError as exc:
        return _error(exc.code, exc.status)
    response = send_file(
        BytesIO(document["data"]),
        mimetype=document["mime_type"],
        as_attachment=True,
        download_name=document["download_name"],
        max_age=0,
    )
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@partner_kyc_bp.post("/submit")
@require_partner_onboarding
def submit_kyc():
    try:
        return jsonify(partner_kyc_service.submit_kyc(g.account))
    except PartnerKycError as exc:
        return _error(exc.code, exc.status)
