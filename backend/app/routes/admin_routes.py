"""Protected Admin authentication and Partner application review HTTP routes."""

from io import BytesIO

from flask import Blueprint, current_app, g, jsonify, request, send_file

from app.services import admin_service, catalog_service, review_service
from app.services.admin_service import AdminError
from app.services.authorization import ADMIN_SESSION_COOKIE, AuthError
from app.services.delivery_common import DeliveryError
from app.services.partner_kyc_service import PartnerKycError
from app.utils.route_guards import require_admin

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@admin_bp.after_request
def _prevent_admin_response_caching(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _error(code: str, status: int):
    return jsonify({"error": code}), status


def _admin_cookie_options():
    return {
        "httponly": True,
        "secure": current_app.config.get("SESSION_COOKIE_SECURE", True),
        "samesite": "Lax",
        "path": "/api/admin",
        "max_age": admin_service.ADMIN_SESSION_TTL_HOURS * 60 * 60,
    }


def _admin_session_token():
    return request.cookies.get(ADMIN_SESSION_COOKIE)


@admin_bp.post("/auth/login")
def admin_login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _error("invalid_request", 400)
    identifier = payload.get("email_or_mobile", payload.get("identifier"))
    password = payload.get("password")
    try:
        token, admin = admin_service.login_admin(identifier, password)
    except AdminError as exc:
        return _error(exc.code, exc.status)
    except AuthError as exc:
        return _error(exc.code, exc.status)
    response = jsonify({"admin": admin.as_admin()})
    response.set_cookie(ADMIN_SESSION_COOKIE, token, **_admin_cookie_options())
    return response


@admin_bp.post("/auth/logout")
def admin_logout():
    token = _admin_session_token()
    if token:
        try:
            admin_service.logout_admin(token)
        except AuthError:
            pass
    response = jsonify({"logged_out": True})
    response.delete_cookie(
        ADMIN_SESSION_COOKIE,
        path="/api/admin",
        httponly=True,
        secure=current_app.config.get("SESSION_COOKIE_SECURE", True),
        samesite="Lax",
    )
    return response


@admin_bp.get("/auth/me")
@require_admin
def admin_me():
    return jsonify({"admin": g.admin.as_admin()})


@admin_bp.get("/dashboard")
@require_admin
def get_dashboard():
    try:
        payload = admin_service.get_dashboard_stats()
    except AdminError as exc:
        return _error(exc.code, exc.status)
    return jsonify(payload)


@admin_bp.get("/partner-applications")
@require_admin
def list_partner_applications():
    try:
        payload = admin_service.list_partner_applications(
            status=request.args.get("status"),
            search=request.args.get("search"),
            limit=request.args.get("limit"),
            offset=request.args.get("offset"),
        )
    except AdminError as exc:
        return _error(exc.code, exc.status)
    return jsonify(payload)


@admin_bp.get("/partner-applications/summary")
@require_admin
def get_partner_application_summary():
    try:
        payload = admin_service.get_partner_application_summary(
            search=request.args.get("search"),
        )
    except AdminError as exc:
        return _error(exc.code, exc.status)
    return jsonify(payload)


@admin_bp.get("/partner-applications/<int:user_id>")
@require_admin
def get_partner_application(user_id: int):
    try:
        application = admin_service.get_partner_application_detail(user_id)
    except AdminError as exc:
        return _error(exc.code, exc.status)
    return jsonify({"application": application})


@admin_bp.get("/partner-applications/<int:user_id>/photo")
@require_admin
def get_partner_photo(user_id: int):
    try:
        photo = admin_service.get_partner_photo_file(user_id)
    except AdminError as exc:
        return _error(exc.code, exc.status)
    response = send_file(
        BytesIO(photo["data"]),
        mimetype=photo["mime_type"],
        as_attachment=False,
        download_name=photo["download_name"],
        max_age=0,
    )
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@admin_bp.get("/partner-applications/<int:user_id>/documents/<int:document_id>/file")
@require_admin
def get_partner_document(user_id: int, document_id: int):
    try:
        document = admin_service.get_partner_document_file(user_id, document_id)
    except AdminError as exc:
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


@admin_bp.post("/partner-applications/<int:user_id>/review")
@require_admin
def review_partner_application(user_id: int):
    try:
        result = admin_service.review_partner_application(
            g.admin.admin_user_id,
            user_id,
            request.get_json(silent=True),
        )
    except (AdminError, PartnerKycError) as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)


@admin_bp.get("/reports")
@require_admin
def list_problem_reports():
    try:
        result = review_service.list_reports(
            request.args.get("status"), request.args.get("limit"), request.args.get("offset")
        )
    except DeliveryError as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)


@admin_bp.post("/reports/<int:report_id>/review")
@require_admin
def review_problem_report(report_id: int):
    try:
        result = review_service.review_report(g.admin.admin_user_id, report_id, request.get_json(silent=True))
    except DeliveryError as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)


# ---- Partner-created services: Admin approval
@admin_bp.get("/services")
@require_admin
def list_partner_services():
    try:
        result = catalog_service.admin_list_services(
            request.args.get("status"), request.args.get("q"), request.args.get("limit"), request.args.get("offset")
        )
    except DeliveryError as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)


@admin_bp.get("/services/<int:service_id>")
@require_admin
def get_partner_service(service_id: int):
    try:
        result = catalog_service.admin_get_service(service_id)
    except DeliveryError as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)


@admin_bp.post("/services/<int:service_id>/review")
@require_admin
def review_partner_service(service_id: int):
    try:
        result = catalog_service.admin_review_service(g.admin.admin_user_id, service_id, request.get_json(silent=True))
    except DeliveryError as exc:
        return _error(exc.code, exc.status)
    return jsonify(result)
