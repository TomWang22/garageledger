# Stage I4d — integrated disposable rehearsal

**Mode:** one skipped-unless-5556 test. `GL_WORKSPACE_PINS_ONLY` and `GL_DROP_DURABLE_CATALOG_MIRROR` stay unset. No tw5126 / `fdd44f8b` / port 5545 / 5544.

**Base:** main `59ae79f` (merge of #115, Stage I4c). Artifact `head` is that commit because this run executed in the working tree before the commit that adds the test. Re-run on the PR tip to pin the JSON to that SHA. A re-run rewrites `rehearsal.json` (API ports and `gl_account_test_*` names change).

Artifact: `rehearsal.json`.

## What the test runs

Synthetic Venom F5 asec/a9 trees (nitro 41.77), four throwaway schemas, migrations 006–008 applied inside each schema. Primary workspace uses HTTP `/workspace`. Side schemas use `savePersonalState` in `jsonb` mode. Postgres host port is 5556. API listen ports in this run were ephemeral loopback ports `56909`, `56917`, and `56925`.

| Step | Revision | Result |
|---|---|---|
| Legacy save | 1 | Embedded catalog. No `workspace_storage`. |
| Dual-write | 2 | `pins-v1` plus the same embedded trees. GET `catalog` and `catalogViews` match the legacy GET. ASEC and A9 star-5 nitro are 41.77. |
| Cross-schema sha remap | 1 on a second schema | Foreign release ids `999001` / `999002` remap to the pre-registered local ids. `evo_reference_pointers` is 0. |
| Register-from-trees | 1 on a third schema | No local releases beforehand. Restore registers the embedded trees (2 performance releases) and remaps pins. `evo_reference_pointers` is 0. |
| Missing release | stays 1 on a fourth schema | Pins carry the Venom shas and foreign ids, with no trees and no local payload. Save rejects `missing_release`. Revision stays 1. Release count stays 0. |
| Re-import identical sha | 2 | `registerPerformanceCatalogRelease` of the same bodies. ASEC sha `835cb1ee6c6bf5ae2b3c97d593985f0db3b5bcb46d006754240f926167cb5946` verifies. The retried save remaps onto that release. Expanded nitro is 41.77. `evo_reference_pointers` is 0. |
| Client tab guards | — | `assertConcurrencyGuardsForMutation` blocks `openTabCount: 2` and allows `openTabCount: 1` (`clean_working_copy_proven`). |
| Server tab field | 3 | `PUT /workspace` ignores a body field named `openTabCount` and advances the revision. Tab enforcement stays in `assertConcurrencyGuardsForMutation`. |
| Stale revision | stays 3 | PUT at revision 2 returns `REVISION_CONFLICT`. |
| Rollback | 4 | Explicit save of the expanded catalog, `catalogViews`, cars, imports, and meta. The save omits `workspace_storage` and `reference_pins`, so the row is legacy embedded trees. Performance release count stays 2. |
| API restart | 4 | `api.stop()` then `startApi` on the same schema. GET is still that expanded legacy catalog. |
| Pins-only shape | 5, then 6 | `ingest` rejects the body (`Invalid backup`) because it requires `catalog`, so HTTP PUT of pins-only stays out of scope. `savePersonalState` in `jsonb` mode writes the shape. `projectDurableWorkspacePersistence` keeps `pins-v1`, drops embedded trees, and records star 4. After another restart, GET expands the catalog while the durable row has no `catalog`. Release count stays 2. |

Primary `catalog_releases` count is 2 after registration, before rollback, after rollback, and after the pins-only shape. `evo_reference_pointers` is 0 on every schema in the run.

Both storage flags stayed unset. The test throws at load time when either flag is the string `true`, or when `GL_DB_PORT` is 5544 or 5545, and it does that before opening a connection.

## Reproduce

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556
unset GL_WORKSPACE_PINS_ONLY GL_DROP_DURABLE_CATALOG_MIRROR
node --test --test-concurrency=1 tests/integration/stage-i4d-rehearsal.test.js
```

This run: 1 pass, 0 fail, about 1.6s, Node v22.22.3.

## Non-goals

- `GL_WORKSPACE_PINS_ONLY` (Stage I5), including any default-false env wiring.
- Turning on `GL_DROP_DURABLE_CATALOG_MIRROR`.
- tw5126, `fdd44f8b`, ports 5545 and 5544, sealed backup rewrite, `garageledger-export-1`.
- The 276-car bench and schema 008 rollback (workspace rollback here does not delete performance releases).
- A server-side multi-tab lock. Tab checks stay in `assertConcurrencyGuardsForMutation`. Revision CAS stays on the save path.
