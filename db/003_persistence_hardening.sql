-- v0.9.1 persistence hardening: stable sync keys + soft removal. Additive only.
BEGIN;

ALTER TABLE owned_vehicles
  ADD COLUMN IF NOT EXISTS sync_key text,
  ADD COLUMN IF NOT EXISTS removed_at timestamptz;

UPDATE owned_vehicles
SET sync_key = car_id
WHERE sync_key IS NULL AND car_id IS NOT NULL;

UPDATE owned_vehicles
SET sync_key = 'unresolved:' || id::text
WHERE sync_key IS NULL;

ALTER TABLE owned_vehicles
  ALTER COLUMN sync_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS owned_vehicles_garage_sync_key_unique
  ON owned_vehicles(garage_id, sync_key);

CREATE INDEX IF NOT EXISTS owned_vehicles_removed_idx
  ON owned_vehicles(garage_id, removed_at);

ALTER TABLE metric_observations
  ADD COLUMN IF NOT EXISTS metric_sources jsonb NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO schema_migrations(filename) VALUES ('003_persistence_hardening.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
