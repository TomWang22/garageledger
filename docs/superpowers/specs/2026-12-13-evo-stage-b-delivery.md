# Stage B delivery — EVO configuration model + production evaluator (#65)

**Base (cumulative after #64):** `1c8edb071eedfd3785f066e140295c4dc0b75dba`  
**Branch:** `feat/pr65-evo-config-evaluator`  
**PR:** https://github.com/TomWang22/garageledger/pull/65  
**Head:** `b7f910137aa09b851703d22ca9fb4a5add7a17c6`  
**Status:** Stage B complete for review. **No editor/Collection EVO output. No personal enrichment apply. No merge yet.**

## Personal configuration schema

`garageledger-evo-configuration-1` (`src/evo-configuration.js`)

- `catalog_capability`, `historical_raw_evo`, `unlock`, `ownership`, `equipped`, `active_mode`, `reference_selection`, `incomplete`
- Legacy `raw.evo` / `evoParts` / `evo_supported` recorded under `legacy` only
- Scoped component ids: `provider:category:id`
- Stock ≠ unknown; unknown ownership ≠ unowned; no inference from flags/free text; no auto gold-max install

## Production evaluator interface

`evaluateProductionEvo({ referenceBundle, referenceSelection, standardParts, expectedGoldMaxParts, equipped, options })` →  
`{ status, reason, available, baseline, tuned, deltas, weight, archetype, metrics, provenance, naive, … }`

Core: `src/evo-evaluate-core.js` (promoted; research re-exports). Standard EIP/rank engines untouched.

## Source resolution / eligibility

- Dual-source: separate bundles; `merged_strict` still refuses hybrids
- Seven primary-aligned cars: `semantic_primary_compatible` + encoding-only kinds documented; explicit `asec_only` / `a9_only` selection required
- Per-vehicle A9-only policies for P1 / Porsche / C11: **gated**, catalogs retained, positive evidence listed, `raw.evo` / ASEC absence alone not decisive

## Catalog publication architecture

See `2026-12-13-evo-catalog-publication-architecture.md` — prefer versioned `catalog_releases` + `evo_parts`; personal state stores selection pointers only.

## Not shipped

Editor, `resolveSavedBuild` EVO path, Collection Auto EVO ranks, enrichment apply, catalog publish, `rank_validated`.
