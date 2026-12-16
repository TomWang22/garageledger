# Stage I5 — disposable pins-only persistence

**Mode:** `GL_WORKSPACE_PINS_ONLY` on a disposable API child only. `GL_DROP_DURABLE_CATALOG_MIRROR` stayed `false`. The two flags refuse to boot together. No live tw5126 / `fdd44f8b` row, no port 5545 / 5544.

Artifact: `disposable-bench.json`.

**Provenance:** the bench process recorded `head` `761e687` (main, PR #116) because it ran in this working tree before the commit that adds the flag, tests, and this evidence. Those sources are what it executed.

## What the flag does

`GL_WORKSPACE_PINS_ONLY` defaults off. Only the exact string `true` enables it. It is not an alias of `GL_DROP_DURABLE_CATALOG_MIRROR`. Protected owners (`tw5126`, `fdd44f8b`, including `account:fdd44f8b-…`) are hard-blocked the same way Option A compaction is: the save still succeeds and keeps embedded trees (`workspace_pins_only: refused`).

On a disposable owner with the flag on, `savePersonalState` persists pins and overlays and drops `catalog`, `catalogViews`, and `performance_release_trees`. GET and export still expand. A later full save that omits pins and `workspace_storage` re-embeds the expanded trees (rollback). Catalog-mirror compaction stays disabled.

## Calculation parity

`calculation_parity.ok` is **true**: **276/276**. `expand` of the pins-only projection matches legacy and dual-write catalogs. Shelby EVO ground speed is **303.2 km/h** (`evo_tuned_calculated`). Sort order matches. Disposable PG GET catalogs for flag-off dual-write and flag-on pins-only were equal (`get_catalogs_equal: true`).

## Size classes (do not conflate)

In-process client UTF-8. Both arms start from the same dual-write snapshot. Flag-on is the projected durable row.

| Class | Flag off, dual-write | Flag on, pins-only |
|---|---:|---:|
| Serialized durable `workspaces.state` | 22,550,981 (21.51 MiB) | 148,927 (0.14 MiB) |
| HTTP GET `/workspace` (expanded) | 36,781,807 | 36,781,807 |
| Full PUT body the client can send | 22,551,095 (embedded trees) | 149,041 (no catalog) |
| Omit PUT body | 149,074 | 149,074 |
| Backup/export JSON | 36,781,847 | 36,781,847 |
| Expanded browser cache vs 2 MiB | over budget | over budget |
| Durable-row browser cache vs 2 MiB | over budget | **fits** (cached, 148,927 bytes) |
| Server heap, parsed durable row | 35.86 MiB | 0.21 MiB |
| Server heap after expand | 41.38 MiB | 41.36 MiB |
| Client heap after GET hydrate | 55.91 MiB | 55.91 MiB |

Document GET stays expanded. Pins expand attaches `performance_release_trees`, so the GET/export is larger than the durable row. That wire size is not the stored row.

The flag-on server also accepts the fat dual-write PUT and strips trees. On PG that request was 21,538,050 bytes, the same as flag-off. A catalog-less pins-only PUT was **149,046** bytes.

Postgres 5556 (`gl_account_test_*`, migrations 006–008, `GL_PERSONAL_STORE=jsonb`), TOAST on `workspaces.state`:

| | Flag off, dual-write | Flag on, pins-only |
|---|---:|---:|
| `octet_length(state::text)` | 23,721,375 (22.62 MiB) | 169,444 (0.16 MiB) |
| `pg_column_size` (TOAST) | 3,369,306 (3.21 MiB) | 8,696 (0.01 MiB) |
| Row has `catalog` | yes | **no** |
| `workspace_pins_only` | disabled | pins_only |
| `catalog_mirror` | disabled | disabled |

`text_bytes` is Postgres jsonb text (spaces after `:` and `,`), so it is larger than the client UTF-8 stringify. Dual-mode `catalog_cache` emptying is in the 5556 integration test (Venom), not this jsonb bench.

## Latency (separate from size)

In-process `savePersonalState` on a fake pool, both arms sending the dual-write snapshot. p50: flag-off 1,327 ms, flag-on 1,236 ms. Time is release sha verify (`resolve_ms` about 1.2 s), not mirror compaction (`catalog_mirror: disabled`).

Server expand p50: flag-off 664 ms, flag-on 528 ms. Client hydrate of the expanded GET: flag-off 428 ms, flag-on 391 ms.

On PG, full PUT of the dual-write body p50 was 5.3 s flag-off and 4.4 s flag-on. Database time inside that PUT was 640–892 ms flag-off and **20–22 ms** flag-on. The catalog-less pins-only PUT (one sample) was 1.9 s end to end. GET p50 was 1.6 s flag-off and 1.2 s flag-on; both responses were 35,768,747 bytes.

## Reproduce

```sh
node --test tests/workspace-pins-only.test.js
node --test tests/performance-pins-276-parity.test.js

# Disposable PG 5556 (isolated stack). Do not export the pins-only flag on the parent.
set -a && source /path/to/isolated-accept-stack.env && set +a
export GL_DB_PORT=5556
export GL_DROP_DURABLE_CATALOG_MIRROR=false
unset GL_WORKSPACE_PINS_ONLY
node --test --test-concurrency=1 tests/integration/workspace-pins-only-flag.test.js
node --max-old-space-size=8192 scripts/bench-workspace-pins-only-disposable.mjs
```

## Non-goals (this PR)

- Do not set `GL_WORKSPACE_PINS_ONLY` or `GL_DROP_DURABLE_CATALOG_MIRROR` on tw5126 / live 5545.
- Do not stack the two flags. Boot refuses when both are `true`.
- No operator migration and no accept-stack enablement.
