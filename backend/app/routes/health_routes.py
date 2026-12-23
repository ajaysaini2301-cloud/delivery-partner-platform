"""Liveness and readiness probes for orchestrators and load balancers."""

from flask import Blueprint, jsonify

from app.utils.db_connection import get_db_connection

health_bp = Blueprint("health", __name__, url_prefix="/api/health")


@health_bp.get("")
def liveness():
    return jsonify({"status": "ok"})


@health_bp.get("/ready")
def readiness():
    try:
        with get_db_connection() as conn:
            conn.execute("SELECT 1").fetchone()
    except Exception:
        # Never leak connection details; the probe only needs pass/fail.
        return jsonify({"status": "unavailable"}), 503
    return jsonify({"status": "ready"})
