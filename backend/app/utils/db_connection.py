import os
from pathlib import Path
from threading import Lock

from dotenv import load_dotenv
from psycopg2.pool import ThreadedConnectionPool


_BACKEND_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(_BACKEND_ROOT / ".env")

_pool: ThreadedConnectionPool | None = None
_pool_lock = Lock()


def _required_setting(name: str) -> str:
    value = os.getenv(name)
    if value is None or not value.strip():
        raise ValueError(f"Missing required database configuration: {name}")
    return value.strip()


def _positive_int_setting(name: str, default: int) -> int:
    value = os.getenv(name, str(default))
    try:
        parsed = int(value)
    except ValueError as exc:
        raise ValueError(f"Invalid integer database configuration: {name}") from exc
    if parsed < 1:
        raise ValueError(f"Database configuration must be positive: {name}")
    return parsed


class _Transaction:
    def __init__(self, lease):
        self.lease = lease

    def __enter__(self):
        return self.lease

    def __exit__(self, exc_type, exc, traceback):
        if exc_type is None:
            self.lease._connection.commit()
        else:
            self.lease._connection.rollback()
        return False


class _PooledConnection:
    """Context-managed psycopg2 connection lease returned to the shared pool."""

    def __init__(self, pool: ThreadedConnectionPool):
        self._pool = pool
        self._connection = None

    def __enter__(self):
        self._connection = self._pool.getconn()
        if self._connection.closed:
            self._pool.putconn(self._connection, close=True)
            self._connection = self._pool.getconn()
        return self

    def execute(self, query, params=None):
        cursor = self._connection.cursor()
        cursor.execute(query, params)
        return cursor

    def transaction(self):
        return _Transaction(self)

    def __exit__(self, exc_type, exc, traceback):
        connection = self._connection
        self._connection = None
        if connection is not None:
            try:
                if exc_type is None:
                    connection.commit()
                else:
                    connection.rollback()
            finally:
                self._pool.putconn(connection, close=bool(connection.closed))
        return False


def init_db_pool() -> ThreadedConnectionPool:
    """Create the process-wide psycopg2 threaded pool once."""
    global _pool
    with _pool_lock:
        if _pool is not None:
            return _pool

        min_size = _positive_int_setting("DB_MIN_CONNECTIONS", 1)
        max_size = _positive_int_setting("DB_MAX_CONNECTIONS", 10)
        if min_size > max_size:
            raise ValueError("DB_MIN_CONNECTIONS cannot exceed DB_MAX_CONNECTIONS")

        settings = {
            "host": _required_setting("DB_HOST"),
            "port": _positive_int_setting("DB_PORT", 5432),
            "dbname": _required_setting("DB_NAME"),
            "user": _required_setting("DB_USER"),
            "password": _required_setting("DB_PASSWORD"),
        }
        try:
            _pool = ThreadedConnectionPool(min_size, max_size, **settings)
        except Exception as exc:
            # Preserve psycopg2's useful diagnostic (for example authentication
            # failure or missing database) without logging connection settings.
            raise RuntimeError("Unable to initialize PostgreSQL connection pool") from exc
        return _pool


def get_db_connection() -> _PooledConnection:
    """Borrow a connection; the context manager commits/rolls back and returns it."""
    pool = _pool
    if pool is None:
        raise RuntimeError("Database connection pool has not been initialized")
    return _PooledConnection(pool)


def close_db_pool() -> None:
    """Close all pooled connections safely; repeated calls are harmless."""
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.closeall()
            _pool = None
