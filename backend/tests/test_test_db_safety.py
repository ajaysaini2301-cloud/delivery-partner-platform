import pytest

from conftest import _validated_test_dsn


def test_test_database_url_must_use_test_database_name():
    with pytest.raises(ValueError, match="ending in _test"):
        _validated_test_dsn("dbname=delivery_partner_db", "delivery_partner_db")


def test_test_database_url_cannot_match_configured_database():
    with pytest.raises(ValueError, match="differ from DB_NAME"):
        _validated_test_dsn("dbname=delivery_partner_test", "delivery_partner_test")


def test_test_database_url_accepts_distinct_test_database():
    assert _validated_test_dsn(
        "dbname=delivery_partner_test", "delivery_partner_db"
    ) == "dbname=delivery_partner_test"
