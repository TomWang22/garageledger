# Normalized personal persistence (v0.9.0 / v0.9.1)

**Status:** additive relational personal store with JSONB compatibility. v0.9.1 hardens incremental sync and nonempty acceptance. Production RLS / tenant isolation: see AUTH.md (PR B / v0.9.1 auth track).

## Runtime modes

| `GL_PERSONAL_STORE` | Read path | Write path |
|---|---|---|
| `jsonb` | `workspaces.state` only | JSONB only |
| `dual` (default) | `workspaces.state` | JSONB + normalized in one transaction |
| `normalized` | Rebuild `garageledger-1` from relational tables | JSONB + normalized (JSONB kept as backup) |

If the normalized projection is missing, behind JSONB, or from a pre-wallet writer at
the same revision, a normalized read returns the JSONB snapshot and its revision
(`store: "jsonb"`).
The next normalized save updates both copies under the usual revision check.

## Schema

- `db/002_personal_normalized.sql` — personal tables
- `db/003_persistence_hardening.sql` — `sync_key`, `removed_at`, metric source jsonb column

```mermaid
erDiagram
  personal_garages ||--o{ owned_vehicles : contains
  owned_vehicles ||--o{ configuration_revisions : tracks
  configuration_revisions ||--o{ metric_observations : observes
  configuration_revisions ||--o{ upgrade_slot_states : slots
  configuration_revisions ||--o{ reference_release_links : links
  owned_vehicles ||--o{ acquisition_candidates : proposes
  owned_vehicles ||--o{ evidence_records : evidences
  workspaces ||--|| personal_garages : "owner_key = workspaces.id"
```

### Invariants
1. `workspaces` JSONB is never dropped.
2. Owner keys only from `resolveIdentity`.
3. **Incremental sync** (v0.9.1): vehicle/revision/candidate UUIDs stay stable across saves; absent vehicles are soft-removed (`removed_at`), not cascaded away.
4. Metric observations are field-level with independent `provenance_kind` + `confirmation_status` (via `current.metricSources` / `metricConfirmations`).
5. Unknown fields → `legacy_payload`.
6. Evidence untouched on ordinary garage saves.
7. History revisions upserted by `(vehicle_id, revision_number)` — not deleted on update.
8. Manual `blueprintInventory` and its `blueprintInventoryObservedLocked` companion
   round-trip in `owned_vehicles.legacy_payload`. Absent, `null`, `false` and `0` stay
   distinct. Neither lock context nor a balance is inferred on load. Wallet edits do
   not advance the car's configuration revision; the workspace save revision still advances.

## Nonempty acceptance (Dec 8 private export)

Isolated owner `acceptance-dec8` (does not modify `local` workspace):

```sh
node --env-file=.env tools/acceptance_backfill.mjs private/garage-2026-12-08.json --apply
```

Measured 2026-12-09:
- Imported via `ingest`: **300** cars (**276** unlocked, **24** locked, **13** EVO, **41** manualRank)
- Dry-run + apply + repeat apply: vehicleCount **300**, softRemovedSecond **0**, **stableVehicleIds: true**
- Semantic parity `ok: true` (stats, status, evo/oc, manualRank, activity)
- Full JSON checksums differ intentionally: normalized export attaches `metricSources` / `metricConfirmations` and may normalize `current.source`; no fabricated observations for cars without current stats
- Private report: `private/acceptance-backfill-v091.json` (gitignored)

## Migration / backfill

```sh
./db/migrate.sh
node --env-file=.env tools/workspace_backfill.mjs --dry-run local
node --env-file=.env tools/workspace_backfill.mjs --apply local
```

## Rollback

1. `GL_PERSONAL_STORE=jsonb` + restart API.
2. Optional: `db/002_personal_normalized_rollback.sql` only after exports verified (drops personal tables; does not touch JSONB).
3. Never `docker compose down -v`.

## Known limitations
- Production RLS / two-account isolation not claimed until auth track acceptance.
- Do not tag v0.9.0 until nonempty acceptance (above) is reviewed.
- v0.9.2 HCI refinement does not change the persistence contract; UI Import & Review still uses the same backup/ingest and explicit PostgreSQL save/restore paths.
