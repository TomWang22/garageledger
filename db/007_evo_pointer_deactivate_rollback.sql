-- Reverse 007 only when no deactivate events exist (safe bookkeeping rollback).
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM evo_reference_pointer_events WHERE action = 'deactivate' OR to_release_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Refuse 007 rollback: deactivate events or null to_release_id rows exist';
  END IF;
END $$;

ALTER TABLE evo_reference_pointer_events
  ALTER COLUMN to_release_id SET NOT NULL;

ALTER TABLE evo_reference_pointer_events
  DROP CONSTRAINT IF EXISTS evo_reference_pointer_events_action_check;

ALTER TABLE evo_reference_pointer_events
  ADD CONSTRAINT evo_reference_pointer_events_action_check
  CHECK (action IN ('activate', 'rollback'));

DELETE FROM schema_migrations WHERE filename = '007_evo_pointer_deactivate.sql';

COMMIT;
