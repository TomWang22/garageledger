-- Non-destructive rollback helper: drops ONLY v0.9.0 personal tables.
-- Does NOT touch workspaces JSONB, catalog tables, or Auction ETL.
-- Disable GL_PERSONAL_STORE normalized/dual reads before running.
BEGIN;

DROP TABLE IF EXISTS personal_migration_runs CASCADE;
DROP TABLE IF EXISTS reference_release_links CASCADE;
DROP TABLE IF EXISTS evidence_records CASCADE;
DROP TABLE IF EXISTS acquisition_candidates CASCADE;
DROP TABLE IF EXISTS upgrade_slot_states CASCADE;
DROP TABLE IF EXISTS metric_observations CASCADE;
DROP TABLE IF EXISTS configuration_revisions CASCADE;
DROP TABLE IF EXISTS owned_vehicles CASCADE;
DROP TABLE IF EXISTS personal_garages CASCADE;

DELETE FROM schema_migrations WHERE filename = '002_personal_normalized.sql';

COMMIT;
