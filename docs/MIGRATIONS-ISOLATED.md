# Isolated-stack migrations (port 5556)

## Problem

`db/migrate.sh` historically always targeted `docker compose -p garageledger` (host port **5545**). The authenticated acceptance stack uses container `gl-ci-accept-pg` on host port **5556**. Running the old script while intending to migrate 5556 could apply DDL to the wrong database.

## Required usage

```bash
# Acceptance / isolated only (authorized default for Stage E+ rollout)
./db/migrate.sh --target=isolated

# Frozen compose/5545 — refused unless explicitly unlocked (not for routine EVO work)
GL_MIGRATE_ALLOW_COMPOSE=1 ./db/migrate.sh --target=compose
```

## Guarantees

- **No default target** — omitting `--target=` exits non-zero.
- **5544 (Auction ETL)** — refused if a candidate container is bound to that port.
- **5545 (compose)** — requires `GL_MIGRATE_ALLOW_COMPOSE=1`.
- **5556 (isolated)** — verifies container name, host port binding, `pg_isready`, and `current_database()=garageledger` before applying files.
- Migrations are idempotent where written with `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` (including `006_evo_catalog_publication.sql`). Do not blindly re-run to “fix” bookkeeping; query `schema_migrations` first.

## Verify before publishing EVO releases

```bash
PGPASSWORD=… psql -h 127.0.0.1 -p 5556 -U garageledger -d garageledger -c \
  "SELECT * FROM schema_migrations ORDER BY 1;"
# Expect 006_evo_catalog_publication.sql present before EVO catalog publish.
```
