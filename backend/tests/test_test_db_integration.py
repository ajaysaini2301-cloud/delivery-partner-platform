"""Integration checks against the isolated TEST_DATABASE_URL database."""

EXPECTED_TABLES = {"users", "user_roles", "user_sessions", "otp_verifications"}


def test_test_db_connection_targets_isolated_database_with_baseline_schema(test_db_connection):
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT current_database()")
        database = cursor.fetchone()[0]
        assert database.lower().endswith("_test")

        cursor.execute(
            """SELECT tablename FROM pg_tables
               WHERE schemaname = 'public' AND tablename = ANY(%s)""",
            (list(EXPECTED_TABLES),),
        )
        tables = {row[0] for row in cursor.fetchall()}

    assert tables == EXPECTED_TABLES
