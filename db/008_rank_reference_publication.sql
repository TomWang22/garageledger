-- Thin parallel pointer for a9garage-rank standard catalog releases.
-- Publish inserts immutable catalog_releases/car_versions only.
-- Activation is a separate pointer write. Does not touch evo_reference_pointers
-- (asec-evo / a9garage-evo) or personal workspaces.

BEGIN;

CREATE TABLE IF NOT EXISTS rank_reference_pointers (
  provider text PRIMARY KEY CHECK (provider = 'a9garage-rank'),
  release_id bigint NOT NULL,
  previous_release_id bigint,
  activated_at timestamptz NOT NULL DEFAULT now(),
  activated_by text NOT NULL,
  note text,
  FOREIGN KEY (release_id, provider) REFERENCES catalog_releases(id, provider),
  FOREIGN KEY (previous_release_id, provider) REFERENCES catalog_releases(id, provider)
);

CREATE TABLE IF NOT EXISTS rank_reference_pointer_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL CHECK (provider = 'a9garage-rank'),
  action text NOT NULL CHECK (action IN ('activate', 'rollback', 'deactivate')),
  from_release_id bigint,
  to_release_id bigint,
  actor text NOT NULL,
  note text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (to_release_id, provider) REFERENCES catalog_releases(id, provider)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
    GRANT SELECT ON rank_reference_pointers, rank_reference_pointer_events TO garageledger_app;
  END IF;
END $$;

INSERT INTO schema_migrations(filename) VALUES ('008_rank_reference_publication.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
