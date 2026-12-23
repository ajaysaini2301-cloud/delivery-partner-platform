"""Health probes and baseline security headers (no database required)."""

import app as app_factory
from app.routes import health_routes


def make_app(monkeypatch):
    monkeypatch.setattr(app_factory, "init_db_pool", lambda: None)
    app = app_factory.create_app()
    app.config.update(TESTING=True)
    return app


def test_liveness_and_security_headers(monkeypatch):
    response = make_app(monkeypatch).test_client().get("/api/health")
    assert response.status_code == 200 and response.get_json() == {"status": "ok"}
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert len(response.headers["X-Request-ID"]) == 12


def test_readiness_reports_unavailable_without_leaking_details(monkeypatch):
    def broken():
        raise RuntimeError("password=secret host=db")

    monkeypatch.setattr(health_routes, "get_db_connection", broken)
    response = make_app(monkeypatch).test_client().get("/api/health/ready")
    assert response.status_code == 503
    assert response.get_json() == {"status": "unavailable"}
    assert "secret" not in response.get_data(as_text=True)
