# Stage I0 — Catalog mirror dependency inventory

**Status:** inventory + Stage I1 flag (inactive by default). **No migration. No cutover. No production activation.**
**Baseline:** `origin/main` @ `1375718` (post H1/H2; planning baseline was `90de26d`). **Design parent:** `2026-12-15-catalog-storage-separation-design.md` (Option A first cut, Option D end-state).
**Method:** `rg` over `src/`, `server/`, `tools/`, `scripts/`, `tests/`, `e2e/` for `state.catalog`, `catalogViews`, `catalog_cache`, `selectCatalog`, `__catalogViews`, `reference_fingerprint` / `referenceFingerprint`, `fingerprintWorkspaceReferences`, `mergePreservedReferences`, `omit_unchanged_references`, `annotateWorkspaceRead`, `FROM workspaces` / `UPDATE workspaces`. False positives (e.g. `snapshot.catalog.releases` in the EVO recovery snapshot) are listed once and excluded.

Legend: **R** reads, **W** writes, **R/W** both. "Raw row" means `workspaces.state` read via SQL without going through `readPersonalState`.

## Where copies of the reference data live today

| Location | Fields | Shape | Notes |
|---|---|---|---|
| `workspaces.state` (JSONB) | `catalog`, `catalogViews.{merged,asec,a9}` | Full | ~34.6 MiB at rev 78; `catalog` ≈ `catalogViews.merged` (~10 MiB duplicate) |
| `personal_garages.catalog_cache` | = `catalog` | Full | Written in `dual` / `normalized` store modes (default `dual`) |
| `personal_garages.legacy_payload.catalogViews` | = `catalogViews` | Full | Same dual-write |
| Browser `localStorage[storageKey]` | Entire working copy | Expanded | 2 MiB budget; a 34 MiB workspace writes the `skipped_over_budget` sentinel instead |
| Browser RAM | `state`, `lastDurableState` (`structuredClone`) | Expanded | Two full copies per tab after hydrate/save |
| Backup JSON / `/workspace/export` | Entire state | Expanded | Portable restore input for `ingest` |
| `catalog_releases` + `evo_reference_pointers` | EVO catalogs only | Immutable releases | Precedent for Option D; not embedded in workspaces |

## A. Server persistence

| File | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `server/personal-store.mjs` `savePersonalState` | W | `workspaces.state` (whole) | Tier A write path. Omit-save merges the locked row's references via `mergePreservedReferences`. **I1:** expands incoming, fingerprints the expanded state, then (flag + non-protected owner) runs `compactCatalogMirror` before `INSERT … ON CONFLICT`. Reports `catalogMirror` outcome + `profile.catalog_mirror(_ms)` |
| `server/personal-store.mjs` `readPersonalState` | R | `workspaces.state` (jsonb/dual), normalized dump (normalized) | **I1:** `expandCatalogMirror` on both the JSONB and "JSONB ahead of projection" paths, so every server consumer sees the legacy shape |
| `server/personal-store.mjs` `planNormalizedWrite` / `upsertNormalizedGarage` | W | `personal_garages.catalog_cache`, `legacy_payload.catalogViews` | **I1:** flag stores `catalog_cache = {}` + `legacy_payload.catalogMirror` marker only when `catalog` equals `catalogViews.merged`; checksum still over the expanded doc |
| `server/personal-store.mjs` `exportGarageledgerState` / `loadNormalizedDump` | R | `catalog_cache`, `legacy_payload.catalogViews` | Rebuilds garageledger-1. **I1:** marker present ⇒ drop `catalog`, let `ingest` expand from `catalogViews.merged` |
| `server/personal-store.mjs` `backfillWorkspace` | R raw row → W normalized | whole state | Called by `tools/workspace_backfill.mjs`; does **not** pass the flag (projection keeps the mirror). Raw row read is expanded by `ingest` inside `planNormalizedWrite` |
| `server/personal-store.mjs` `exportParityReport` | R | cars only | Catalog-agnostic |
| `server/local.mjs` `GET /workspace`, `GET /workspace/export` | R | via `readPersonalState` + `annotateWorkspaceRead` | Wire shape stays expanded (HTTP size unchanged under the flag) |
| `server/local.mjs` `PUT /workspace` | W | via `savePersonalState` | Full saves validated with `ingest`. **I1:** resolves `GL_DROP_DURABLE_CATALOG_MIRROR` once at boot; logs `catalogMirror=keep|drop` |
| `server/local.mjs` `/dev/workspace/:id` GET/PUT | R/W raw row | whole state | Named `validation-rc1*` / `personal-garage*` workspaces. **I1:** never compacts; GET expands via `annotateWorkspaceRead`; omit-PUT expands the stored row inside `mergePreservedReferences` |
| `server/local.mjs` `POST /workspace/migration-preview` | R | cars | `previewGuestAccountMigration` reads cars only |
| `server/workspace-claim.mjs` | R/W raw row | whole state | Moves the row between owner keys; `stateFingerprint` is a whole-state hash compared before/after the same raw row (shape-agnostic). `claimCounts` reads cars |
| `server/guest-migration.mjs` | R | cars | Catalog-agnostic |
| `server/evo-catalog-store.mjs` | R | `catalog_releases`, `evo_reference_pointers` | Separate tables; Option D precedent |

