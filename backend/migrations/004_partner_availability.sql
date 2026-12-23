-- 004_partner_availability
-- Stage 4: manual Online/Offline state and last known partner location.
-- Prerequisite: 002_partner_profile_kyc applied. PostGIS is not required: proximity uses
-- a haversine expression over plain latitude/longitude columns.
-- Recovery: compensating migration that drops partner_availability.
-- "busy" is derived at read time from an active delivery and is never stored.
BEGIN;

CREATE TABLE IF NOT EXISTS partner_availability (
    user_id BIGINT PRIMARY KEY REFERENCES partner_profiles (user_id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL DEFAULT 'offline' CHECK (status IN ('offline', 'online')),
    latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    location_updated_at TIMESTAMPTZ,
    status_changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT partner_availability_location_consistent CHECK (
        (latitude IS NULL AND longitude IS NULL AND location_updated_at IS NULL)
        OR (latitude IS NOT NULL AND longitude IS NOT NULL AND location_updated_at IS NOT NULL)
    ),
    CONSTRAINT partner_availability_online_needs_location CHECK (
        status = 'offline' OR latitude IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS partner_availability_online_idx
    ON partner_availability (latitude, longitude) WHERE status = 'online';

INSERT INTO schema_migrations (version) VALUES ('004_partner_availability')
ON CONFLICT (version) DO NOTHING;

COMMIT;
