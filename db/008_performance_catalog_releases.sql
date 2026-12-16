-- Stage I3a: Standard performance catalog releases beside EVO.
-- Additive. Does not touch evo_reference_pointers or providers asec-evo / a9garage-evo.
-- Uniqueness becomes (kind, provider, version) so performance rows cannot collide with
-- legacy kind=catalog rows that share a provider label. EVO exclusivity CHECK is preserved.
BEGIN;

-- 1) Kind allow-list includes performance.
ALTER TABLE catalog_releases DROP CONSTRAINT IF EXISTS catalog_releases_kind_check;
ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_kind_check
  CHECK (kind IN ('catalog', 'evo_reference', 'performance'));

-- 2) Performance providers are disjoint from EVO providers.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'catalog_releases_performance_provider_check'
      AND conrelid = 'catalog_releases'::regclass
  ) THEN
    ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_performance_provider_check
      CHECK (
        (kind <> 'performance')
        OR provider IN ('asec', 'a9garage', 'merged')
      );
  END IF;
END $$;

-- 3) Replace UNIQUE(provider, version) with UNIQUE(kind, provider, version).
DO $$
DECLARE
  con text;
BEGIN
  SELECT c.conname INTO con
  FROM pg_constraint c
  WHERE c.conrelid = 'catalog_releases'::regclass
    AND c.contype = 'u'
    AND pg_get_constraintdef(c.oid) IN (
      'UNIQUE (provider, version)',
      'UNIQUE (provider,version)'
    );
  IF con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE catalog_releases DROP CONSTRAINT %I', con);
  END IF;
  -- Also drop the common auto-name if present and still (provider, version) only.
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'catalog_releases_provider_version_key'
      AND conrelid = 'catalog_releases'::regclass
  ) THEN
    ALTER TABLE catalog_releases DROP CONSTRAINT catalog_releases_provider_version_key;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'catalog_releases_kind_provider_version_key'
      AND conrelid = 'catalog_releases'::regclass
  ) THEN
    ALTER TABLE catalog_releases
      ADD CONSTRAINT catalog_releases_kind_provider_version_key
      UNIQUE (kind, provider, version);
  END IF;
END $$;

-- 4) Verified JSONB payload body (one tree per performance release).
CREATE TABLE IF NOT EXISTS performance_catalog_payloads (
  release_id bigint PRIMARY KEY
    REFERENCES catalog_releases(id) ON DELETE RESTRICT,
  body jsonb NOT NULL,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  byte_length integer NOT NULL CHECK (byte_length >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Content identity: one sha per performance release registry row.
CREATE UNIQUE INDEX IF NOT EXISTS performance_catalog_sha_uq
  ON catalog_releases (sha256)
  WHERE kind = 'performance';

CREATE UNIQUE INDEX IF NOT EXISTS performance_catalog_payloads_sha_uq
  ON performance_catalog_payloads (content_sha256);

-- 5) Future workspace / backup retention holds (empty until I3c+).
CREATE TABLE IF NOT EXISTS performance_catalog_retention_holds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_id bigint NOT NULL REFERENCES catalog_releases(id) ON DELETE RESTRICT,
  hold_kind text NOT NULL CHECK (
    hold_kind IN ('workspace_pin', 'overlay_base', 'sealed_backup', 'ops_manual')
  ),
  holder_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, hold_kind, holder_key)
);

CREATE INDEX IF NOT EXISTS performance_catalog_retention_holds_release_idx
  ON performance_catalog_retention_holds (release_id);

-- 6) Enforce header sha == payload sha when a payload row is written.
CREATE OR REPLACE FUNCTION performance_catalog_payload_sha_matches_release()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  hdr text;
  k text;
BEGIN
  SELECT sha256, kind INTO hdr, k FROM catalog_releases WHERE id = NEW.release_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'performance_catalog_payloads: release % missing', NEW.release_id;
  END IF;
  IF k IS DISTINCT FROM 'performance' THEN
    RAISE EXCEPTION 'performance_catalog_payloads: release % kind is %, expected performance', NEW.release_id, k;
  END IF;
  IF hdr IS DISTINCT FROM NEW.content_sha256 THEN
    RAISE EXCEPTION 'performance_catalog_payloads: content_sha256 % != catalog_releases.sha256 %',
      NEW.content_sha256, hdr;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS performance_catalog_payload_sha_matches_release_trg ON performance_catalog_payloads;
