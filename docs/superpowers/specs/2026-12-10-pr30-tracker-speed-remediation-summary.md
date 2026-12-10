# PR #30 Tracker speed remediation summary

**Source audit:** `private/hci-audit-2026-12-10/pr30-speed-remediation/report.json`  
**Workspace:** personal-garage revision **4** (read-only)  
**Active cars:** 276 · **Parsed captures:** 276

## Endpoint-level tallies (ordinary displayed top speed)

| Outcome | Count |
|---|---:|
| Native MPH (identity / contradictory-label identity) | 262 |
| Genuine KM/H (convert once) | 0 |
| Ambiguous / unresolved displayed | 14 |
| Contradictory KM/H labels (reason flagged) | 18 |
| Additional/modifier endpoints present | 32 |
| Additional used as ordinary top speed | **0** |
| Changed vs legacy label-only ÷1.609344 | 46 |
| Fully resolved ordinary tracker profiles (speed+a+h+n numeric after resolution) | **47** |

The earlier investigation’s **267** figure counted captures whose stock/displayed natives matched catalog mph endpoints. That is **not** the same as 267 fully resolved performance profiles. After PR #30 resolution, only **47** revision-aligned tracker candidates expose a complete ordinary four-metric set; many cars prefer Calculated under Auto, and **14** displayed speeds remain ambiguous.

## Auto coverage after fix

| Policy | Calculated | Tracker | Unavailable |
|---|---:|---:|---:|
| `asec_only` (acceptance target) | **263** | **13** | **0** |
| `merged_strict` (exact + narrow conflict-free equivalence) | 248 | 17 | 11 |

Strict-merge conflicted refs still refuse ASEC-only candidates. Persisted ASEC-only remains the operator path for full 263/13/0 coverage.
