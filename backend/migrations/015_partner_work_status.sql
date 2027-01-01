-- 015_partner_work_status
-- Adds an explicit work-availability dimension (available/busy) that is independent
-- from the existing online/offline presence state. Only Partners who are online and
-- available (and not busy on an active job or at capacity) can be selected for a request.
-- Prerequisites: 004_partner_availability applied.
-- Data impact: additive column with default 'available'; existing rows become available.
-- Recovery: forward-only; dropping the column restores the previous online/offline behaviour.
BEGIN;

ALTER TABLE partner_availability
    ADD COLUMN IF NOT EXISTS work_status VARCHAR(12) NOT NULL DEFAULT 'available'
        CHECK (work_status IN ('available', 'busy'));

INSERT INTO schema_migrations (version) VALUES ('015_partner_work_status')
ON CONFLICT (version) DO NOTHING;

COMMIT;
