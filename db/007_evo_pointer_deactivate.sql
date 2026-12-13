-- Stage pre-activation: allow deactivate-to-inactive pointer events.
-- Immutable catalog_releases / evo_parts are untouched. Personal workspaces
-- are untouched. Saved reference_selection pins remain valid against retained
-- releases; only the runtime default pointer row is cleared.

BEGIN;

ALTER TABLE evo_reference_pointer_events
  DROP CONSTRAINT IF EXISTS evo_reference_pointer_events_action_check;

ALTER TABLE evo_reference_pointer_events
  ADD CONSTRAINT evo_reference_pointer_events_action_check
  CHECK (action IN ('activate', 'rollback', 'deactivate'));

-- Deactivate records to_release_id NULL (inactive). Activate/rollback still
-- always set a concrete release id.
ALTER TABLE evo_reference_pointer_events
  ALTER COLUMN to_release_id DROP NOT NULL;

INSERT INTO schema_migrations(filename) VALUES ('007_evo_pointer_deactivate.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
