# A9 full-rank reconciliation audit (summary)

**Audited:** 2026-12-11  
**Tool:** `tools/a9_full_rank_reconciliation_audit.mjs` (read-only) → `private/a9-full-rank-reconciliation-audit.json` (gitignored)  
**Posture:** counts only. No raw `api_rank.json`, no provider dumps. Restricted A9 scripts were not bypassed. Extends `2026-12-11-a9-rank-reference-audit.md`.

## Best `rk` / `pr` interpretation

`rk[i][attr]` is the **incremental** rank gained by regular stage `i+1`. `pr[attr] = [common, rare, epic]` is the rank per imported part. Part counts come from the cumulative per-star caps in the A9 star profiles.

```text
rank(star) = stock + Σ_{i<stage} Σ_attr rk[i][attr] + Σ_attr (n_common·pr[attr][0] + n_rare·pr[attr][1] + n_epic·pr[attr][2])
```

The cumulative reading is rejected (0 / 344 first-star points).

## Coverage and residuals (344 rank-table cars, 1758 package points)

| Transition | Points | Incremental exact | Cumulative exact |
|---|---:|---:|---:|
| Stock → first star | 344 | 344 | 0 |
| Stock → every star | 1758 | 1758 | 0 |
| Successive star transitions | 1414 | 1414 | 0 |
| · with EIP unlocks / without | 702 / 712 | 702 / 712 | 0 / 0 |
| Stock → no-EIP | 344 | 344 | 0 |
| No-EIP → gold-max | 344 | 344 | 344 (epic only) |
| Stock → gold-max | 344 | 344 | 0 |

- Incremental residuals are 0 at every point. Cumulative residuals run +44..+1365 (median ≈ 79 at the first star).
- `rk` length equals max stage for 344 / 344 cars (10 / 11 / 12 / 13 rows for 3 / 4 / 5 / 6-star cars).
- 847 of 1758 points have non-uniform part counts across attributes, and all are exact. That supports the `pr` attribute order.
- Per-attribute `rk` is **not** separable. Stage is uniform across attributes at every observed point.
- Partial or mixed packages have no observed data point and are **not validated**.
- This is source-consistency bookkeeping. `rank_validated` / `stat_validated` stay unset.

## ASEC cross-check

- 269 cars overlap. 1322 of 1333 star ranks match between ASEC and A9, and stage and part counts match everywhere.
- 267 of 269 cars agree at every star. The 11 differing points are all in the two conflict cars below.

## The two ASEC / A9 conflicts (identical stats, parts and stages; only rank differs)

| Car | A9 stock / no-EIP / gold | ASEC stock / no-EIP / gold | ASEC − A9 (no-EIP / gold) | Per-star ASEC − A9 |
|---|---|---|---|---|
| Lamborghini Murcielago LP 640 Roadster (EVO-capable) | 2516 / 3678 / 3792 | 2516 / 3808 / 3934 | +130 / +142 | +20, +50, +76, +116, +142 |
| Lamborghini Aventador SVJ Roadster | 2274 / 3761 / 4081 | 2274 / 3775 / 4099 | +14 / +18 | +5, +8, +10, +13, +17, +18 |

A9 ranks satisfy the A9 rank reference exactly. ASEC's do not. Neither car has an in-game `manualRank`. Treat both as `source_conflict` and show no rank estimate.

## Personal garage (300 records / 276 unlocked)

| Measure | 300 | 276 unlocked |
|---|---:|---:|
| In A9 details / ASEC | 296 / 276 | 272 / 276 |
| In A9 `api_rank` | 293 | **269 (97.5%)** |
| No rank reference (3 A9 gaps + 4 ASEC-only) | 7 | **7** |
| Model exact for all points of the car | 293 | 269 |
| EVO-flagged with rank row / OC | 13 / 0 | 13 / 0 |
| Zero-EIP cars at max stars | 9 | 9 |
| ASEC/A9 conflict | 2 | 2 |

EVO and OC stay outside the reference. All 7 EVO-flagged garage cars with an operator `manualRank` sit above their A9 full-package rank.

## Decision

Rank-reference data is internally consistent and covers 97.5% of the unlocked garage. Any preview stays opt-in, off by default, and **not** wired to Auto, Collection sort, Compare, verified evidence, Analytics or production candidates. Do not implement a solver without operator review.
