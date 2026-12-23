-- 007_passwordless_auth
-- Passwordless Customer/Partner auth with a single contact channel:
--   * email or mobile may be absent, but at least one is required;
--   * password_hash becomes optional for public accounts (Admin still has one);
--   * OTP ledger accepts both registration and login purposes.
-- Prerequisites: 006_login_attempts applied.
-- Recovery: forward-only. A compensating migration can restore NOT NULL only
-- after every user has both contacts and a password hash; login OTP rows may
-- be deleted separately.
BEGIN;

ALTER TABLE users
    ALTER COLUMN email DROP NOT NULL,
    ALTER COLUMN mobile DROP NOT NULL,
    ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_contact_present;
ALTER TABLE users
    ADD CONSTRAINT users_contact_present
    CHECK (email IS NOT NULL OR mobile IS NOT NULL);

ALTER TABLE otp_verifications
    DROP CONSTRAINT IF EXISTS otp_verifications_purpose_check;
ALTER TABLE otp_verifications
    ADD CONSTRAINT otp_verifications_purpose_check
    CHECK (purpose IN ('registration', 'login'));

INSERT INTO schema_migrations (version) VALUES ('007_passwordless_auth')
ON CONFLICT (version) DO NOTHING;

COMMIT;
