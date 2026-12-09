BEGIN;
CREATE TABLE IF NOT EXISTS catalog_releases (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, provider text NOT NULL, version text NOT NULL,
 source_url text NOT NULL, sha256 text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(), UNIQUE(provider,version)
);
CREATE TABLE IF NOT EXISTS cars (car_id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE IF NOT EXISTS car_versions (
 release_id bigint REFERENCES catalog_releases, car_id text REFERENCES cars,
 class char(1) CHECK(class IN ('D','C','B','A','S')), max_stars smallint CHECK(max_stars BETWEEN 1 AND 6),
 stock_stats jsonb, max_stats jsonb, evo_supported boolean, raw jsonb NOT NULL DEFAULT '{}', PRIMARY KEY(release_id,car_id)
);
CREATE TABLE IF NOT EXISTS upgrade_costs (
 release_id bigint, car_id text, metric text CHECK(metric IN ('top_speed','acceleration','handling','nitro')),
 kind text CHECK(kind IN ('stage','common','rare','epic')), slot integer CHECK(slot>0), credits bigint CHECK(credits>=0),
 required_stars smallint CHECK(required_stars BETWEEN 1 AND 6), raw jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(release_id,car_id,metric,kind,slot), FOREIGN KEY(release_id,car_id) REFERENCES car_versions
);
CREATE TABLE IF NOT EXISTS evo_parts (
 release_id bigint, car_id text, part_id text, category text NOT NULL CHECK(category IN ('engine','transmission','nitro','nitro_gain','special_pack')),
 name text NOT NULL, effects jsonb NOT NULL DEFAULT '{}', raw jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(release_id,car_id,part_id), FOREIGN KEY(release_id,car_id) REFERENCES car_versions
);
CREATE TABLE IF NOT EXISTS workspaces (id text PRIMARY KEY, revision bigint NOT NULL DEFAULT 0, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
-- Local-only snapshot persistence. Account migration will replace this single-workspace boundary.
COMMIT;
