# EVO catalog publication architecture (Stage B investigation)

**Date:** 2026-12-13  
**Cumulative main after #64:** `1c8edb071eedfd3785f066e140295c4dc0b75dba`  
**Status:** architecture only — **no active EVO reference publication or personal enrichment apply**

## Preference

Prefer **separately versioned catalog releases** over embedding the full normalized EVO payload in personal workspace JSON.

Existing storage already supports this shape:

| Object | Role today |
|---|---|
| `catalog_releases(provider, version, source_url, sha256)` | Release identity |
| `cars` / `car_versions` | Per-car published fields + `raw` jsonb |
| `evo_parts(release_id, car_id, part_id, category, …)` | Component rows (legacy category CHECK) |
| Personal workspace `state` jsonb | Player configuration only |
| `configuration_revisions.evo_parts` | Legacy personal evoParts jsonb (empty today) |

`tools/catalog.mjs --publish` already inserts `catalog_releases` + optional `evo_parts` rows when present on normalized car docs.

## Proposed EVO reference release model

1. **Reference release identity**  
   - Dedicated provider ids, e.g. `asec-evo` / `a9garage-evo` (or one `evo-reference` envelope with per-vehicle source bundles).  
   - `version` = acquisition stamp / content hash.  
   - `sha256` of the normalized document bytes.  
   - Do **not** set `redistribution_authorized` without separate attestation.

2. **Version selection**  
   - Personal `reference_selection` stores `{provider, release_id, version, car_id, mode}` only.  
   - Runtime resolves the bundle from the catalog release — not from a copy inside the workspace.

3. **Component identity compatibility**  
   - Scoped ids: `provider:category:sourcePartId`.  
   - Equipped selections validate against the selected release’s part list.  
   - Incompatible catalog updates → withhold calculation with `incompatible_reference_version` / missing_ref (already modeled in Stage B evaluator).

4. **Personal configuration linkage**  
   - `garageledger-evo-configuration-1` holds selection + ownership + equipped + active mode.  
   - Preserves `raw.evo` / legacy `evoParts` / cohort `evo_supported` untouched.  
   - Does not duplicate stock/archetype/effect trees into personal state.

5. **Catalog rollback**  
   - Keep prior `catalog_releases` rows.  
   - Point runtime “current EVO reference” pointer (policy/config) back to the previous release id.  
   - Personal selections that name an older `release_id`/`version` continue to resolve if the row is retained.

6. **Missing-reference behavior**  
   - No release / no bundle / gated A9-only → evaluator `unavailable` with explicit reason.  
   - UI (Stage C) must not invent Standard gold-max as EVO tuned.

7. **Storage / startup performance**  
   - Normalized EVO document ~2.3 MB off-repo today; publishing into `evo_parts` is row-oriented and loadable per car.  
   - Avoid loading all EVO JSON into every workspace hydrate.  
   - Lazy fetch by `car_id` + release id for Collection/editor paths.

8. **Reference updates without rewriting personal configuration**  
   - New release inserts new rows; personal `reference_selection.version` stays until the player explicitly migrates or accepts an update.  
   - Soft detection: compare stored version to latest; surface incompatibility without auto-switching providers (`merged_strict` never silently overridden).

## Explicitly not done in Stage B

- Active catalog publication of EVO references  
- Operator workspace mutation / personal enrichment apply  
- Switching the live catalog pointer  
- Editor / Collection Auto EVO output  
