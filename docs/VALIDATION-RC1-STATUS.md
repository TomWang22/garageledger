# RC1 full-garage validation — public status

**RC1 tag `v1.0.0-rc.1` remains immutable.** This document tracks post-tag acquisition/validation research, not a new release.

## Measured batch eligibility (expanded ASEC)

Theoretical non-modifier ceiling: **263 / 276** (13 EVO/OC).

| Catalog basis | Complete rank+perf | Performance-only | Eligible total | Other blockers |
|---|---:|---:|---:|---|
| **ASEC-only (measured)** | **229** | **34** | **263** | 0 (+ 13 modifiers) |
| A9-only | 225 | 34 | 259 | 4 missing from A9 dump |
| Merged ASEC+A9 | 225 | 34 | 259 | 4 incomplete after conflict-nulling |

ASEC-only **meets** the non-modifier ceiling. Merged catalogs **do not silently prefer** a provider: conflicting paths null out (`catalog-merge`), which currently drops eligibility for some dual-covered conflict cars.

Performance-only ≠ verified current performance. Do **not** claim 93.8% statistical accuracy.

## Provider conflicts (5 cars, field-level)

Disagreeing cells span Ferrari 12 Cilindri, Aventador SVJ Roadster, Murciélago LP 640 Roadster, CLK GTR, Mosler Super GT. Handling policy: [PROVIDER-CONFLICT-HANDLING.md](PROVIDER-CONFLICT-HANDLING.md).

## Manual-rank research

41 imported `manualRank` rows; 34 performance-only under ASEC-only batch. **0** match a standard star endpoint rank exactly. Large residuals remain configuration uncertainty. Solver stance: [CONFIGURATION-SOLVER-NOTES.md](CONFIGURATION-SOLVER-NOTES.md).

## Independent in-game validation

**0 / 276** until ground-truth evidence is scored.

## Operator-gated

1. Logged-in capture: [VALIDATION-CAPTURE-INSTRUCTIONS.md](VALIDATION-CAPTURE-INSTRUCTIONS.md)
2. Ground truth intake under private `validation-rc1/ground-truth/` (gitignored)
