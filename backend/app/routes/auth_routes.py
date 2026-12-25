from flask import Blueprint, current_app, g, jsonify, request

from app.services import auth_service, otp_service
from app.services.authorization import AuthError, SESSION_COOKIE
from app.services.otp_service import OtpServiceError, ProviderUnavailable
from app.utils.db_connection import get_db_connection
from app.utils.route_guards import require_authenticated

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _error(code: str, status: int):
    return jsonify({"error": code}), status


def _body():
    payload = request.get_json(silent=True)
    return payload if isinstance(payload, dict) else {}


def _session_token():
    return request.cookies.get(SESSION_COOKIE)


def _cookie_options():
    return {
        "httponly": True,
        "secure": current_app.config.get("SESSION_COOKIE_SECURE", True),
        "samesite": "Lax",
        "path": "/api",
        "max_age": auth_service.SESSION_TTL_DAYS * 24 * 60 * 60,
    }


def _lookup_user_id(channel: str, destination: str):
    normalized = auth_service.normalize_email(destination) if channel == "email" else auth_service.normalize_mobile(destination)
    predicate = "LOWER(email) = %s" if channel == "email" else "mobile = %s"
    with get_db_connection() as conn:
        row = conn.execute(f"SELECT id FROM users WHERE {predicate}", (normalized,)).fetchone()
    return row[0] if row else None


@auth_bp.post("/register")
def register():
    try:
        return jsonify(auth_service.register_user(_body())), 201
    except AuthError as exc:
        return _error(exc.code, exc.status)
    except OtpServiceError as exc:
        return _error(exc.code, exc.status)


def _verify(channel: str):
    data = _body()
    destination_key = "email" if channel == "email" else "mobile"
    destination, otp = data.get(destination_key), data.get("otp")
    if not isinstance(destination, str) or not isinstance(otp, str) or not otp.isdigit() or len(otp) != 6:
        return _error("invalid_verification_data", 400)
    user_id = _lookup_user_id(channel, destination)
    if user_id is None:
        return _error("otp_invalid", 400)
    verified, result = otp_service.verify_otp_for_user(user_id, channel, otp)
    if not verified:
        status = 500 if result == "server_configuration_error" else 400
        return _error(result or "otp_invalid", status)
    return jsonify({"verified": True, "account_status": result or "pending_verification"}), 200


@auth_bp.post("/verify-email")
def verify_email():
    return _verify("email")


@auth_bp.post("/verify-mobile")
def verify_mobile():
    return _verify("mobile")


@auth_bp.post("/resend-otp")
def resend_otp():
    data = _body()
    channel = data.get("channel")
    destination = data.get("email" if channel == "email" else "mobile")
    if channel not in ("email", "mobile") or not isinstance(destination, str):
        return _error("invalid_request", 400)
    try:
        destination = (
            auth_service.normalize_email(destination)
            if channel == "email"
            else auth_service.normalize_mobile(destination)
        )
        otp_service.request_registration_otp_resend(channel, destination)
    except ProviderUnavailable:
        return _error("otp_delivery_unavailable", 503)
    except OtpServiceError as exc:
        return _error(exc.code, exc.status)
    message = (
        "Development verification code printed in the backend terminal."
        if otp_service.dev_otp_mode_enabled()
        else "Verification code requested."
    )
    return jsonify({"message": message}), 200


@auth_bp.post("/login")
def login():
    data = _body()
    identifier = data.get("email_or_mobile", data.get("identifier"))
    try:
        return jsonify(auth_service.request_login_otp(identifier)), 200
    except AuthError as exc:
        return _error(exc.code, exc.status)


def _set_session_response(token: str, user: dict):
    response = jsonify({"user": user})
    response.set_cookie(SESSION_COOKIE, token, **_cookie_options())
    response.delete_cookie(
        SESSION_COOKIE,
        path="/api/auth",
        httponly=True,
        secure=current_app.config.get("SESSION_COOKIE_SECURE", True),
        samesite="Lax",
    )
    return response


@auth_bp.post("/login/verify-otp")
def verify_login_otp():
    data = _body()
    identifier = data.get("email_or_mobile", data.get("identifier"))
    try:
        token, user = auth_service.verify_login_otp(identifier, data.get("otp"))
    except AuthError as exc:
        return _error(exc.code, exc.status)
    return _set_session_response(token, user)


@auth_bp.post("/logout")
def logout():
    token = _session_token()
    if token:
        try:
            auth_service.logout_user(token)
        except AuthError:
            pass
    response = jsonify({"logged_out": True})
    for path in ("/api", "/api/auth"):
        response.delete_cookie(
            SESSION_COOKIE,
            path=path,
            httponly=True,
            secure=current_app.config.get("SESSION_COOKIE_SECURE", True),
            samesite="Lax",
        )
    return response


@auth_bp.get("/me")
@require_authenticated
def me():
    return jsonify({"user": g.account.as_user()})


@auth_bp.post("/switch-role")
def switch_role():
    token = _session_token()
    if not token:
        return _error("unauthenticated", 401)
    try:
        return jsonify(auth_service.switch_role(token, _body().get("role")))
    except AuthError as exc:
        return _error(exc.code, exc.status)


@auth_bp.post("/add-partner-role")
def add_partner_role():
    token = _session_token()
    if not token:
        return _error("unauthenticated", 401)
    try:
        return jsonify({"user": auth_service.add_partner_role(token)})
    except AuthError as exc:
        return _error(exc.code, exc.status)
