-- 013_partner_work_schedules
-- Partner controlled recurring work shifts for availability automation.
BEGIN;

CREATE TABLE IF NOT EXISTS partner_work_schedules (
    user_id BIGINT PRIMARY KEY REFERENCES partner_profiles (user_id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    working_days SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5}',
    start_time TIME NOT NULL DEFAULT '09:00',
    end_time TIME NOT NULL DEFAULT '18:00',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT partner_work_schedules_days_valid CHECK (
        cardinality(working_days) <= 7 AND working_days <@ ARRAY[0,1,2,3,4,5,6]::SMALLINT[]
    ),
    CONSTRAINT partner_work_schedules_time_valid CHECK (start_time < end_time)
);

INSERT INTO schema_migrations (version) VALUES ('013_partner_work_schedules')
ON CONFLICT (version) DO NOTHING;

COMMIT;
