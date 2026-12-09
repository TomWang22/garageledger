# v0.9.0 Normalized personal persistence — implementation plan

## Goal
Additive PostgreSQL personal tables + dual-write API + idempotent backfill, without destroying `workspaces` JSONB.

## Files
| File | Responsibility |
|---|---|
| `db/002_personal_normalized.sql` | Additive schema |
| `db/002_personal_normalized_rollback.sql` | Drop new tables only |
| `db/migrate.sh` | Apply numbered migrations in order |
| `server/personal-store.mjs` | Map JSON↔relational, dual-write, export |
| `tools/workspace_backfill.mjs` | Dry-run / apply backfill CLI |
| `server/local.mjs` | Feature flag + dual-write on `/workspace` |
| `tests/integration/personal-persistence.test.js` | Postgres acceptance |
| `tests/personal-store.test.js` | Pure mapping / parity unit tests |
| Docs | NORMALIZED-PERSISTENCE, AUTH, V1-GATES, README, CURSOR_TASKS |

## Flag
`GL_PERSONAL_STORE=jsonb|dual|normalized` (default `dual` in docs; keep `jsonb` safest until verified — use `dual` for this milestone).

## Invariants
1. Never DROP `workspaces`.
2. Owner key only from `resolveIdentity` (server-derived).
3. Observations never applied to incompatible revisions.
4. Unknown / unsupported JSON fields preserved in `legacy_payload`.
5. Do not invent historical revisions beyond workspace `revision` + `history` entries.
6. Evidence private unless `share_consent`.
7. Auction ETL / Colima untouched.
