-- 001_account_active_role.sql
-- Finalizes the T02.1 account/role model:
--   * creates the manual-migration ledger and records this version;
--   * moves the single active role from per-session storage to account level;
--   * backfills each account from its most recent assigned session active role,
--     defaults customer-role accounts to 'customer', and leaves partner-only
--     accounts without an active role until the partner approval flow exists;
--   * enforces that a non-null users.active_role is an assigned user_roles row.
-- Prerequisites: database verified against the pre-T02.1 schema.sql baseline.
-- Recovery: forward-only. A compensating migration can re-add
-- user_sessions.active_role and rebuild it from users.active_role, but dropped
-- per-session history cannot be recovered from this migration; take a backup
-- before applying where that history matters.

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS active_role VARCHAR(16)
    CHECK (active_role IN ('customer', 'partner'));

UPDATE users AS u
SET active_role = candidate.role
FROM (
    SELECT DISTINCT ON (s.user_id) s.user_id, s.active_role AS role
    FROM user_sessions AS s
    WHERE s.active_role IN ('customer', 'partner')
    ORDER BY s.user_id, s.created_at DESC, s.id DESC
) AS candidate
WHERE u.id = candidate.user_id
  AND u.active_role IS NULL
  AND EXISTS (
      SELECT 1 FROM user_roles AS r
      WHERE r.user_id = u.id AND r.role = candidate.role
  );

UPDATE users AS u
SET active_role = 'customer'
WHERE u.active_role IS NULL
  AND EXISTS (
      SELECT 1 FROM user_roles AS r
      WHERE r.user_id = u.id AND r.role = 'customer'
  );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_active_role_role_fk'
          AND conrelid = 'users'::regclass
    ) THEN
        ALTER TABLE users
            ADD CONSTRAINT users_active_role_role_fk
            FOREIGN KEY (id, active_role) REFERENCES user_roles (user_id, role);
    END IF;
END
$$;

ALTER TABLE user_sessions DROP COLUMN IF EXISTS active_role;

INSERT INTO schema_migrations (version) VALUES ('001_account_active_role')
ON CONFLICT (version) DO NOTHING;

COMMIT;
