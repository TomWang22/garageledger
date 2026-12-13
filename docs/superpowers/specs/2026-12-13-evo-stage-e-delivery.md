# Stage E delivery — versioned EVO catalog publication (#68)

**Stacked on:** `feat/pr67-evo-cross-workspace` (Stage D, `2407495`), cumulative main `d47f86f`  
**Branch:** `feat/pr68-evo-catalog-publication`  
**Architecture:** `2026-12-13-evo-catalog-publication-architecture.md`  
**Status:** Tooling, schema, loader and tests for review. **No live pointer activated. Nothing published to operator 5545. No enrichment apply, no tw5126 mutation, no RC2.**

## Scope shipped

| Piece | Location |
|---|---|
| Release model (pure) | `src/evo-catalog-release.js` |
| Storage: publish / activate / rollback / per-car load | `server/evo-catalog-store.mjs` |
| API: `GET /catalog/evo-reference[/:carId]` | `server/local.mjs` |
| Migration (additive) + guarded rollback | `db/006_evo_catalog_publication.sql`, `db/006_evo_catalog_publication_rollback.sql` |
| Publication CLI | `tools/evo-catalog-publish.mjs` |
| Lazy runtime loader | `src/evo-reference-index.js`, `src/use-evo-reference-rows.js` (wired in `main.jsx`, `CollectionPage.jsx`) |
| Withhold on pinned-release mismatch | `src/saved-build-resolution.js`, `src/evo-evaluate.js`, `src/evo-reasons.js` |

## Release identity

- One `catalog_releases` row per source provider per acquisition: providers **`asec-evo`** and **`a9garage-evo`**, `kind = 'evo_reference'`.
- `version` = the Stage A acquisition stamp (`acquired_at`, ISO-8601). This keeps `reference_selection.version` comparable with `bundle.acquisition.acquired_at`, which the Stage B evaluator already checks (`incompatible_reference_version`).
- `UNIQUE(provider, version)` (existing) — re-publishing the same acquisition is a no-op; the same version with different content is refused (`version_conflict`).
- Migration 006 adds a CHECK that `kind = 'evo_reference'` ⇔ provider ∈ {`asec-evo`, `a9garage-evo`}, so these provider ids cannot be published through the standard `tools/catalog.mjs` path and standard providers cannot masquerade as EVO.
- Loaded bundles carry their identity under `acquisition.release_id / release_provider / release_version / release_sha256`; the editor already stores `acquisition.release_id` into `reference_selection.release_id` when a provider is chosen.

## Fingerprint

- `sha256` = SHA-256 of the canonical (sorted-key) JSON of `{schema, reference_schema, provider, source_provider, acquired_at, vehicles}` for **that provider slice only**. An A9 change never alters the ASEC fingerprint.
- Publication reassembles every vehicle from the inserted rows inside the same transaction and recomputes the fingerprint; any mismatch aborts (`fingerprint_mismatch`) before COMMIT.
- Current private artifact (dry run, 2026-12-13): source document sha256 `db3793f5…9e42` (2,334,270 bytes); `asec-evo` `18081fb2…db30` (14 vehicles, 406 parts); `a9garage-evo` `e72cc13c…b241` (17 vehicles, 493 parts).

## Provenance (`catalog_releases.provenance` jsonb)

`schema`, `reference_schema`, `source_provider`, `acquired_at`, `authorized_source` (URL/pattern + units), `cache_policy`, `source_document {name, sha256, schema}` (basename only — no `$HOME` path), `redistribution_authorized: false`, `vehicle_count`, `part_count`, `car_ids`, `a9_only_car_ids`, `gated_car_ids`, `cross_source_split_car_ids`, fingerprint method, plus at publish time `sha256`, `published_by`, `published_at`, `reuse_attested: true`.

Publishing requires `--attest-reuse` (operator reuse attestation, mirroring `tools/catalog.mjs`). A document claiming `redistribution_authorized: true` is refused outright.

## Category CHECK resolution

The legacy `evo_parts.category` CHECK (`engine / transmission / nitro / nitro_gain / special_pack`) is **retained**. Migration 006 adds `evo_parts.source_category` (Stage A ids `engine / drivetrain / nitroSys / nitroGainSys / specialPack`) with a CHECK that the pair maps exactly 1:1 (`drivetrain→transmission`, `nitroSys→nitro`, `nitroGainSys→nitro_gain`, `specialPack→special_pack`), plus `position` to preserve source order. Part ids stay scoped: `provider:category:sourcePartId`.

