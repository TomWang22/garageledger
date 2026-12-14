# Plan: Slice 2 — Relative + same-star subtractive EIP rank

**Branch:** `feat/eip-relative-absolute-rank`  
**Base:** `6d5c8cd`

## Approaches

1. Soft relative EIP strip when absolute withheld (`missing_rk` / `baseline_unavailable`)
2. Same-star full endpoint − Σ((cap−installed)×pr) when regulars complete at owned stars

## Files

| File | Role |
|------|------|
| `src/reference-rank.js` | Shared engine: relative strip + subtractive absolute |
| `src/custom-build-view.js` | Summary + attribute rows keep relative when absolute withheld |
| `src/CustomBuildPanels.jsx` | Build summary shows remaining EIP rank independently |
| `tests/reference-rank-eip-relative.test.js` | Devel 5/6 mandatory + Approach 1/2 matrix |
| `tests/kimera-workspace-rank-schema.test.js` | Max-star + mid-star regressions |

## Out of scope

Approach 3 enrichment mutation, `rank_validated` promotion, RC2, pointer cutover.
