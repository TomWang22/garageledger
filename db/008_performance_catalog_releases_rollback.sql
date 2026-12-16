-- Reverses 008. Refuses while any performance releases or retention holds exist.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM performance_catalog_retention_holds) THEN
    RAISE EXCEPTION 'performance retention holds present; refusing schema rollback';
  END IF;
  IF EXISTS (SELECT 1 FROM catalog_releases WHERE kind = 'performance') THEN
    RAISE EXCEPTION 'performance catalog releases present; refusing schema rollback';
  END IF;
END $$;

DROP TRIGGER IF EXISTS refuse_performance_catalog_payloads_delete_trg ON performance_catalog_payloads;
DROP TRIGGER IF EXISTS refuse_performance_catalog_payloads_update_trg ON performance_catalog_payloads;
DROP TRIGGER IF EXISTS refuse_performance_catalog_releases_delete_trg ON catalog_releases;
DROP TRIGGER IF EXISTS refuse_performance_catalog_releases_update_trg ON catalog_releases;
DROP TRIGGER IF EXISTS performance_catalog_payload_sha_matches_release_trg ON performance_catalog_payloads;

DROP FUNCTION IF EXISTS refuse_performance_catalog_delete();
DROP FUNCTION IF EXISTS refuse_performance_catalog_update();
DROP FUNCTION IF EXISTS performance_catalog_payload_sha_matches_release();

DROP TABLE IF EXISTS performance_catalog_retention_holds;
DROP TABLE IF EXISTS performance_catalog_payloads;

DROP INDEX IF EXISTS performance_catalog_sha_uq;

ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_kind_provider_version_key;
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_performance_provider_check;

-- Restore pre-008 kind check and (provider, version) uniqueness.
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_kind_check;
ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_kind_check
  CHECK (kind IN ('catalog', 'evo_reference'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'catalog_releases_provider_version_key'
      AND conrelid = 'catalog_releases'::regclass
  ) THEN
    ALTER TABLE catalog_releases
      ADD CONSTRAINT catalog_releases_provider_version_key UNIQUE (provider, version);
  END IF;
END $$;

DELETE FROM schema_migrations WHERE filename = '008_performance_catalog_releases.sql';

COMMIT;