## Storage layout

| Row | Content |
|---|---|
| `catalog_releases` | identity, sha256, kind, provenance |
| `cars` | `ON CONFLICT DO NOTHING` (never renames existing cars) |
| `car_versions` | `raw = {schema, kind, provider, vehicle}` (stock, archetypes, info, eligibility, acquisition, supported_metrics). `class / max_stars / stats / evo_supported` stay **NULL** — EVO publication never promotes cohort capability. |
| `evo_parts` | one row per component; `raw.part` is the full normalized part |

Reassembly is lossless: the opt-in private-artifact test compares all 17 vehicles × both providers byte-for-byte (after JSON round-trip) against the source document.

## Atomic publish

One transaction per CLI invocation (all requested providers): `pg_advisory_xact_lock('garageledger:evo-catalog-publication')` → idempotency/conflict check → batched inserts (`jsonb_to_recordset`) → in-transaction read-back fingerprint verification → COMMIT. Any failure rolls back everything (integration test: a valid v2 release plus a conflicting release in one call leaves zero new rows). **Publication never writes `evo_reference_pointers`.**

## Lookup and startup

- `GET /catalog/evo-reference` — release list + pointers (metadata only).
- `GET /catalog/evo-reference/:carId[?asec_release=ID][&a9garage_release=ID]` — one car's Stage A-shaped row: `bundles {asec, a9garage}`, `compatibility` (recomputed for the loaded pair), `splits`, `releases`, `unavailable`.
- Per provider: a pinned release id from the saved selection wins; otherwise the activated pointer; otherwise nothing. With no pointer (today's default) unpinned lookups return `row: null` — production behaviour is unchanged until an operator activates a release.
- Client: `useEvoReferenceRows` loads lazily, one request per EVO-cohort car (saved `evo_configuration` or historical `raw.evo`), deduped by pin set; `useEvoVehicleRow` loads the car open in Custom Build. Rows arrive asynchronously and bump an index revision that `calcCatalog` depends on, so Collection / Compare / Home / Analytics recompute. Injected Playwright fixtures (`window.__GL_EVO_REFERENCE_INDEX__`) still take precedence and skip the network.
- Pre-migration databases: `42P01/42703` → `{status: 'not_migrated', row: null}`; `/catalog` filters EVO providers by id so it works with or without 006.

## Payload impact

| Measure | Value |
|---|---|
| Private normalized document (pretty JSON) | 2.33 MB — stays off-repo, never loaded by the app |
| Release content (canonical JSON) | asec-evo 485 KB, a9garage-evo 576 KB |
| Per-car API response (both providers) | 31–77 KB, mean 64 KB; load ≤ 19 ms on 5556 |
| PG footprint (both releases) | `evo_parts` 1.56 MB, `car_versions` 0.10 MB |
| Personal workspace JSON | **+0 bytes** — only `reference_selection {provider, mode, release_id, version, car_id, …}` pointers |
| Publish wall time (CLI, both providers) | ~0.3 s |

## Account boundaries

Catalog tables are shared reference data (no RLS, as in 004). The EVO endpoints read only catalog tables and pointers, never workspaces or personal tables, and take no owner identity. Pins are supplied by the client from its own saved selection. Runtime role (`garageledger_app`) gets `SELECT` only on the pointer tables (006 + `tools/setup_app_role.mjs`); activation/rollback run as the owner role through the CLI.

## Missing-reference behaviour

| Situation | Result |
|---|---|
| No pointer, no pin | `row: null` → resolver `evo_reference_missing` (unchanged) |
| Pinned release id does not exist / belongs to the other provider | `unavailable[provider] = {release_id, reason: 'evo_reference_release_unavailable'}`, bundle null |
| Pinned release exists but lacks the car | `evo_reference_release_vehicle_missing` |
| Loaded bundle's `release_id` ≠ selection's `release_id` | resolver withholds `evo_reference_release_unavailable`; evaluator independently returns `incompatible_reference_release` (no `allow_version_drift` escape) |

Every case withholds the EVO Tuned result; nothing falls back to the pointer, another release, or the other provider, and gold-max is never substituted.

## Cross-version compatibility

- A selection pinned to release N keeps resolving release N even after the pointer moves to N+1 (integration-tested).
- Selections with `release_id: null` (Stage C/D fixtures, pre-Stage E saves) follow the pointer; the existing `version` vs `acquired_at` check still withholds with `incompatible_reference_version` if the acquisition changed.
- Equipped component ids are validated against the loaded release's parts by the evaluator (`missing_ref`), unchanged from Stage B.
- Moving a car to a newer release is an explicit player action (re-select provider in Custom Build), never automatic.
- ASEC and A9Garage releases are versioned independently; `compatibility` is recomputed for whichever pair is loaded, so `merged_strict` remains `incompatible` for the 7 incompatible cars and never fabricates a combined bundle.

## Gates preserved

- P1 / Porsche 911 RS 3.8 / Mercedes C11: published in `a9garage-evo` as retained catalogs (`gated_car_ids` in provenance), `eligibility.a9_only = true`; `resolveSelectedEvoReference` returns `a9_only_vehicle_policy_gated` and the evaluator `a9_only_eligibility_gated`.
- Cross-source split notes travel with every assembled row.

## Rollback and pinning (operator runbook)

Prior `catalog_releases` rows are retained. FKs on `evo_reference_pointers(release_id, provider)` and `(previous_release_id, provider)` block deleting the current or previous release and block cross-provider pointers.

```sh
# Inspect (read-only)
node tools/evo-catalog-publish.mjs                 # dry run: fingerprints, provenance, sizes; no DB
node tools/evo-catalog-publish.mjs --list          # releases + pointers on GL_DB_PORT (default 5556)

# Disposable publish (5556); add --schema=<isolated schema> to stay out of public
GL_DB_PORT=5556 node tools/evo-catalog-publish.mjs --publish --confirm-publish --attest-reuse

# Pin runtime "current" to a retained release (explicit; NOT done in this PR)
node tools/evo-catalog-publish.mjs --activate --provider=asec --release-id=<id> --confirm-activate

# Roll back to the previous release (or name one with --release-id)
node tools/evo-catalog-publish.mjs --rollback --provider=asec --confirm-activate
```

Guards: default action is a dry run with no DB connection; `--publish` needs `--confirm-publish` and `--attest-reuse`; `--activate/--rollback` need `--confirm-activate`; any port other than 5556 additionally needs `--operator-db`; 5544 is always refused. Each pointer move is recorded in `evo_reference_pointer_events` (actor, from, to, note). `db/006_…_rollback.sql` refuses while any EVO release exists.

## Tests

- `tests/evo-catalog-release.test.js` (15): provider slicing, deterministic/separate fingerprints, provenance, refusal cases, category mapping, lossless row round-trip, pair compatibility + `merged_strict`, A9-only gating, pins, CLI guard matrix, lazy loader (dedupe, re-pin replacement, stale removal, fixture precedence), resolver/evaluator withhold on release mismatch, calculable when pinned release matches.
- `tests/integration/evo-catalog-publication.test.js` (3, isolated schema on 5556, dropped after): atomic publish + idempotency + conflict rollback; activate → activate → rollback with event log; pinned v1 while v2 current; FK retention and cross-provider guards; missing/cross-provider/vehicle-missing pins withheld; CHECK constraints; `/catalog` excludes EVO releases; API routes (400/405, per-car payload size).
- `tests/integration/evo-catalog-private-reference.test.js` (opt-in `GL_EVO_REFERENCE_VERIFY=1`): CLI publish of the real private artifact into an isolated schema on 5556, all 17 vehicles lossless, compatibility statuses equal to the source document, migration idempotent, schema rollback guard; schema dropped. Skipped in CI.

## Not done (explicitly)

- No `evo_reference_pointers` row created anywhere outside disposable test schemas; live catalog pointer **not** activated.
- No publication to operator 5545 or Auction ETL 5544; 5556 public schema untouched (all runs used isolated schemas, verified dropped).
- No raw provider JSON or normalized payload committed; tests use synthetic Shelby fixtures.
- No tw5126 mutation, personal enrichment apply, `rank_validated` promotion, or RC2.