## B. Reference fingerprint and Tier A save path

| File | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `src/workspace-reference-fingerprint.js` `referenceMaterial` / `fingerprintWorkspaceReferences` | R | `catalog`, `catalogViews` | SHA-256 of `stableStringify({catalog, catalogViews})`. **I1:** hashes the expanded shape, so a compact row and its full twin share one fingerprint; snapshots without the marker hash byte-identically to `main` (unit-tested against an independent hash) |
| `…` `mergePreservedReferences` | R stored / W merged | `catalog`, `catalogViews` | **I1:** expands the stored row first; an unrecoverable marker becomes `FULL_SAVE_REQUIRED` (409) so the client retries with a full snapshot; incoming `catalogMirror` keys are dropped |
| `…` `buildWorkspacePutBody` | W (PUT body) | strips `catalog` + `catalogViews` on omit | Client-only; unchanged by the server flag |
| `…` `annotateWorkspaceRead` | R | whole state | **I1:** expands before reply; `reference_fingerprint` computed on the expanded state |
| `src/workspace-postgres.js` `putWorkspaceSnapshot` | W | PUT body | Retries full on `REFERENCE_FINGERPRINT_MISMATCH` / `FULL_SAVE_REQUIRED` |
| `src/use-durable-workspace-save.js` | W | passes `acknowledgedReferenceFingerprint` | Custom Build durable save (omit-capable) |
| `src/use-workspace-persistence.js` | R | `reference_fingerprint` from GET/PUT | `readReferenceFingerprint`, `acknowledgePostgresSave`, `referenceMutationReadiness` |
| `src/DatabasePanel.jsx` | R/W | whole state | Settings "Save" is always a **full** PUT; Inspect compares `remoteState` with `stableStringify` |
| `src/workspace-concurrency-guards.js` | R | fingerprint strings, revision, tab count, cache sentinel | Compares strings only; unaffected as long as the fingerprint is canonical |
| `src/saved-build-resolution.js` `catalogFingerprint(reference)` | R | one policy-selected reference row | Per-row memo key, not the workspace fingerprint; unaffected (rows are identical) |

## C. Hydrate, browser cache, multi-tab

| File | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `src/workspace-browser-cache.js` `cacheWorkspaceLocally` | W localStorage | whole working copy | Client caches the **expanded** state; flag does not change the encoded cache size. Over budget ⇒ sentinel |
| `src/use-workspace-persistence.js` `readCachedState` | R localStorage | whole state → `ingest` | Sentinel ⇒ empty; compact payloads would be expanded by `ingest` |
| `…` `runHydrate` | R GET | whole state → `ingest` → cache | `localDiffers` compares whole states via `stableStringify`; server already expanded |
| `…` `retainDurable` | RAM | `structuredClone(state)` | Second full in-memory copy (relevant to RAM, not to Option A) |
| `…` `onDbStatus` | R | `stableStringify(remoteState)` vs working copy | Full-state compare |
| Multi-tab | — | — | No `storage` event / `BroadcastChannel` sync. Safety = revision 409 + fingerprint guards + `skipped_over_budget` sentinel (never proof of a clean tab) |

## D. Backup, restore, import, export

