import app as app_factory


def _test_app(monkeypatch):
    monkeypatch.setattr(app_factory, "init_db_pool", lambda: None)
    app = app_factory.create_app()

    @app.get("/api/test/unexpected-error")
    def unexpected_error():
        raise RuntimeError("sensitive database detail")

    return app


def test_http_errors_use_json_error_contract(monkeypatch):
    response = _test_app(monkeypatch).test_client().get("/api/test/missing")

    assert response.status_code == 404
    assert response.is_json
    assert response.get_json() == {"error": "not_found"}


def test_unexpected_errors_return_generic_json_without_internal_details(monkeypatch):
    response = _test_app(monkeypatch).test_client().get("/api/test/unexpected-error")

    assert response.status_code == 500
    assert response.is_json
    assert response.get_json() == {"error": "internal_server_error"}
    assert "sensitive database detail" not in response.get_data(as_text=True)
