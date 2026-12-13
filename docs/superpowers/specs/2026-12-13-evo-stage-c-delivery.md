# Stage C delivery — EVO editor + resolveSavedBuild (#66)

**Cumulative base (main after #65):** `a84a8ce96e3a8421e2dddf8cd6e6fc78e0d1a2ee`  
**Branch:** `feat/pr66-evo-editor-resolver`  
**PR:** https://github.com/TomWang22/garageledger/pull/66  
**Head:** `c2cc5f738c663a3622da4430b665b0db25432d9a`  
**Status:** Stage C for review. **Stop before merge. No Stage D cross-workspace activation. No catalog publish. No enrichment apply.**

## Scope shipped

- Player-facing EVO configuration editor in Custom Build (performance-source-first hierarchy preserved).
- Production evaluator integration through `resolveSavedBuild({ allowEvoProduction: true })`.
- Feature gate: editor + resolver path on; Collection/Compare/Investment/Home Auto **off**.
- Taxonomy + rank labels for `saved_build_evo_calculated`.
- Personal `evo_configuration` persistence pointers (workspace JSON + personal-store legacy_payload).

## Not shipped

- Collection Auto / Compare / Investment / Home EVO numbers (Stage D).
- Catalog publication into operator stack.
- Personal enrichment apply / `rank_validated` / RC2 / cutover.
- P1 / Porsche / C11 reference selection (still gated).

## Feature gate

`src/evo-product-gate.js`

| Flag | Stage C |
|---|---|
| `editor` | true |
| `resolveSavedBuild` | true (also requires caller `allowEvoProduction`) |
| `collectionAuto` / `compare` / `investment` / `homeAnalytics` | false |

Editor preview uses `allowEvoProduction: true`. Collection display does **not**.

## Editor hierarchy

1. Vehicle identity  
2. Calculated / Imported / Manual  
3. Standard / EVO Tuned  
4. Standard upgrades (stars, status, EIP)  
5. Gold-max reconciliation (explicit only) + EVO reference/components when EVO Tuned  
6. Performance summary / EVO comparison  
7. Save configuration  

## Resolver

- Standard: existing path; historical `raw.evo` alone no longer blocks.  
- EVO: `evaluateProductionEvo` when active_mode=evo + allow flag + complete valid equipped + reference bundle.  
- Incomplete / gated → tuned rank unavailable (no gold-max substitution).  
- Shelby Cast Iron + Heavyweight DT: **2548 → 2698**, archetype **heavy**, handling **51.97** (rejects 2898 / 58.97).

## Persistence

- `evo_configuration` on car; Save writes working copy; Save to PostgreSQL separate.  
- personal-store knownKeys + legacy_payload restore.  
- Legacy `raw.evo` / `evoParts` / `evo_supported` preserved.  
- Source-only saves do not invent blank `evo_configuration`.

## Fixtures / publication boundary

- Disposable fixtures + `window.__GL_EVO_REFERENCE_INDEX__` for Playwright.  
- No raw provider data in Git; no operator catalog publish.

## Proposed Stage D

1. Flip `collectionAuto` / compare / investment / homeAnalytics after acceptance.  
2. Wire Collection/Compare callers with `allowEvoProduction` + authorized reference index.  
3. Full disposable authenticated matrix (Shelby + Kimera + #58–63 regressions).  
4. Catalog publication procedure (versioned `catalog_releases` + `evo_parts`) with rollback by release pin.

## Freezes honored

tw5126, 5545/5544, Colima, RC1, research `de8f2b5`, sealed backups, PR #52–65 behavior, isolated 5191/8791/5556 only for disposable work.