| File | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `src/model.js` `ingest` | R | requires `catalog` object for `garageledger-1` | Single validation choke point for restore, import, hydrate, server PUT validation. **I1:** `expandCatalogMirror(doc)` first; returns a JSON clone (separate `catalog` / `merged` copies, like today) |
| `src/model.js` `empty()` | W | `catalog: {}` | Default shape |
| `src/main.jsx` `download` | R | whole working copy | "Backup JSON" = expanded working copy |
| `src/DatabasePanel.jsx` | R | `/workspace/export` → `d.state`; "Back up browser copy" | Exports stay expanded |
| `src/SettingsPage.jsx` `restore` | R | snapshot → `ingest` → `commit` | Restore path |
| `src/ImportReview.jsx` / `src/onboarding.js` | R | backup import → `ingest` | `path: 'backup'` for garageledger-1 |
| `src/GarageExportDialog.jsx` / `src/garage-export.js` | R | policy-selected catalog per car | Analysis export, not a backup |
| `src/workspace-copy.js` | R/W | whole state (clone) | Named-workspace copy preview/apply |

## E. Resolvers and UI readers

| File | R/W | Fields | Notes |
|---|---|---|---|
| `src/catalog-policy.js` `selectCatalog` | R | `defaultCatalog`, `catalogViews.{merged,asec,a9}` | `merged_strict` ⇒ `defaultCatalog || catalogViews.merged`. Legacy `catalog` **wins** today, so drift between them is user-visible; rebuilding `catalog` from `merged` is safe only when they are equal (I1 checks this) |
| `src/catalog-policy.js` `buildCatalogViews` | W (construct) | `{merged, asec, a9}` | Import-time builder |
| `src/main.jsx` | R | `state.catalog`, `state.catalogViews` | `calcCatalog = selectCatalog(...)`; bulk edit reads `state.catalog[id].release_id` directly |
| `src/resolved-performance.js` `providerCatalogRow` / `performanceGuidance` | R | `catalogViews.asec/a9/a9garage`, falls back to `catalog`; `catalog.__catalogViews` hint | Standard guidance; unaffected |
| `src/VehicleDetailsPanel.jsx`, `src/CollectionPage.jsx`, `src/Workspaces.jsx` | R | `state.catalogViews`; `Sources` reads `catalog` | Policy selector disables views that are absent |
| `src/ImportReview.jsx` | R | `state.catalog` (EVO review, Sources) | Legacy catalog, not policy-selected |
| `src/CompareWorkspace.jsx`, `src/OverviewDashboard.jsx`, `src/overview-dashboard.js`, `src/RefreshCandidatesDialog.jsx`, `src/refresh-candidates.js`, `src/batch-config.js`, `src/quick-config.js`, `src/Onboarding.jsx`, `src/collection-*.js`, `src/evo-*.js`, `src/saved-build-resolution.js` | R | policy-selected map (parameter); `batch-config` / `quick-config` / `refresh-candidates` fall back to `next.catalog` | Downstream of `selectCatalog`; unaffected while hydrate is expanded |

## F. In-app writers of reference data

| File | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `src/SettingsPage.jsx` `mergeCatalog` | W | `state.catalog` only | Creates drift (`catalog` ≠ `merged`). I1 outcome `mirror_differs`: the mirror is kept, nothing lost |
| `src/catalog-blueprint-refresh.js` `refreshCatalogBlueprints` | R/W | `catalog` (merged overlay) + all views | Requires `state.catalog`; hydrate keeps it present |
| `src/reference-star-metric-overlay.js` | R/W | `catalogViews.a9/a9garage/merged`, aligns `catalog[carId]` if present | Keeps mirror equal ⇒ stays compactable |

## G. Tools and scripts (operator / acceptance)