CREATE TRIGGER performance_catalog_payload_sha_matches_release_trg
  BEFORE INSERT OR UPDATE ON performance_catalog_payloads
  FOR EACH ROW EXECUTE FUNCTION performance_catalog_payload_sha_matches_release();

-- 7) Immutable semantics for performance releases + payloads.
CREATE OR REPLACE FUNCTION refuse_performance_catalog_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'catalog_releases' THEN
    IF OLD.kind = 'performance' OR NEW.kind = 'performance' THEN
      IF TG_OP = 'UPDATE' THEN
        IF OLD.sha256 IS DISTINCT FROM NEW.sha256
           OR OLD.provider IS DISTINCT FROM NEW.provider
           OR OLD.kind IS DISTINCT FROM NEW.kind
           OR OLD.version IS DISTINCT FROM NEW.version
           OR OLD.source_url IS DISTINCT FROM NEW.source_url THEN
          RAISE EXCEPTION 'performance catalog_releases rows are immutable (id=%)', OLD.id;
        END IF;
        -- provenance may gain audit notes; body identity fields may not change.
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'performance_catalog_payloads' AND TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'performance_catalog_payloads rows are immutable (release_id=%)', OLD.release_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refuse_performance_catalog_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'performance_catalog_payloads' THEN
    IF EXISTS (
      SELECT 1 FROM performance_catalog_retention_holds WHERE release_id = OLD.release_id
    ) THEN
      RAISE EXCEPTION 'performance payload % retained by holds; refuse DELETE', OLD.release_id;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'catalog_releases' THEN
    IF OLD.kind = 'performance' THEN
      IF EXISTS (SELECT 1 FROM performance_catalog_retention_holds WHERE release_id = OLD.id) THEN
        RAISE EXCEPTION 'performance release % retained by holds; refuse DELETE', OLD.id;
      END IF;
      IF EXISTS (SELECT 1 FROM performance_catalog_payloads WHERE release_id = OLD.id) THEN
        RAISE EXCEPTION 'performance release % still has payload; delete payload first or use rollback migration', OLD.id;
      END IF;
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS refuse_performance_catalog_releases_update_trg ON catalog_releases;
CREATE TRIGGER refuse_performance_catalog_releases_update_trg
  BEFORE UPDATE ON catalog_releases
  FOR EACH ROW EXECUTE FUNCTION refuse_performance_catalog_update();

DROP TRIGGER IF EXISTS refuse_performance_catalog_releases_delete_trg ON catalog_releases;
CREATE TRIGGER refuse_performance_catalog_releases_delete_trg
  BEFORE DELETE ON catalog_releases
  FOR EACH ROW EXECUTE FUNCTION refuse_performance_catalog_delete();

DROP TRIGGER IF EXISTS refuse_performance_catalog_payloads_update_trg ON performance_catalog_payloads;
CREATE TRIGGER refuse_performance_catalog_payloads_update_trg
  BEFORE UPDATE ON performance_catalog_payloads
  FOR EACH ROW EXECUTE FUNCTION refuse_performance_catalog_update();

DROP TRIGGER IF EXISTS refuse_performance_catalog_payloads_delete_trg ON performance_catalog_payloads;
CREATE TRIGGER refuse_performance_catalog_payloads_delete_trg
  BEFORE DELETE ON performance_catalog_payloads
  FOR EACH ROW EXECUTE FUNCTION refuse_performance_catalog_delete();

-- 8) App role: SELECT only (mutation stays owner/operator).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
    GRANT SELECT ON performance_catalog_payloads, performance_catalog_retention_holds TO garageledger_app;
  END IF;
END $$;

INSERT INTO schema_migrations(filename) VALUES ('008_performance_catalog_releases.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
