-- v0.9.0 additive personal persistence. Does NOT drop or alter workspaces JSONB.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
  filename text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS personal_garages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_key text NOT NULL UNIQUE,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  imports jsonb NOT NULL DEFAULT '[]'::jsonb,
  catalog_cache jsonb NOT NULL DEFAULT '{}'::jsonb,
  legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS owned_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  garage_id uuid NOT NULL REFERENCES personal_garages(id) ON DELETE CASCADE,
  car_id text,
  display_name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  locked boolean NOT NULL DEFAULT false,
  owned_stars smallint NOT NULL CHECK (owned_stars >= 0),
  upgrade_profile smallint,
  max_stars smallint CHECK (max_stars IS NULL OR max_stars BETWEEN 1 AND 6),
  class char(1) CHECK (class IS NULL OR class IN ('D','C','B','A','S')),
  build text,
  evo boolean NOT NULL DEFAULT false,
  overclock boolean NOT NULL DEFAULT false,
  no_eip boolean NOT NULL DEFAULT false,
  manual_rank integer,
  identity_status text NOT NULL DEFAULT 'resolved'
    CHECK (identity_status IN ('resolved','unresolved','provisional','conflict')),
  status text NOT NULL DEFAULT 'missing'
    CHECK (status IN ('verified','draft','stale','missing')),
  active_revision integer NOT NULL DEFAULT 0 CHECK (active_revision >= 0),
  legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT owned_vehicles_garage_car_unique UNIQUE (garage_id, car_id)
);

CREATE INDEX IF NOT EXISTS owned_vehicles_garage_idx ON owned_vehicles(garage_id);
CREATE INDEX IF NOT EXISTS owned_vehicles_identity_idx ON owned_vehicles(garage_id, identity_status);

CREATE TABLE IF NOT EXISTS configuration_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES owned_vehicles(id) ON DELETE CASCADE,
  revision_number integer NOT NULL CHECK (revision_number >= 0),
  owned_stars smallint NOT NULL CHECK (owned_stars >= 0),
  upgrade_profile smallint,
  evo boolean NOT NULL DEFAULT false,
  overclock boolean NOT NULL DEFAULT false,
  no_eip boolean NOT NULL DEFAULT false,
  build text,
  parts jsonb NOT NULL DEFAULT '{}'::jsonb,
  evo_parts jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (vehicle_id, revision_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS configuration_revisions_one_active
  ON configuration_revisions(vehicle_id) WHERE is_active;

CREATE INDEX IF NOT EXISTS configuration_revisions_vehicle_idx
  ON configuration_revisions(vehicle_id, revision_number);

CREATE TABLE IF NOT EXISTS metric_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id uuid NOT NULL REFERENCES configuration_revisions(id) ON DELETE CASCADE,
  metric text NOT NULL CHECK (metric IN ('rank','top_speed_mph','acceleration','handling','nitro')),
  value numeric,
  unit text,
  display_precision smallint,
  provenance_kind text NOT NULL
    CHECK (provenance_kind IN (
      'manual_observation',
      'game_screenshot_observation',
      'tracker_displayed_value',
      'published_reference',
      'calculated_candidate',
      'user_confirmed_reference',
      'unknown'
    )),
  confirmation_status text NOT NULL
    CHECK (confirmation_status IN ('verified','draft','stale','missing','candidate')),
  source_detail text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (revision_id, metric)
);

CREATE INDEX IF NOT EXISTS metric_observations_revision_idx ON metric_observations(revision_id);

CREATE TABLE IF NOT EXISTS upgrade_slot_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id uuid NOT NULL REFERENCES configuration_revisions(id) ON DELETE CASCADE,
  attribute text NOT NULL CHECK (attribute IN ('top_speed','acceleration','handling','nitro','engine','transmission','nitro_gain','special_pack','unknown')),
  kind text NOT NULL CHECK (kind IN ('stage','common','rare','epic','evo','other')),
  slot smallint NOT NULL CHECK (slot > 0),
  state text NOT NULL CHECK (state IN ('installed','missing','unknown','locked','not_applicable')),
  UNIQUE (revision_id, attribute, kind, slot)
);

CREATE INDEX IF NOT EXISTS upgrade_slot_states_revision_idx ON upgrade_slot_states(revision_id);

CREATE TABLE IF NOT EXISTS acquisition_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES owned_vehicles(id) ON DELETE CASCADE,
  target_revision integer,
  source text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','applied','rejected','conflicting','stale')),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  field_status jsonb NOT NULL DEFAULT '{}'::jsonb,
  missing jsonb NOT NULL DEFAULT '{}'::jsonb,
  issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  release_key text,
  idempotency_key text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (vehicle_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS acquisition_candidates_vehicle_idx ON acquisition_candidates(vehicle_id, status);

CREATE TABLE IF NOT EXISTS evidence_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES owned_vehicles(id) ON DELETE CASCADE,
  revision_id uuid REFERENCES configuration_revisions(id) ON DELETE SET NULL,
  share_consent boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evidence_private_until_consent CHECK (published = false OR share_consent = true)
);

CREATE INDEX IF NOT EXISTS evidence_records_vehicle_idx ON evidence_records(vehicle_id);

CREATE TABLE IF NOT EXISTS reference_release_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id uuid NOT NULL REFERENCES configuration_revisions(id) ON DELETE CASCADE,
  catalog_release_id bigint REFERENCES catalog_releases(id) ON DELETE SET NULL,
  release_key text,
  provider text,
  version text,
  UNIQUE (revision_id, release_key)
);

CREATE TABLE IF NOT EXISTS personal_migration_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  garage_id uuid REFERENCES personal_garages(id) ON DELETE SET NULL,
  owner_key text NOT NULL,
  dry_run boolean NOT NULL DEFAULT true,
  status text NOT NULL CHECK (status IN ('started','succeeded','failed')),
  report jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

INSERT INTO schema_migrations(filename) VALUES ('002_personal_normalized.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
