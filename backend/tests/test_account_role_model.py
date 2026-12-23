"""Integration checks for the T02.1 account-level active-role model."""

import psycopg2
import pytest


def test_account_level_active_role_schema_and_migration_ledger(test_db_connection):
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT column_name FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'users'"""
        )
        user_columns = {row[0] for row in cursor.fetchall()}
        cursor.execute(
            """SELECT column_name FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'user_sessions'"""
        )
        session_columns = {row[0] for row in cursor.fetchall()}
        cursor.execute(
            """SELECT 1 FROM pg_constraint
               WHERE conname = 'users_active_role_role_fk'
                 AND conrelid = 'users'::regclass"""
        )
        has_fk = cursor.fetchone() is not None
        cursor.execute(
            "SELECT 1 FROM schema_migrations WHERE version = %s",
            ("001_account_active_role",),
        )
        ledger_recorded = cursor.fetchone() is not None

    assert "active_role" in user_columns
    assert "active_role" not in session_columns
    assert has_fk
    assert ledger_recorded


def _insert_user_with_role(cursor, role: str) -> int:
    cursor.execute(
        """INSERT INTO users (full_name, mobile, email, password_hash, account_status)
           VALUES ('Role Model Test', '+15550000101', 'role-model-101@example.test', 'hash', 'active')
           RETURNING id"""
    )
    user_id = cursor.fetchone()[0]
    cursor.execute(
        "INSERT INTO user_roles (user_id, role) VALUES (%s, %s)",
        (user_id, role),
    )
    return user_id


def test_active_role_must_be_an_assigned_role(test_db_connection):
    with test_db_connection.cursor() as cursor:
        user_id = _insert_user_with_role(cursor, "customer")
        with pytest.raises(psycopg2.errors.ForeignKeyViolation):
            cursor.execute(
                "UPDATE users SET active_role = 'partner' WHERE id = %s",
                (user_id,),
            )


def test_active_role_rejects_unknown_role_values(test_db_connection):
    with test_db_connection.cursor() as cursor:
        user_id = _insert_user_with_role(cursor, "customer")
        with pytest.raises(psycopg2.errors.CheckViolation):
            cursor.execute(
                "UPDATE users SET active_role = 'admin' WHERE id = %s",
                (user_id,),
            )
