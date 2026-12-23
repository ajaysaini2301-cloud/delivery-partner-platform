"""Safety helpers for database integration tests."""

import os
from pathlib import Path

import psycopg2
import pytest
from dotenv import load_dotenv
from psycopg2.extensions import parse_dsn

# Let TEST_DATABASE_URL live in the private backend/.env; process env still wins.
load_dotenv(Path(__file__).resolve().parents[1] / ".env")


def _validated_test_dsn(dsn: str, configured_database: str | None) -> str:
    try:
        database = parse_dsn(dsn).get("dbname", "")
    except Exception as exc:
        raise ValueError("TEST_DATABASE_URL is not a valid PostgreSQL DSN") from exc
    if not database or not database.lower().endswith("_test"):
        raise ValueError("TEST_DATABASE_URL must target a database ending in _test")
    if configured_database and database.casefold() == configured_database.casefold():
        raise ValueError("TEST_DATABASE_URL must differ from DB_NAME")
    return dsn


@pytest.fixture
def test_db_connection():
    """Open a rollback-only connection to an explicitly named test database."""
    dsn = os.getenv("TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set TEST_DATABASE_URL to run database integration tests")
    dsn = _validated_test_dsn(dsn, os.getenv("DB_NAME"))
    connection = psycopg2.connect(dsn)
    try:
        yield connection
    finally:
        connection.rollback()
        connection.close()
