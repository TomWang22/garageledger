# Stage I4c — disposable 276-car pins parity and size bench

**Mode:** measurement only. `GL_WORKSPACE_PINS_ONLY` is unset. `GL_DROP_DURABLE_CATALOG_MIRROR` stayed `false`. No tw5126 / `fdd44f8b` / port 5545 / 5544.

Artifact: `disposable-bench.json`.

**Provenance:** the bench process reported `head` `463f7f0` (post-#114) because it ran in this working tree before the commit that adds the fixture, gate, and bench. Those files are what it executed. Re-run on the PR tip if the numbers need to be pinned to that SHA.

## What was measured

Synthetic 276 unlocked cars. 275 use `venomProviderRow` arithmetic (ASEC nitro 41.77 vs A9 41.09, rank shifted by car index). One car is the shared Shelby EVO fixture with Cast Iron equipped. Representations:

| Arm | Durable shape |
|---|---|
| legacy | Embedded `catalog` + `catalogViews`, no pins |
| dual-write | `pins-v1` plus the same embedded trees |
| pins-only | `pins-v1` and pins, no embedded trees |

Pins-only is a storage shape written with `savePersonalState`. The I5 flag stays off.

## Calculation parity (hard gate)

`calculation_parity.ok` is **true**: **276/276** unlocked cars match across legacy embedded trees and `expand(pins)`.

Checked for every car: `calculateReferenceRank` (merged, ASEC, A9), `resolvePerformanceSnapshot`, `performanceGuidance` (including provenance), investment / upgrade-cost paths, `buildExportVehicle`, and `sortCollectionCars` order for `garage_rank` and `gold_max_rank`.

275 merged reference ranks are `calculated`. Shelby’s reference rank is withheld on both sides (`evo_unsupported`). Its EVO path is the snapshot: configuration `evo`, provider `asec`, ground provenance `evo_tuned_calculated`, ground **303.2 km/h**. Sort order matches on both keys. Disposable PG GET catalogs for the three arms were equal (`get_catalogs_equal: true`).

## Size classes (do not conflate)

In-process client UTF-8 (`JSON.stringify`). Dual-write adds 352 bytes of pins to the legacy row; both round to 21.51 MiB.

| Class | Legacy | Dual-write | Pins-only |
|---|---:|---:|---:|
| Serialized durable `workspaces.state` | 22,550,629 (21.51 MiB) | 22,550,981 (21.51 MiB) | 148,927 (0.14 MiB) |
| HTTP GET `/workspace` (expanded) | 22,550,761 | 36,781,807 | 36,781,807 |
| Backup/export JSON | 22,550,801 | 36,781,847 | 36,781,847 |
| Expanded browser cache vs 2 MiB | over budget | over budget | over budget |
| Durable-row browser cache vs 2 MiB | over budget | over budget | **fits** (cached) |
| Server heap, parsed durable row | 35.86 MiB | 35.86 MiB | 0.21 MiB |
| Server heap after expand | 22.28 MiB | 41.38 MiB | 41.36 MiB |
| Client heap after GET hydrate | 35.88 MiB | 55.91 MiB | 55.91 MiB |

Document GET stays expanded for every arm. Pins expand also attaches `performance_release_trees` (~14.2 MiB), so a pins GET/export is larger than legacy until a thin GET exists. That wire size is not the durable row.

Postgres 5556 (`gl_account_test_*`, migrations 006–008 applied in-schema), TOAST on `workspaces.state`:

| | Legacy | Dual-write | Pins-only |
|---|---:|---:|---:|
| `octet_length(state::text)` | 23,721,011 (22.62 MiB) | 23,721,375 (22.62 MiB) | 169,444 (0.16 MiB) |
| `pg_column_size` (TOAST) | 3,369,035 (3.21 MiB) | 3,369,306 (3.21 MiB) | 8,696 (0.01 MiB) |
| Row has `catalog` | yes | yes | **no** |

`text_bytes` is Postgres jsonb text (spaces after `:` and `,`), so it is larger than the client UTF-8 stringify. Shared release payloads (not part of the workspace row): ASEC 7.62 MiB text / 0.94 MiB TOAST, A9 7.63 MiB text / 0.94 MiB TOAST.

PG GET response bytes were 21,537,711 (legacy) and 35,768,747 (dual-write and pins-only). Same expand behavior as the in-process GET; the byte counts differ because registered release ids are the database bigints, not the fixture ids `910001` / `910002`.

## Latency (separate from size)

In-process `savePersonalState` on a fake pool, p50: legacy 358 ms (embedded-tree fingerprint), dual-write 1,316 ms, pins-only 1,197 ms. The pins arms spend that time in release sha verify (`resolve_ms`), not in mirror compaction (`catalog_mirror: disabled`).

Server expand p50: legacy 382 ms, dual-write 674 ms, pins-only 536 ms. Client hydrate of the expanded GET: legacy 238 ms, dual-write 395 ms, pins-only 399 ms.

On PG, legacy and dual-write full PUT p50 were 3.9 s and 5.3 s. Pins-only was saved with `savePersonalState` (p50 1.8 s), not HTTP PUT: ingest still requires `catalog` while the pins-only flag is off.

## Reproduce

```sh
node --test tests/performance-pins-276-parity.test.js

# Disposable PG 5556 (isolated stack). Do not export the pins-only flag.
set -a && source /path/to/isolated-accept-stack.env && set +a
export GL_DROP_DURABLE_CATALOG_MIRROR=false
unset GL_WORKSPACE_PINS_ONLY
node --max-old-space-size=8192 scripts/bench-performance-pins-disposable.mjs
```

## Non-goals (this PR)

- Do not set `GL_WORKSPACE_PINS_ONLY` or `GL_DROP_DURABLE_CATALOG_MIRROR` on tw5126 / live 5545.
- No operator conversion, no thin GET, no I5 pins-only save flag.
