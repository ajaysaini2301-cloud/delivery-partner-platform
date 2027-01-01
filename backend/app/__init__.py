import logging
import os
import time
import uuid

from flask import Flask, g, jsonify, request
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

from app.utils.db_connection import init_db_pool
from app.routes.admin_routes import admin_bp
from app.routes.auth_routes import auth_bp
from app.routes.delivery_routes import (
    availability_bp,
    customer_bp,
    deliveries_bp,
    notifications_bp,
    partner_jobs_bp,
)
from app.routes.health_routes import health_bp
from app.routes.partner_kyc_routes import partner_kyc_bp
from app.routes.partner_profile_routes import partner_profile_bp, partner_public_bp
from app.routes.service_routes import SERVICE_BLUEPRINTS


def _configure_logging(app: Flask) -> None:
    level = os.getenv("LOG_LEVEL", "INFO").upper()
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(
            level=level if level in logging._nameToLevel else "INFO",
            format="%(asctime)s %(levelname)s %(name)s %(message)s",
        )
    app.logger.setLevel(level if level in logging._nameToLevel else "INFO")


def create_app() -> Flask:
    app = Flask(__name__)
    _configure_logging(app)
    app.config["SECRET_KEY"] = os.getenv("SECRET_KEY")
    app.config["SESSION_COOKIE_SECURE"] = os.getenv("APP_ENV", "development").lower() != "development"
    # Global ceiling for multipart upload requests; route validation applies the
    # tighter per-file limits (10 MB request attachment, 5 MB KYC document,
    # 2 MB profile photo).
    app.config["MAX_CONTENT_LENGTH"] = 11 * 1024 * 1024
    origins = [
        origin.strip()
        for origin in os.getenv(
            "FRONTEND_ORIGINS",
            "http://127.0.0.1:5173,http://localhost:5173",
        ).split(",")
        if origin.strip()
    ]
    CORS(
        app,
        resources={r"/api/*": {"origins": origins}},
        supports_credentials=True,
        allow_headers=["Content-Type"],
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    )
    app.register_blueprint(health_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(partner_profile_bp)
    app.register_blueprint(partner_public_bp)
    app.register_blueprint(partner_kyc_bp)
    for blueprint in (availability_bp, customer_bp, partner_jobs_bp, deliveries_bp, notifications_bp,
                      *SERVICE_BLUEPRINTS):
        app.register_blueprint(blueprint)

    @app.before_request
    def start_request():
        g.request_id = uuid.uuid4().hex[:12]
        g.started_at = time.perf_counter()

    @app.after_request
    def finish_request(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["X-Request-ID"] = getattr(g, "request_id", "-")
        if request.path.startswith("/api/") and not request.path.startswith("/api/health"):
            elapsed_ms = (time.perf_counter() - getattr(g, "started_at", time.perf_counter())) * 1000
            # Method, path and status only: never query strings, bodies or cookies.
            app.logger.info(
                "request id=%s %s %s -> %s %.0fms",
                getattr(g, "request_id", "-"), request.method, request.path, response.status_code, elapsed_ms,
            )
        return response

    @app.errorhandler(HTTPException)
    def handle_http_error(exc: HTTPException):
        code = (exc.name or "http_error").lower().replace(" ", "_")
        return jsonify({"error": code}), exc.code or 500

    @app.errorhandler(Exception)
    def handle_unexpected_error(_exc: Exception):
        # Keep database, provider, and request details out of client responses.
        app.logger.exception("Unhandled application error request_id=%s", getattr(g, "request_id", "-"))
        return jsonify({"error": "internal_server_error"}), 500

    init_db_pool()
    return app
