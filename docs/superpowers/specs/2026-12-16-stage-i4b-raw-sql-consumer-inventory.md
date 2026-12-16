# Stage I4b — Raw-SQL / maintenance workspace consumer inventory

**Status:** fresh inventory at cumulative main post-#113 (`643ff9d`) + I4b expand gate wiring.  
**Supersedes for pins awareness:** I0 `2026-12-15-catalog-mirror-dependency-inventory.md` group G (that inventory predates I3b–I4a).  
**Durable blob:** `workspaces.state` (not `personal_workspaces`). Normalized twin: `personal_garages.catalog_cache` + `legacy_payload`.

**Shared helper:** `expandDurableWorkspaceState` (`src/expand-durable-workspace.js`) = `expandCatalogMirror` then `hydrateWorkspaceReferences`.  
**PG binding:** `expandDurableWorkspaceFromClient` (`server/expand-durable-workspace.mjs`) via verified `loadPerformanceCatalogRelease`.  
**Write-back:** `projectDurableWorkspacePersistence` keeps pins-only storage shape (no accidental embedded conversion).  
**Conversion refuse:** `assertNotPinsOnlyConversion` for tools that intentionally rewrite catalogViews.

Legend: **R** read, **W** write. Risk **high** = assumed embedded `state.catalog` / `catalogViews` without expand (empty on pins-v1).

## Expand APIs

| Symbol | Export | Notes |
|---|---|---|
| `expandDurableWorkspaceState(state, loadRelease)` | yes (`src/`) | Shared gate for tools + server |
| `expandDurableWorkspaceFromClient(client, state)` | yes (`server/`) | Tools / `/dev` / backfill |
| `expandPersonalWorkspaceState` | private in `personal-store` | Now delegates to shared helper |
| `expandPinsV1` / `hydrateWorkspaceReferences` / `expandCatalogMirror` | yes | Building blocks; do not use alone for raw SQL |

## Wired in I4b (must expand before catalog use)

| Path | R/W | Action taken |
|---|---|---|
| `server/local.mjs` `GET /dev/workspace/:id` | R | Expand before `annotateWorkspaceRead`; pin errors → 4xx |
| `server/personal-store.mjs` `backfillWorkspace` | R→W normalized | Expand before `planNormalizedWrite` / upsert |
| `server/personal-store.mjs` `readPersonalState` | R | Already expanded (shared helper) |
| `scripts/extended-performance-coverage-audit.mjs` | R | Expand (5556 / fdd44f8b default) |
| `scripts/standard-guidance-coverage-audit.mjs` | R | Expand |
| `tools/venom-f5-a9-star5-nitro-overlay-dry-run.mjs` | R | Expand |
| `tools/pr30_tracker_speed_audit.mjs` | R (`--from-pg`) | Expand |
| `tools/pr31_configuration_acceptance.mjs` | R | Expand |
| `tools/evo-personal-reconciliation-audit.mjs` | R | Expand before catalog; refuse global fallback on pins |
| `tools/inject_catalog_views_276.mjs` | R/W | Expand + refuse pins-only conversion |
| `tools/accept_stock_confirm_276.mjs` | R/W | Expand + project persistence |
| `tools/accept_gold_max_confirm_276.mjs` | R/W | Expand + project persistence |
| `tools/accept_no_eip_confirm_276.mjs` | R/W | Expand + project persistence |
| `tools/accept_selected_profile_confirm_276.mjs` | R/W | Expand + project persistence |
| `tools/apply_asec_focus_candidates_276.mjs` | R/W | Expand + project persistence |
| `tools/correct_stock_acceptance_provenance_276.mjs` | R/W | Expand + project persistence |
| `tools/accept_manual_config_workspace_copy_276.mjs` | R/W | Expand source; project on copy write |

## Left alone (catalog-agnostic or already safe)

| Path | Why |
|---|---|
| Account `GET /workspace`, `/workspace/export` | Via `readPersonalState` |
| `server/workspace-claim.mjs` | Cars / whole-row hash only |
| `tools/evo-enrichment-preview.mjs` | Cars / EVO only |
| `tools/evo-release-recovery.mjs` | EVO pointers + whole-row md5 |
| `scripts/gl-evo-backup.sh` / `gl_workspace_fingerprints` | Physical dump / md5 freeze |
| `src/model.js` `ingest` | Fail-closed without catalog; portable restore is I4a |
| File-only audits (`audit-post77-*`, etc.) | Safe on expanded `/workspace/export`; raw pins dump still empty |
| Constructed snapshot seeders (`reconcile_populate_276`, etc.) | Build embedded trees; disposable overwrite risk only |

## Acceptance mapping

| Stored format | Expected behavior |
|---|---|
| Legacy full workspace | Pass-through |
| Mirror-deduplicated | Reconstruct merged catalog |
| Pins-v1 | Hydrate verified pinned releases |
| Missing / invalid pin | Explicit `WorkspacePinsError` |
| Unsupported `workspace_storage` | Reject |
| Read-only audit | Expand in memory only; no revision bump |
| Backup tooling | Raw dump unchanged; recoverability via pins + payloads |
| Protected owner | No unauthorized conversion; writers project pins-only |

## Freezes (unchanged by I4b)

Deployed `7f94e20`, operator PG 5556 pre-008, workspace revision 78, EVO 42/43, both storage flags inactive, no redeploy / migration / registration / publication / activation / attestation / personal conversion / I4c.
