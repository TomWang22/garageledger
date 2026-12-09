# Normalized personal persistence (v0.9.0)

**Status:** implemented behind `GL_PERSONAL_STORE` with JSONB compatibility. Production tenant isolation / RLS remain outstanding (v0.9.1+).

## Runtime modes

| `GL_PERSONAL_STORE` | Read path | Write path |
|---|---|---|
| `jsonb` | `workspaces.state` only | JSONB only |
| `dual` (default) | `workspaces.state` | JSONB + normalized in one transaction |
| `normalized` | Rebuild `garageledger-1` from relational tables | JSONB + normalized (JSONB kept as backup) |

Disable normalized reads by setting `GL_PERSONAL_STORE=jsonb`. Do **not** drop `workspaces`.

## Schema (additive `db/002_personal_normalized.sql`)

```mermaid
erDiagram
  personal_garages ||--o{ owned_vehicles : contains
  owned_vehicles ||--o{ configuration_revisions : tracks
  configuration_revisions ||--o{ metric_observations : observes
  configuration_revisions ||--o{ upgrade_slot_states : slots
  configuration_revisions ||--o{ reference_release_links : links
  owned_vehicles ||--o{ acquisition_candidates : proposes
  owned_vehicles ||--o{ evidence_records : evidences
  personal_garages ||--o{ personal_migration_runs : audits
  workspaces ||--|| personal_garages : "owner_key = workspaces.id"
```

### Invariants
1. `workspaces` JSONB is never dropped or truncated by 002.
2. Owner keys come only from `resolveIdentity` (local → `local`, account → `account:<uuid>`).
3. Active configuration revision is unique per vehicle (`configuration_revisions_one_active`).
4. Metric rows are field-level (`rank`, `top_speed_mph`, `acceleration`, `handling`, `nitro`) with provenance + confirmation status.
5. Unknown / future car fields land in `legacy_payload` rather than being discarded.
6. Evidence cannot be `published=true` without `share_consent=true`.
7. Historical revisions are taken from workspace `history[]` + current tip — never invented beyond recorded data.
8. Unresolved / provisional identities are allowed (`identity_status`, nullable-safe `car_id` uniqueness).

### Fields preserved via legacy_payload when not first-class
Display captures, onboarding provenance blobs, legacy V2 modes, and any unexpected car keys. Import event arrays remain on `personal_garages.imports`. Catalog cache mirrors workspace `catalog`.

## Migration / backfill

```sh
# Backup first (operator responsibility)
docker compose -p garageledger exec -T db \
  pg_dump -U garageledger -d garageledger -Fc > private/garageledger-pre-v090.dump

./db/migrate.sh

# Dry-run then apply for a workspace owner key (default local)
node --env-file=.env tools/workspace_backfill.mjs --dry-run local
node --env-file=.env tools/workspace_backfill.mjs --apply local
```

Backfill is idempotent (deletes/reinserts vehicles for that garage inside a transaction). Repeat runs do not duplicate via full replace + candidate idempotency keys.

## API contract

`GET/PUT /workspace` unchanged for clients. Responses may include `store`.  
`GET /health` includes `personalStore`.

Optimistic concurrency: `PUT` with stale `revision` → `409`. Dual-write rolls back JSONB + relational together.

## Rollback

1. Set `GL_PERSONAL_STORE=jsonb` and restart the API.
2. Confirm `GET /workspace` returns the JSONB snapshot.
3. Optional cleanup only after exports verified:

```sh
docker compose -p garageledger exec -T db \
  psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < db/002_personal_normalized_rollback.sql
```

Never run `docker compose down -v`. Never delete the GarageLedger volume to “fix” persistence.

## Auth / tenant boundaries (prep for v0.9.1)

- Relational root is `personal_garages.owner_key` (= existing workspace id).
- Account mode continues to derive `account:<uuid>` server-side; local mode uses `local` and must not be internet-facing.
- Do not add client-supplied owner parameters.
- RLS policies are **not** enabled in v0.9.0. See [AUTH.md](AUTH.md) for v0.9.1 requirements.

## Measured verification (this milestone)
- Unit tests: personal-store mapping + prior suite (117 JS).
- Integration: additive migration, idempotent backfill, dual-write conflict rollback, referential integrity, provisional identity (8 Postgres tests total including prior 3).
- Auction ETL start time unchanged; host port 5545 only for GarageLedger.
