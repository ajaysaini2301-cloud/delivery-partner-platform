-- 011_service_search_auto_send
-- Customer service search and automatic sending to every available eligible
-- Partner offering the selected service:
--   * Partner services get a normalized service_key (lowercase, trimmed,
--     single-spaced service_name) so spelling/case variants form one service;
--   * requests can store the selected service_key + display service_name;
--   * offers remember that they were created by service auto-send.
-- Prerequisites: 010_partner_created_services applied.
-- Data impact: additive generated/optional columns; existing rows keep NULL
-- service selection and continue using their manual send flow.
-- Recovery: forward-only; existing request/offer data is not modified.
BEGIN;

ALTER TABLE partner_services
    ADD COLUMN service_key TEXT GENERATED ALWAYS AS (
        lower(regexp_replace(btrim(service_name), '\s+', ' ', 'g'))
    ) STORED;

CREATE INDEX IF NOT EXISTS partner_services_service_key_idx
    ON partner_services (service_key, service_mode)
    WHERE approval_status = 'approved' AND accepting_work AND is_active;

ALTER TABLE delivery_requests
    ADD COLUMN service_key TEXT,
    ADD COLUMN service_name VARCHAR(80),
    ADD CONSTRAINT delivery_requests_service_pair_check
        CHECK ((service_key IS NULL) = (service_name IS NULL));

ALTER TABLE delivery_offers DROP CONSTRAINT IF EXISTS delivery_offers_source_check;
ALTER TABLE delivery_offers
    ADD CONSTRAINT delivery_offers_source_check
    CHECK (source IN ('selected', 'broadcast', 'service'));

INSERT INTO schema_migrations (version) VALUES ('011_service_search_auto_send')
ON CONFLICT (version) DO NOTHING;

COMMIT;
