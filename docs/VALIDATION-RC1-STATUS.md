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


## Complete unlocked acquisition (2026-12-09)

- Measured tracker acquisition: **276/276** unlocked IDs captured (24 locked excluded); **0** missing/duplicates/conflicts; class D/C/B/A/S **41/54/69/57/55**.
- Card speed labels in capture: **8 MPH / 268 KM/H** (all requested MPH); per-endpoint resolve for compare: **523** resolved, **62** unresolved/ambiguous (of 585) — all 62 are KM/H-labeled endpoints under requested MPH with no dual-reference match (retained as ambiguous; not silently forced).
- Isolated validation workspace: `validation-rc1-276` — open via `?workspace=validation-rc1-276` ([VALIDATION-WORKSPACE.md](VALIDATION-WORKSPACE.md)). Does not overwrite `local`.
- Population catalog policy: **strict merge**. Batch applied **259** (= A9/merged ceiling). Four ASEC-complete cars remain blocked by conflict-nulling (`ferrari-12-cilindri`, `lamborghini-aventador-svj-roadster`, `mercedes-benz-clk-gtr`, `mosler-super-gt`). Conflict handling is not relaxed.
- Independent in-game validation remains **0/276** until ground-truth evidence is added.
- Private per-vehicle reports stay under gitignored `private/validation-rc1/`.

## Population acceptance (2026-12-09)

- Temp CORS server on **8799** stopped after PID identity check; API **8787**, Vite **5173**, PG **5545**, Auction ETL **5544** left running.
- Workspace revision for `validation-rc1-276`: **1**. Operator `local` revision remains **1** / untouched after validation saves.
- Display parse after SF90 field-level fix: **276/276** accepted (`error: null`); **1** car retains `field_issues` (SF90 extra speed fragment `235.5` preserved, leading endpoints kept).
- Compare modes include tracker/calculated sides labeled `*_unverified` / `missing_*` — never as independently verified current; gold-max not substituted for missing current.
- Intervention queue (overlapping): modifier **13**, manual_rank **34**, incomplete_ref/merge-blocked **4**, display_parse hard reject **0**, unknown_eip **0**. Four ASEC-complete merge-blocked cars are the only automatic recoveries if ASEC-only policy were chosen later; conflict handling stays strict.
- Speed ambiguities: **62/585** — all `requested_mph_displayed_kmh_no_dual_reference_match`; units not forced.

## Investment + source-policy acceptance (post-PR #20)

- Root cause of Investment **0/276**: metric measured **exact installed/remaining**, not reference schedules. Merged reference schedules complete **264/276** (12 upgrade-cost conflicts withheld). Installed parts **0/276** → exact remaining **0/276**. Missing costs are not zero.
- Separate denominators (strict merge): reference schedule **264/276**; stock→max reference sum known for 264; profile→max projection uses `upgStar` only as a labeled theoretical split; exact remaining **0/276**.
- ASEC-only reference schedules **276/276**; A9-only **272/276** (4 absent from A9 dump).
- Explicit calculation catalog policy (`merged_strict` default / `asec_only` / `a9_only`) via `state.catalogViews` without relaxing merge. Measured batch eligibility: merged **259**, ASEC **263**, A9 **259**. Focus cars recover under ASEC-only while merged stays blocked.
- Speed profile probe on 62 ambiguities: **0** safe unique unit resolutions; originals retained.
- Independent in-game validation remains **0/276**.

## Stock configuration confirmation (post-PR #21)

- Garage Completion supports explicit stock installed-parts confirmation (16 standard fields → confirmed zero) with provenance `user_confirmed_stock_configuration`.
- Tracker [Stock Upg] does not authorize confirmation. Candidates batch save remains separate (no parts writes).
- Validation-slot acceptance (ASEC-only): eligible **70**, confirmed **70**, exact remaining coverage **70/276**, configuration-confirmed remaining credits summed for those 70. Policy switch preserves confirmed parts; merged/A9 recalculate/withhold schedules as before. `local` untouched. Not independent in-game verification.

## Gold-max configuration confirmation (post-PR #22)

- Garage Completion supports explicit gold-max / standard-max installed-parts confirmation (max applicable stage/import counts from the selected complete schedule).
- Operator provenance: `user_confirmed_gold_max_configuration`. Acceptance tooling: `acceptance_tooling_gold_max_configuration`.
- MAXED labels and owned=upg=max never authorize confirmation alone. `mercedes-benz-clk-gtr` deferred from bulk.
- Eight previously “indistinguishable” gold≡no-EIP cars: all **catalog-confirmed zero EIP slots** (epic profile sums 0 and no epic cost rows) — included via standard-max path; identical stats alone do not prove zero EIPs.
- `updateParts` now archives configuration history even when no current-performance observation exists.
- Validation-slot acceptance (ASEC-only): gold-max eligible **138**, confirmed **138** (5 subset + 133 remainder), exact remaining **208/276** (70 stock + 138 gold-max). Merged exact **201/276**, A9 **204/276**. Idempotent **138**. History archived **138**. Verified-current **0**. `local` revision **1** untouched. Not personal operator approval.

