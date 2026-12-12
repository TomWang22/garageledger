# Independent rank-validation research

**Date:** 2026-12-12  
**Branch:** `research/independent-rank-validation` (base `233900c`)  
**Builds on:** `2026-12-11-a9-full-rank-reconciliation-audit.md`, `2026-12-11-a9-rank-reference-audit.md`, `private/a9-rank-validation-harness.json`  
**Artifacts:** `src/rank-additive-research.js`, `tests/rank-additive-research.test.js`, `tools/rank_validation_cohort.mjs`, `tools/rank_additive_research_eval.mjs`, `2026-12-12-rank-validation-evidence-schema.md`, `2026-12-12-rank-validation-operator-checklist.md`, `docs/superpowers/templates/rank-validation-evidence.template.json`  
**Posture:** Offline research. No production solver. `rank_validated` is not set. Nothing is wired into Auto, Collection sort, Compare, Analytics, or candidate generation. No workspace writes. Raw `rk`/`pr` stay private.

## Summary

The additive model reproduces every published A9 package rank, but that is endpoint bookkeeping against the same source. **There are zero independent in-game observations with known installed counts.** Partial-build rank therefore remains unvalidated. A product-facing rank preview is **not justified yet**.

## 1. Endpoint reconciliation (source-consistency only)

This section compares the model with the same A9 data it was built from. It is not independent evidence.

| Check | Result | Source |
|---|---:|---|
| Stock → every star package, incremental `rk` + `pr` | **1758 / 1758 exact** | prior full-rank audit |
| Stock → first star, cumulative reading | 0 / 344 | prior full-rank audit |
| Successive star transitions (with / without EIP unlocks) | 702 / 712 exact | prior full-rank audit |
| `reconcileEndpoints` re-run (each star + no-EIP + gold-max) | **344 / 344 cars, 2446 / 2446 points** | this branch, `src/rank-additive-research.js` |
| ASEC vs A9 star ranks (269 overlapping cars) | 1322 / 1333 equal | prior full-rank audit |
| Synthetic partial states with an observed target | 0 / 2700 | harness |

The re-run counts 1758 star packages plus 344 no-EIP and 344 gold-max endpoints per car. It agrees with the prior audit, so the library uses the same interpretation. Every published point has uniform stages across attributes. Per-attribute stage separability and partial or mixed packages have **no** observed data point.

## 2. Independent observations

**Independent evidence: unavailable (0 records).**

| Source checked | Independent records |
|---|---:|
| Operator before/after single-component pairs | 0 |
| Recorded in-game ranks with known installed counts | 0 |
| Imported `manualRank` (41 unlocked cars) | 0. Installed counts unknown for all 41, and 7 are EVO/OC. |
| App configurations (227 with parts) | 0. All are acceptance-tooling catalog configurations, not in-game observations. |
| `private/` search for observed-rank fields | 0 |

Nothing is fabricated or back-filled. Installed counts were not inferred from any rank.

### Residuals (independent set)

| Set | N | Exact | Median abs residual | Max abs residual |
|---|---:|---:|---:|---:|
| Full-configuration observations | 0 | N/A | N/A | N/A |
| Single-component deltas: stage | 0 | N/A | N/A | N/A |
| Single-component deltas: common | 0 | N/A | N/A | N/A |
| Single-component deltas: rare | 0 | N/A | N/A | N/A |
| Single-component deltas: epic | 0 | N/A | N/A | N/A |

### Individual stat effects

Unavailable. No observation records displayed stats together with known installed counts, so per-component stat effects can't be estimated or checked. `observed_stats` is in the schema for later collection only.

## 3. Proposed collection cohort (plan, not evidence)

`tools/rank_validation_cohort.mjs` read the private garage car-id export, A9 details, the A9 rank table, and the configuration-kind summary. It wrote `private/rank-validation/cohort.json` (gitignored). Counts only below.

| Garage slice | Cars |
|---|---:|
| Unlocked | 276 |
| Eligible (rank reference present, endpoint-reconciled, caps known, no EVO/OC, no conflict) | 255 |
| Excluded: ASEC/A9 source conflict | 2 |
| Excluded: EVO or OC flagged | 12 |
| Excluded: not in A9 details | 4 |
| Excluded: no rank-table row | 3 |

| Category | Eligible in garage | Proposed |
|---|---:|---:|
| Kimera EVO37 (priority) | 1 | 1 |
| EIP rank per part differs by attribute | 214 | 4 |
| Asymmetric mid-star EIP at the owned star | 3 | 3 |
| EIPs available below max stars | 13 | 4 |
| Regular-stage partial (profile hint below owned stars) | 105 | 4 |
| Common/rare contributions differing by attribute | 234 | 4 |
| Zero-EIP at max stars | 8 | 4 |
| **Distinct cohort cars** | | **20** |

Kimera EVO37 is owned at 5 of 5 stars with an imported profile of 4, so recording its current configuration may also exercise a partial regular package. Two of the three asymmetric mid-star cars are currently stock (profile 0), so their EIP asymmetry is only exercised if EIPs are installed later.

### Planned coverage by star and upgrade type

| Owned stars | Cohort cars | Independent observed |
|---|---:|---:|
| 3 | 4 | 0 |
| 4 | 2 | 0 |
| 5 | 12 | 0 |
| 6 | 2 | 0 |

| Component | Cohort cars with slots at owned star | Planned single-component deltas | Independent observed |
|---|---:|---:|---:|
| Stage | 20 | ≥ 1 | 0 |
| Common | 20 | ≥ 1 | 0 |
| Rare | 20 | ≥ 1 | 0 |
| Epic | 16 | ≥ 1 (and > 1 attribute) | 0 |

Collection follows `2026-12-12-rank-validation-operator-checklist.md`. The first pass costs nothing: record current configurations. Single-component deltas are optional and only for upgrades the operator already planned.

## 4. ASEC/A9 endpoint disagreements (separate investigation)

These cars are excluded from the independent cohort. They need endpoint-disagreement research, not validation. Stats, stages, and part counts are identical between sources; only rank differs. A9 matches its own rank reference exactly. ASEC does not.

| Car | A9 stock / no-EIP / gold | ASEC stock / no-EIP / gold | ASEC − A9 per star | Garage note |
|---|---|---|---|---|
| Lamborghini Murcielago LP 640 Roadster | 2516 / 3678 / 3792 | 2516 / 3808 / 3934 | +20, +50, +76, +116, +142 | EVO-flagged in garage, so it's out of scope twice over |
| Lamborghini Aventador SVJ Roadster | 2274 / 3761 / 4081 | 2274 / 3775 / 4099 | +5, +8, +10, +13, +17, +18 | Owned at max stars, imported profile 0 |

A single in-game reading at a known package on either car could show which source matches the game. Until then the evaluator withholds both as `source_conflict`.

## 5. Recommendation

**Product-facing experimental rank preview: NOT YET.**

- The additive model is `endpoint_reconciled` only. It reproduces the source it was derived from (2446 / 2446 points) and has never been compared with an independent in-game reading.
- Independent validation coverage is **0** configurations and **0** single-component deltas, in every category, star, and component.
- Partial packages, per-attribute stage separability, and individual stat effects have no observed support.
- The game version for the reference release is unknown and not pinned.

Revisit only after the checklist coverage goal is met on one pinned game version, with all records `independent: true` and residuals reviewed by the operator. Even then, `endpoint_reconciled` stays distinct from `rank_validated`, and any preview stays opt-in, off by default, and out of Auto, Collection sort, Compare, Analytics, verified evidence, and candidate generation.
