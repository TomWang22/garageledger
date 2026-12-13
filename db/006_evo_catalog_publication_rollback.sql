-- Reverses 006 schema additions. Refuses while EVO reference releases exist so
-- retained releases are never dropped implicitly; remove them deliberately first.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM catalog_releases WHERE kind = 'evo_reference') THEN
    RAISE EXCEPTION 'EVO reference releases present; refusing schema rollback';
  END IF;
END $$;

DROP TABLE IF EXISTS evo_reference_pointer_events;
DROP TABLE IF EXISTS evo_reference_pointers;
DROP INDEX IF EXISTS evo_parts_release_car_idx;
ALTER TABLE evo_parts DROP CONSTRAINT IF EXISTS evo_parts_position_check;
ALTER TABLE evo_parts DROP CONSTRAINT IF EXISTS evo_parts_source_category_check;
ALTER TABLE evo_parts DROP COLUMN IF EXISTS position;
ALTER TABLE evo_parts DROP COLUMN IF EXISTS source_category;
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_id_provider_key;
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_evo_provider_check;
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_kind_check;
ALTER TABLE catalog_releases DROP COLUMN IF EXISTS provenance;
ALTER TABLE catalog_releases DROP COLUMN IF EXISTS kind;
DELETE FROM schema_migrations WHERE filename = '006_evo_catalog_publication.sql';

COMMIT;