## No-EIP configuration confirmation (post-PR #23)

- Garage Completion supports explicit No-EIP confirmation: max stage/common/rare installed; epic installed **0** while recording `applicable_eip_slots`.
- All nine No-EIP cars have nonzero applicable epic slots; eight match no-EIP tracker endpoints; `chevrolet-corvette-c7-r` deferred (handling/nitro mismatch).
- Operator reconfirmation queue promotes `acceptance_tooling_*` → `user_confirmed_*` without rewriting parts; Investment KPIs separate acceptance tooling vs operator-confirmed.
- Validation-slot acceptance (ASEC-only): No-EIP eligible **8**, confirmed **8**, exact remaining **216/276**. Conditional nine-car path not taken (C7.R deferred). Verified-current **0**. `local` revision **1** untouched. Acceptance-tooling provenance only.

## Selected upgrade-profile confirmation (post-PR #24)

- Garage Completion supports generalized selected-profile confirmation (stages/common/rare through imported `upgStar`; EIP all/none/unknown).
- Unknown EIP does not authorize complete remaining-cost coverage. Owned stars alone never authorize.
- CLK GTR and C7.R remain deferred from bulk (`docs/superpowers/specs/2026-12-10-deferred-clk-c7r-review.md`).
- Validation-slot acceptance (ASEC-only): eligible **11**, confirmed **11** (9 intermediate EIP none; Devel/Venom EIP all_installed at profile 5). Exact remaining **227/276**. Operator-reconfirm smoke OK without persisting personal approval. Verified-current **0**. `local` revision **1** untouched.

## Post-PR #25 baseline + manual-rank feasibility audit (2026-12-10)

- Main SHA **`5b99f0b`** (PR #25 merge); post-merge CI green. Validation workspace **`validation-rc1-276` revision 8**. Operator `local` revision **1** / empty cars preserved. RC1 immutable; no V1 tag; Auction ETL 5544 untouched; PG 5545.
- Exact remaining-cost coverage: ASEC **227/276**, merged_strict **220/276**, A9-only **223/276**. Confirmed kinds: stock **70** (`user_confirmed_stock_configuration`), gold-max **138** (`acceptance_tooling_*`), no-EIP **8** (`acceptance_tooling_*`), selected-profile **11** (`acceptance_tooling_*`), none **49**. Verified-current **0/276**. Awaiting operator reconfirm queue: **157** acceptance-tooling rows.
- Remaining **49** partition (exclusive): manual-rank no-modifier **34** + EVO/OC **13** + CLK GTR **1** + C7.R **1**.
- Manual-rank feasibility (34): **0** standard-profile / no-EIP endpoint matches; **21** rank residual needing unknown installed EIP counts; **13** zero-epic-slot custom regular-stage configs. Residuals vs upg-profile: none zero (min 29 / median 287 / max 511). Validated individual EIP/rank effects in acquired catalogs: **0**. Residual ≠ EIP quantity.
- Min player input for remaining-cost (separable from performance): confirm regular stages/common/rare through profile; for 21 cars also enter four per-attribute EIP counts. Performance estimation / independent verification remain separate.
- Deferred CLK GTR / C7.R: schedules complete; discrepancies are reference-performance; installed-part confirmation possible without relaxing merge conflicts.
- Modifiers (13): standard upgrade costs/parts separable from unknown EVO/OC effects; full modifier reconstruction out of scope.
- Operator workspace: do **not** silently promote validation → personal daily driver; use explicit copy or per-car reconfirm. Design: [2026-12-10-manual-rank-feasibility-design.md](superpowers/specs/2026-12-10-manual-rank-feasibility-design.md). Private audits under `private/validation-rc1/manual-rank-feasibility-audit-34.json` and `remaining-49-feasibility-audit.json`.

## PR #26 — Manual configuration assistance + personal workspace

- Stock provenance audit: the 70 stock rows were acceptance tooling that incorrectly wrote `user_confirmed_stock_configuration`. Auditable correction relabeled kind → `acceptance_tooling_stock_configuration` (`corrected_from` / `correction_reason`); parts unchanged. Validation revision **9**; exact remaining still ASEC **227** / merged **220** / A9 **223**. Operator KPI **0**; acceptance-tooling **227**. `local` rev **1** untouched.
- Garage Completion manual assist for manual-rank + deferred CLK GTR / C7.R (EIP counts, zero-EIP batch, custom stages via Parts). Residuals diagnostic only; no inverse solver.
- Named workspace copy: preview + authorize to `personal-garage`. Acceptance kinds preserved on copy.
- Isolated acceptance (`validation-rc1-276-pr26-accept`): measured exact **233** ASEC after representative confirms (227+6; unknown-EIP excluded). Modifier prep: [2026-12-10-modifier-standard-costs-prep.md](superpowers/specs/2026-12-10-modifier-standard-costs-prep.md).
