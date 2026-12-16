# Stage H2 — multi-metric reference refresh preview

**Mode:** preview only. `wrote_workspace: false`, `apply_authorized: false`. No H3 apply,
acquisition, attestation, or publication. Rev 78 freezes untouched; no flags enabled.

Baseline: `90de26d` (#104). Metrics: `rank`, `top_speed_mph`, `acceleration`, `handling`,
`nitro` (star-profile stats) plus `cumulative_cost` (per-star upgrade reference). Blueprint
schedules and per-part cost rows are not previewed (not a single finite number per star).

## Two difference layers

| Layer | Compares | Field |
|---|---|---|
| Historical source delta | retained list dump ↔ live packed unpack | `historical_source_delta` / `historical_class` |
| Effective workspace delta | workspace `catalogViews.a9` (else `catalog`) ↔ retained and live | `effective_workspace_delta.status` / `class` |

Effective statuses: `already_applied` (workspace ≈ live, ≠ retained), `pending` (≈ retained),
`in_sync` (noise-level), `workspace_diverged` (matches neither → `genuine_conflict`),
`unknown` (no workspace catalog — never asserted applied).

## Venom F5 5★ nitro

Historical: retained 41.77 → live 41.09, owned 5★ → `configured_performance_change`.
Effective at rev 78: `catalogViews.a9` 5★ nitro = 41.09 (merged catalog nitro is `null`,
conflict-blocked, with A9 alternative 41.09) → `class: already_applied`, `material: false`.
It is still listed in `provider_conflicts` because ASEC stays at 41.77.

## Artifacts

| File | Workspace input | Notes |
|---|---|---|
| `rev78-reconstructed-multi-metric-preview.json` | reconstructed rev 78 catalog (see below) | full rows + both layers + resolver values |
| `rev78-slim-ownership-only-summary.json` | rev 78 slim unlocked export (cars only) | effective layer `unknown` for every row |

### Reconstructed rev 78 summary (303 rows)

| Aggregate | Count |
|---|---:|
| unique_affected_vehicles | 39 |
| changed_fields (non-noise source moves) | 266 |
| material_rows (excl. noise + already_applied) | 265 |
| newly_resolved_metrics | 130 (26 cars × 5 stats) |
| provider_conflicts (live ≠ ASEC) | 51 |
| already_applied | 1 (Venom F5 5★ nitro) |
| workspace-only divergence | 0 |

Effective classes: configured 13, reference_endpoint 66, target_only 14, newly_resolved 130,
genuine_conflict 42, noise 37, already_applied 1. Nitro rows = 71 (matches #104).

`resolvePerformanceSnapshot` current vs projected (projection = existing
`applyStarMetricOverlay` on an in-memory catalog slice): of 13 configured rows only
`vanda-electrics-dendrobium` 6★ nitro changes resolved performance (84.92 → unavailable:
the overlay opens an A9/ASEC conflict and the car has no selected provider). The other 12
resolve from bases that do not read that star endpoint, so displayed performance is unchanged.

**H3 apply guidance:** key off effective `class` / `material`, not `resolved_performance.changed`
alone — noise-level overlays can still flip the resolver when Prefer rematch opens a conflict.

## Reconstruction caveat

No full rev 78 state export exists locally. The reconstructed input is the Dec 14 read-only
export with the documented rev 77→78 Venom overlay (`VENOM_F5_A9_STAR5_NITRO_OVERLAY`,
see `../venom-f5-nitro-freshness/overlay-dry-run/`) re-applied in memory, and the active set
taken from the rev 78 slim export. One car (`automobili-pininfarina-battista`) is 6★ at rev 78
but 5★ in the base export; its row ownership reflects the base configuration. Workspace
endpoint preference (browser localStorage) was not supplied — pass
`--workspace-endpoint-pref=a9garage` to model Prefer A9Garage.

## Reproduce

```sh
node tools/a9-reference-refresh-preview.mjs \
  --retained-details=private/api_cars_details.json \
  --retained-lite=private/api_cars_lite.json \
  --live-details=/path/to/live-packed-details.json \
  --live-lite=/path/to/live-lite.json \
  --workspace-json=/path/to/rev78-state.json \
  --expected-revision=78 \
  --out=docs/superpowers/evidence/stage-h2-multi-metric-preview/rev78-reconstructed-multi-metric-preview.json
```

`concurrency_guard.ok` is false here (no independent `--actual-*` read); the preview is not a
clean-working-copy proof.
