-- Stage E: versioned EVO reference catalog publication. Additive only.
-- EVO reference releases (providers asec-evo / a9garage-evo) live beside the
-- standard catalog but never feed /catalog merges. Prior releases are retained;
-- the runtime "current" pointer is a separate row that publication never sets.
BEGIN;

ALTER TABLE catalog_releases
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'catalog',
  ADD COLUMN IF NOT EXISTS provenance jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalog_releases_kind_check'
                 AND conrelid = 'catalog_releases'::regclass) THEN
    ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_kind_check
      CHECK (kind IN ('catalog', 'evo_reference'));
  END IF;
  -- EVO reference providers are reserved for kind evo_reference (and vice versa).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalog_releases_evo_provider_check'
                 AND conrelid = 'catalog_releases'::regclass) THEN
    ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_evo_provider_check
      CHECK ((kind = 'evo_reference') = (provider IN ('asec-evo', 'a9garage-evo')));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalog_releases_id_provider_key'
                 AND conrelid = 'catalog_releases'::regclass) THEN
    ALTER TABLE catalog_releases ADD CONSTRAINT catalog_releases_id_provider_key UNIQUE (id, provider);
  END IF;
END $$;

-- Legacy evo_parts.category CHECK (engine/transmission/nitro/nitro_gain/special_pack)
-- is retained. Stage A source categories are stored alongside and must map 1:1.
ALTER TABLE evo_parts
  ADD COLUMN IF NOT EXISTS source_category text,
  ADD COLUMN IF NOT EXISTS position integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evo_parts_source_category_check'
                 AND conrelid = 'evo_parts'::regclass) THEN
    ALTER TABLE evo_parts ADD CONSTRAINT evo_parts_source_category_check CHECK (
      source_category IS NULL OR (source_category, category) IN (
        ('engine', 'engine'),
        ('drivetrain', 'transmission'),
        ('nitroSys', 'nitro'),
        ('nitroGainSys', 'nitro_gain'),
        ('specialPack', 'special_pack')
      )
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evo_parts_position_check'
                 AND conrelid = 'evo_parts'::regclass) THEN
    ALTER TABLE evo_parts ADD CONSTRAINT evo_parts_position_check CHECK (position IS NULL OR position >= 0);
  END IF;
END $$;

-- Runtime "current EVO reference" per provider. Empty until an operator
-- explicitly activates a release; publication never writes here.
CREATE TABLE IF NOT EXISTS evo_reference_pointers (
  provider text PRIMARY KEY CHECK (provider IN ('asec-evo', 'a9garage-evo')),
  release_id bigint NOT NULL,
  previous_release_id bigint,
  activated_at timestamptz NOT NULL DEFAULT now(),
  activated_by text NOT NULL,
  note text,
  FOREIGN KEY (release_id, provider) REFERENCES catalog_releases(id, provider),
  FOREIGN KEY (previous_release_id, provider) REFERENCES catalog_releases(id, provider)
);

CREATE TABLE IF NOT EXISTS evo_reference_pointer_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('asec-evo', 'a9garage-evo')),
  action text NOT NULL CHECK (action IN ('activate', 'rollback')),
  from_release_id bigint,
  to_release_id bigint NOT NULL,
  actor text NOT NULL,
  note text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (to_release_id, provider) REFERENCES catalog_releases(id, provider)
);

CREATE INDEX IF NOT EXISTS evo_parts_release_car_idx ON evo_parts(release_id, car_id, position);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
    GRANT SELECT ON evo_reference_pointers, evo_reference_pointer_events TO garageledger_app;
  END IF;
END $$;

INSERT INTO schema_migrations(filename) VALUES ('006_evo_catalog_publication.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
