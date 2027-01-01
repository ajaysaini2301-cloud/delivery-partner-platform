-- 012_partner_working_schedule
-- Structured working days and hours for automated availability checks.
-- Prerequisites: 010_partner_created_services applied.
BEGIN;

ALTER TABLE partner_services
    ADD COLUMN working_days SMALLINT[] DEFAULT '{1,2,3,4,5}', -- 0=Sun, 1=Mon, ..., 6=Sat
    ADD COLUMN start_time TIME DEFAULT '09:00',
    ADD COLUMN end_time TIME DEFAULT '18:00';

-- Update schema_migrations
INSERT INTO schema_migrations (version) VALUES ('012_partner_working_schedule')
ON CONFLICT (version) DO NOTHING;

COMMIT;
