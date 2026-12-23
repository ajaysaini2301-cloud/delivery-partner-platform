-- 008_delivery_match_radius
-- Persist the Customer's search radius so Partners who come online or refresh
-- their location while a broadcast request is still open can be matched.
-- Prerequisites: 005_delivery_requests applied.
-- Recovery: forward-only. The column is additive and has a safe DEFAULT.
BEGIN;

ALTER TABLE delivery_requests
    ADD COLUMN IF NOT EXISTS broadcast_radius_km DOUBLE PRECISION;

UPDATE delivery_requests
SET broadcast_radius_km = 10.0
WHERE broadcast_radius_km IS NULL;

ALTER TABLE delivery_requests
    ALTER COLUMN broadcast_radius_km SET DEFAULT 10.0,
    ALTER COLUMN broadcast_radius_km SET NOT NULL;

ALTER TABLE delivery_requests
    DROP CONSTRAINT IF EXISTS delivery_requests_broadcast_radius_km_check;
ALTER TABLE delivery_requests
    ADD CONSTRAINT delivery_requests_broadcast_radius_km_check
    CHECK (broadcast_radius_km BETWEEN 0.5 AND 50);

INSERT INTO schema_migrations (version) VALUES ('008_delivery_match_radius')
ON CONFLICT (version) DO NOTHING;

COMMIT;
