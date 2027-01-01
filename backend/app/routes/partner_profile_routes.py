"""Partner profile HTTP routes."""

from io import BytesIO

from flask import Blueprint, g, jsonify, request, send_file

from app.services import partner_profile_service
from app.services.partner_profile_service import PartnerProfileError
from app.utils.route_guards import require_authenticated, require_partner_onboarding
from app.utils.upload_validation import (
    MAX_PROFILE_PHOTO_BYTES,
    UploadValidationError,
    read_bounded_stream,
)

partner_profile_bp = Blueprint("partner_profile", __name__, url_prefix="/api/partner/profile")
partner_public_bp = Blueprint("partner_public", __name__, url_prefix="/api/partners")


def _error(code: str, status: int):
    return jsonify({"error": code}), status


def _json_object():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise PartnerProfileError("invalid_profile_data", 400)
    return payload


@partner_profile_bp.get("")
@require_partner_onboarding
def get_profile():
    return jsonify(partner_profile_service.get_my_profile(g.account))


@partner_profile_bp.put("")
@require_partner_onboarding
def update_profile():
    try:
        return jsonify(partner_profile_service.update_profile(g.account, _json_object()))
    except PartnerProfileError as exc:
        return _error(exc.code, exc.status)


@partner_profile_bp.post("/photo")
@require_partner_onboarding
def upload_photo():
    upload = request.files.get("photo")
    if upload is None or not upload.filename:
        return _error("file_required", 400)
    try:
        data = read_bounded_stream(upload.stream, MAX_PROFILE_PHOTO_BYTES)
        payload = partner_profile_service.upload_profile_photo(
            g.account, data, upload.filename, upload.mimetype
        )
    except (PartnerProfileError, UploadValidationError) as exc:
        return _error(exc.code, exc.status)
    return jsonify(payload)


@partner_profile_bp.get("/photo")
@require_partner_onboarding
def get_photo():
    try:
        data, mime_type = partner_profile_service.get_profile_photo(g.account)
    except PartnerProfileError as exc:
        return _error(exc.code, exc.status)
    response = send_file(
        BytesIO(data),
        mimetype=mime_type,
        as_attachment=False,
        download_name="profile-photo",
        max_age=0,
    )
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@partner_public_bp.get("/<int:partner_id>/photo")
@require_authenticated
def get_public_photo(partner_id: int):
    try:
        data, mime_type = partner_profile_service.get_public_profile_photo(partner_id)
    except PartnerProfileError as exc:
        return _error(exc.code, exc.status)
    response = send_file(
        BytesIO(data),
        mimetype=mime_type,
        as_attachment=False,
        download_name="profile-photo",
        max_age=0,
    )
    response.headers["Cache-Control"] = "private, max-age=300"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response
