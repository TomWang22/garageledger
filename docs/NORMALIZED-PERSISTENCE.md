# Normalized personal persistence design (v0.9.0 prep)

**Status:** design only for v0.8.8. Do **not** replace the existing `workspaces` JSONB snapshot storage during this milestone.

Current store (`db/001.sql`):

```sql
CREATE TABLE IF NOT EXISTS workspaces (
  id text PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0,
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

Browser localStorage and optional PostgreSQL snapshot save/restore remain the supported personal path until v0.9.0.

## Proposed relational schema

```mermaid
erDiagram
  personal_garages ||--o{ owned_vehicles : contains
  owned_vehicles ||--o{ configuration_revisions : tracks
  configuration_revisions ||--o{ current_stat_observations : observes
  configuration_revisions ||--o{ upgrade_slot_states : slots
  owned_vehicles ||--o{ acquisition_candidates : proposes
  owned_vehicles ||--o{ evidence_records : evidences
  owned_vehicles }o--o| car_versions : links
  personal_garages {
    uuid id PK
    text owner_key
    bigint revision
    timestamptz updated_at
  }
  owned_vehicles {
    uuid id PK
    uuid garage_id FK
    text car_id
    text display_name
    boolean active
    smallint owned_stars
    boolean evo
    boolean overclock
  }
  configuration_revisions {
    uuid id PK
    uuid vehicle_id FK
    int revision
    smallint upgrade_profile
    jsonb modifiers
    text release_id
  }
  current_stat_observations {
    uuid id PK
    uuid revision_id FK
    text status
    text provenance_kind
    numeric rank
    numeric top_speed_mph
    numeric acceleration
    numeric handling
    numeric nitro
    timestamptz recorded_at
  }
  acquisition_candidates {
    uuid id PK
    uuid vehicle_id FK
    text source
    text kind
    jsonb stats
    jsonb field_status
    boolean applied
  }
  upgrade_slot_states {
    uuid id PK
    uuid revision_id FK
    text attribute
    text kind
    smallint slot
    boolean installed
  }
  evidence_records {
    uuid id PK
    uuid vehicle_id FK
    boolean share_consent
    jsonb payload
    boolean published
  }
```

### Tables (summary)

| Table | Purpose |
|---|---|
| `personal_garages` | Tenant/workspace root (owner key derived server-side) |
| `owned_vehicles` | Roster rows with ownership flags |
| `configuration_revisions` | Immutable-ish revision timeline; observations attach here |
| `current_stat_observations` | Field-level current stats with provenance kind + status |
| `acquisition_candidates` | Non-destructive import/OCR/QC proposals |
| `upgrade_slot_states` | Per-attribute slot install state |
| `evidence_records` | Private before/after EIP evidence; publish gated by consent |
| `reference_release_links` | Optional FK/join from vehicle revision → `car_versions` |

## Migration design

1. Keep `workspaces.state` writable and authoritative through the dual-write window.
2. Add normalized tables in a new migration (`db/002_personal_normalized.sql`) with FKs and indexes; no DROP of `workspaces`.
3. Backfill from each workspace JSONB document in a batch job that is idempotent on `(garage_id, car_id, revision)`.
4. Read path: prefer normalized when `GL_PERSONAL_STORE=normalized` feature flag is on; otherwise continue JSONB.
5. Dual-write for at least one release; compare checksums of exported garageledger-1 backups.

## Rollback design

1. Feature flag off → resume JSONB-only reads/writes.
2. Do not delete `workspaces` rows in 002.
3. Optional: `db/002_personal_normalized_rollback.sql` drops only the new tables/views after confirming JSONB snapshots are complete.
4. Export every garage to `garageledger-1` JSON before enabling normalized reads in production.

## Explicitly outstanding until verified

- Production tenant isolation / RLS
- Automatic cloud sync
- Destructive cutover away from JSONB