| File(s) | R/W | Fields | Notes / Option A impact |
|---|---|---|---|
| `tools/accept_gold_max_confirm_276.mjs`, `accept_no_eip_confirm_276.mjs`, `accept_selected_profile_confirm_276.mjs`, `accept_stock_confirm_276.mjs`, `apply_asec_focus_candidates_276.mjs`, `correct_stock_acceptance_provenance_276.mjs`, `accept_manual_config_workspace_copy_276.mjs` | R/W raw row | `selectCatalog(state.catalog, state.catalogViews, …)`; `UPDATE workspaces` | `validation-rc1-276` only. On a compacted row `merged_strict` falls back to `views.merged` (correct) and writes would carry the marker through. Flag never targets these rows |
| `tools/inject_catalog_views_276.mjs` | R/W raw row | sets `catalogViews.merged = state.catalog` | **Would break on a compacted row** (no `catalog`). **Blocking:** wrap with `expandCatalogMirror` before any non-disposable enablement |
| `tools/pr30_tracker_speed_audit.mjs`, `tools/pr31_configuration_acceptance.mjs`, `tools/venom-f5-a9-star5-nitro-overlay-dry-run.mjs`, `scripts/extended-performance-coverage-audit.mjs`, `scripts/standard-guidance-coverage-audit.mjs` | R raw row | `state.catalog`, `state.catalogViews` | Read-only. Raw SQL bypasses `readPersonalState` expansion: on a compacted row `state.catalog` is absent. **Blocking:** route through `expandCatalogMirror` before enabling beyond disposable accounts |
| `tools/evo-personal-reconciliation-audit.mjs` | R raw row | `state.catalog`, falls back to PG `catalog_releases` | Fallback masks a compacted row. **Blocking:** wrap with expand before non-disposable enablement |
| `tools/evo-release-recovery.mjs` | R raw row | `md5(state::text)` | Whole-row hash **changes** when a row is compacted (expected; it is a recovery diff, not a reference fingerprint) |
| `tools/audit-cross-star-eip-coverage.mjs`, `audit-post77-editor-coverage.mjs`, `audit-published-endpoint-coverage.mjs` | R export file | `state.catalog || {}` | Read `/workspace/export` JSON (expanded) ⇒ unaffected |
| `tools/hci_refresh_candidates_isolated.mjs` | R/W via API | asserts `catalog` / `catalogViews` unchanged | API is expanded ⇒ unaffected |
| `tools/reconcile_populate_276.mjs`, `validation_campaign_rc1.mjs`, `seed_demo_workspace.mjs`, `coverage_audit.mjs`, `operator_acceptance_v093.mjs`, `batch_audit.mjs`, `audit_profiles.mjs`, `merge_audit.mjs`, `refresh_catalog_blueprints.mjs`, `evo-restore-rehearsal-seed.mjs` | W (construct) | build `state.catalog` (+ views) in memory or files | Produce expanded legacy shape |
| `tools/workspace_backfill.mjs` | R raw row → W normalized | via `backfillWorkspace` | Projection keeps the mirror (no flag) |
| `scripts/bench-workspace-save-tiera.mjs` | R/W via API (5556) | asserts GET/export carry `catalog` + `catalogViews` | Unaffected |
| `scripts/bench-catalog-mirror-disposable.mjs` | R/W (fake pool + 5556) | Stage I1 bench | New; disposable only |
| False positives | — | — | `scripts/gl-evo-restore-rehearsal.sh` (`snapshot.catalog.releases` = EVO recovery snapshot), `tools/a9_full_rank_reconciliation_audit.mjs` (`neither_catalog` counter), `tools/evo-research/recorded-upstream.test.js` (`item.catalog` EVO fixture) |

## H. Tests

| File(s) | Covers |
|---|---|
| `tests/workspace-reference-fingerprint.test.js` | Fingerprint stability, omit/merge, export shape (unchanged; still green) |
| `tests/catalog-mirror.test.js` (new) | Flag default/protected owners, compact/expand, fingerprint parity, omit-merge on compact rows, GET/export expansion, `ingest` hydrate, `savePersonalState` flag off/on/protected/drift/rollback, normalized projection |
| `tests/integration/catalog-mirror-flag.test.js` (new, PG 5556) | Durable row lacks `catalog` with flag on; GET/export legacy; omit-save; restore; rollback (flag off) re-materializes |
| `tests/workspace-postgres.test.js`, `tests/personal-store.test.js`, `tests/catalog-policy.test.js`, `tests/catalog-blueprint-refresh.test.js`, `tests/reference-star-metric-overlay.test.js`, `tests/standard-*.test.js`, `tests/integration/workspace-reference-save.test.js`, `tests/integration/personal-persistence.test.js` | Existing consumers; unchanged and green |
| `e2e/*.spec.js` (~27 specs) | Seed `state.catalog` / `catalogViews` fixtures and load through the API or `ingest`; expanded shape ⇒ unaffected |

## Option A (I1) — what the flag changes and what it does not

