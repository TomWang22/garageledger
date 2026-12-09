-- v0.9.1 tenant RLS for personal data. Catalog tables stay shared (no RLS).
-- Table owner (garageledger) bypasses RLS for migrations. Runtime should use garageledger_app.
-- Create the app role with tools/setup_app_role.mjs before relying on RLS in production.
BEGIN;

ALTER TABLE personal_garages ENABLE ROW LEVEL SECURITY;
ALTER TABLE owned_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE configuration_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metric_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE upgrade_slot_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE acquisition_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE reference_release_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE personal_migration_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS personal_garages_tenant ON personal_garages;
CREATE POLICY personal_garages_tenant ON personal_garages
  USING (owner_key = current_setting('app.owner_key', true))
  WITH CHECK (owner_key = current_setting('app.owner_key', true));

DROP POLICY IF EXISTS workspaces_tenant ON workspaces;
CREATE POLICY workspaces_tenant ON workspaces
  USING (id = current_setting('app.owner_key', true))
  WITH CHECK (id = current_setting('app.owner_key', true));

DROP POLICY IF EXISTS owned_vehicles_tenant ON owned_vehicles;
CREATE POLICY owned_vehicles_tenant ON owned_vehicles
  USING (garage_id IN (SELECT id FROM personal_garages WHERE owner_key = current_setting('app.owner_key', true)))
  WITH CHECK (garage_id IN (SELECT id FROM personal_garages WHERE owner_key = current_setting('app.owner_key', true)));

DROP POLICY IF EXISTS configuration_revisions_tenant ON configuration_revisions;
CREATE POLICY configuration_revisions_tenant ON configuration_revisions
  USING (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS metric_observations_tenant ON metric_observations;
CREATE POLICY metric_observations_tenant ON metric_observations
  USING (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS upgrade_slot_states_tenant ON upgrade_slot_states;
CREATE POLICY upgrade_slot_states_tenant ON upgrade_slot_states
  USING (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS acquisition_candidates_tenant ON acquisition_candidates;
CREATE POLICY acquisition_candidates_tenant ON acquisition_candidates
  USING (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS evidence_records_tenant ON evidence_records;
CREATE POLICY evidence_records_tenant ON evidence_records
  USING (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (vehicle_id IN (
    SELECT v.id FROM owned_vehicles v
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS reference_release_links_tenant ON reference_release_links;
CREATE POLICY reference_release_links_tenant ON reference_release_links
  USING (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ))
  WITH CHECK (revision_id IN (
    SELECT r.id FROM configuration_revisions r
    JOIN owned_vehicles v ON v.id = r.vehicle_id
    JOIN personal_garages g ON g.id = v.garage_id
    WHERE g.owner_key = current_setting('app.owner_key', true)
  ));

DROP POLICY IF EXISTS personal_migration_runs_tenant ON personal_migration_runs;
CREATE POLICY personal_migration_runs_tenant ON personal_migration_runs
  USING (owner_key = current_setting('app.owner_key', true))
  WITH CHECK (owner_key = current_setting('app.owner_key', true));

INSERT INTO schema_migrations(filename) VALUES ('004_tenant_rls.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
