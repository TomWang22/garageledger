BEGIN;

DROP TABLE IF EXISTS rank_reference_pointer_events;
DROP TABLE IF EXISTS rank_reference_pointers;
DELETE FROM schema_migrations WHERE filename = '008_rank_reference_publication.sql';

COMMIT;
