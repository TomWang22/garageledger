# Stage A delivery — EVO reference acquisition (#64)

**Date:** 2026-12-13  
**Base:** `eb707537f814dc260d6b6cf727bd2b3d1afe3d4f`  
**Branch:** `feat/pr64-evo-reference-acquisition`  
**PR:** https://github.com/TomWang22/garageledger/pull/64  
**Head:** `4ed8ec095545a0ae5d531b305021171321ca204a`  
**Status:** Stage A complete for review. **No personal enrichment apply. No Stage B evaluator.**

## Schema

- Version: `garageledger-evo-reference-1`
- Module: `src/evo-reference.js`
- Retains: vehicle identity (`car_id` + `asec_id`), source bundles, gold-max stock, categories, component ids/names/descriptions, signed effects, weight, archetypes, rank contributions, ticket/eip/cost fields when present, prerequisites (encoded absence), provenance, units
- Legacy preserved: `evo_parts` DB categories, personal `evoParts`, `raw.evo`, cohort `evo_supported`
- Unsupported: `accel.air` fold coefficients not invented; nested nitro retained raw (A9 may be absolute); missing ≠ zero

## Acquisition

- Tool: `tools/evo-acquire.mjs`
- Sources: `https://asec.tools/data/evo/{id}_evo.json` (14) + A9 Lab `api_evo.json` (17)
- Raw cache: `/tmp/evo-research-src/` (off-repo)
- Normalized output: `$HOME/GarageLedger-Backups/evo-reference/` (mode 600; gitignored via backups path)

| Source | Count |
|---|---:|
| ASEC | 14 |
| A9Garage | 17 |
| Vehicles (union) | 17 |
| A9-only gates | 3 (P1, Porsche, C11) |

## Bundle policy

- Separate ASEC / A9Garage bundles always retained
- `merged_strict` never fabricates a hybrid; `combined` only when bundles are identical or single-source
- `asec_only` / `a9_only` remain available
- Named splits: Murciélago stock rank, Valkyrie overload rank, Chiron DT/nitro-gain, SF90 Street Drag Tires handling leaves

## Eligibility

| Kind | Handling |
|---|---|
| Source-supported | ASEC and/or A9 bundle present |
| Retained catalog capability | Cohort `evo_supported` (ASEC file proxy in Stage A) |
| Imported personal EVO flag | `raw.evo` — never overwritten, never auto-promoted |
| Unresolved conflict | P1 / Porsche personal flag + A9-only + cohort false |
| Missing source coverage | No bundle |

## Read-only personal preview

- Tool: `tools/evo-enrichment-preview.mjs` (PG 5556 `BEGIN READ ONLY`)
- Artifacts: `$HOME/GarageLedger-Backups/evo-reference/preview/`
- Mutations: none (PostgreSQL / browser / personal config)

## Proposed reference-only apply (not authorized)

1. Re-preview at current revision + fingerprint  
2. Confirm `reuse_authorized`  
3. Operator policy for A9-only gates  
4. Publish normalized reference as a **new catalog release** only  
5. Leave `raw.evo` / `evoParts` untouched; do not invent equipped parts  
6. Keep prior catalog release id for rollback  

**Stop:** no personal enrichment apply in Stage A.

## Stage B boundaries (proposed; not started)

- Personal capability / unlock / owned / equipped / active Standard|EVO model
- Promote `tools/evo-research/evaluate.js` → `src/` behind gates
- Shelby 2698/Heavy/51.97 + recorded-upstream regressions
- A9-only policy flag default off
- Still no Collection Auto EVO ranks for incomplete configs