- **Changes (flag on, non-protected owner only):** the durable `workspaces.state` row and the `personal_garages` projection omit the `catalog` copy when it is structurally equal to `catalogViews.merged`, storing `catalogMirror: {omitted: 'catalog', source: 'catalogViews.merged', version: 1}` instead.
- **Does not change:** HTTP GET/export bodies (re-expanded), client PUT bodies, browser cache contents, client RAM, fingerprints, or any resolver input.
- **Always on (flag-independent):** expansion in `ingest`, `readPersonalState`, `annotateWorkspaceRead`, `mergePreservedReferences`, `exportGarageledgerState`. This is what makes the flag reversible: turn it off and the next save re-materializes the mirror.
- **Guards:** flag defaults off; only the exact string `"true"` enables it; owner keys matching `fdd44f8b` or `tw5126` are refused in `catalogMirrorCompactionAllowed` regardless of the flag. Drifted mirrors are never dropped.
- **Blocking prerequisites for any non-disposable / operational enablement (out of scope for I1):**
  1. Wrap every raw-SQL consumer in group G with `expandCatalogMirror` (or route through `readPersonalState`) so compacted rows never surface as missing `catalog`.
  2. Add an HTTP-level protected-owner refusal assertion (flag on + owner matching `tw5126` / `fdd44f8b` keeps durable `catalog`). Unit coverage exists today via `savePersonalState`; true session HTTP needs a seeded protected account id and is tracked here until then.
  3. Decide whether `/dev/workspace` writes should honour the flag; re-run the Tier A bench on a disposable schema once I3/I4 land.

## Appendix — Option D refinement (design only, no code)

Option D extends the existing `catalog_releases` / pointer pattern from EVO to the performance catalogs and removes embedded reference trees from personal rows. This appendix tightens the parts the parent design left open.

**1. Immutable release IDs + verified content fingerprints (borrowing from Option C).**
A release row is `(release_id, provider, kind='performance', version, content_sha256, canonical_bytes, created_at)`. `release_id` is a human-readable label; `content_sha256` is the identity. Hashing uses the same canonical `stableStringify` as `workspace-reference-fingerprint.js`, so a pinned release and an embedded tree for the same content produce the same digest. Readers verify `sha256(body) === content_sha256` on load and refuse mismatches (same fail-closed rule as EVO `sha256_verified`). Publishing an identical tree twice is a no-op upsert keyed by hash.

**2. Workspace pins and personal overlays.**
`state.reference_pins = {asec: {release_id, sha256}, a9: {release_id, sha256}, merged_policy: {id, version}}`. `merged` is derived (`mergeReferences` over the pinned provider releases + policy), not stored, unless the derivation is too slow, in which case it becomes its own release keyed by `(asec_sha, a9_sha, policy_version)`. Manual corrections (e.g. the Venom F5 star-5 nitro overlay, catalog-only `mergeCatalog` rows) live in `state.catalog_overlays[carId] = {patch, provenance, base_sha256}`. `base_sha256` pins the row an overlay was authored against so a later release can flag overlays as stale instead of silently re-applying them.

**3. Fingerprint continuity.**
The workspace reference fingerprint becomes `sha256(stableStringify({pins, overlays}))`. During dual-read, the server also computes the legacy fingerprint over the expanded tree and returns whichever the client acknowledged, so Tier A omit-saves stay valid across the cutover.

**4. Missing-release handling.**
If a pinned release is absent or fails verification: (a) GET returns `reference_status: 'missing_release'` with the pins and **no** fabricated catalog; resolvers render "reference unavailable" rather than empty stats; (b) saves of cars/meta still succeed (pins are carried through untouched); (c) repair is either re-importing the provider document (same hash ⇒ the release reappears) or an explicit operator re-pin to a newer release. Never auto-re-pin.

**5. Portable backups.**
Backup JSON stays self-contained: export expands pins into `catalog` + `catalogViews` (exactly what I1's expand path already does), and also writes `reference_pins` + `catalog_overlays`. Restore prefers pins when the target server has those hashes; otherwise it imports the embedded trees as releases (hash-verified) and pins them. Old backups without pins import as today and can be compacted on the next save.

**6. Account isolation.**
Releases are shared, read-only, and content-addressed; no account can mutate one. Everything per-account (pins, overlays, cars) stays in the RLS-protected `workspaces` / `personal_garages` rows keyed by `owner_key`. Overlay application happens after loading shared releases, so one account's correction can never leak into another's resolver. Publishing a release is an operator action, not a tenant write.

**7. Retention.**
A release is retained while any workspace pin, overlay `base_sha256`, EVO pointer, or sealed backup manifest references it. GC is mark-and-sweep over those references with a grace window (e.g. 90 days after the last reference disappears) and never runs on releases referenced by sealed RC backups. Because restore can re-create a release from an embedded backup tree, GC loses durability only for backups that were never exported with trees, so the export path must keep embedding them.

**8. Sequencing relative to I1.**
I1's marker + expand-on-read is the same mechanism D needs, at smaller scale. D generalizes `catalogMirror` to `reference_pins`, adds verification, and moves `catalogViews` out of the row. The I1 flag should be retired once D's dual-read lands, not stacked on top of it.
