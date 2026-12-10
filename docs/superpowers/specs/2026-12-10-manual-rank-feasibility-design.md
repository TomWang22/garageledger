# Design — Manual-rank configuration feasibility (PR #26 proposal)

**Status:** audit approved; implemented in PR #26 (manual assist + workspace copy — no inverse solver)  
**Baseline:** main `5b99f0b`, validation-rc1-276 rev **8**, exact ASEC **227/276**, local rev **1**

## Remaining 49 partition (mutually exclusive)

| Group | Count |
|-------|------:|
| Manual-rank, no EVO/OC | **34** |
| EVO/OC modifiers | **13** |
| Mercedes-Benz CLK GTR | **1** |
| Chevrolet Corvette C7.R | **1** |
| **Total** | **49** |

## Manual-rank feasibility (34)

Measured against ASEC schedules (all 34 complete) and star endpoints:

| Feasibility class | Count | Reconstruction mode |
|-------------------|------:|---------------------|
| Compatible with existing standard profile | **0** | — |
| Compatible with supported no-EIP configuration | **0** | — |
| Rank residual requiring unknown installed-part information | **21** | Manual stage/part + **four EIP counts** |
| Possible custom regular-stage configuration | **13** | Bounded enumeration / stage-part entry (epic slots = 0 at profile) |
| Reference conflict | **0** (ASEC-only path) | — |
| Insufficient evidence | **0** (schedules present) | — |

- Signed residuals vs upg-profile rank: **none zero**; min 29, median 287, max 511.
- Prior research + this audit: **0** manual ranks equal any standard star endpoint.
- Acquired ASEC/A9 catalogs expose **0** validated individual EIP/rank effect records.
- **Do not** map residuals → EIP quantities; **do not** assume equal/linear EIP rank gains.

### Minimum player input (recommended)

For all 34, remaining-cost completion does **not** require solving performance:

1. Explicit confirm (or enter) regular stages + common/rare through selected upgrade profile.
2. If applicable epic slots > 0 (**21 cars**): enter four per-attribute installed EIP counts (`0..applicable`).
3. If epic slots = 0 (**13 cars**): enter/adjust regular stage & import counts only.

**Separable objectives**

| Objective | Needs |
|-----------|--------|
| Installed configuration completion | Stage/common/rare/epic **counts** |
| Remaining-cost calculation | Same counts + complete credit schedule |
| Current-performance estimation | Counts **plus** validated effects or in-game observation |
| Independent performance verification | Ground-truth capture (still **0/276**) |

EIP count entry can unlock remaining-cost coverage **without** inventing EIP performance/rank effects.

## Deferred standard cases

| Vehicle | Installed-config schedule | Discrepancy domain | Confirm parts without perf agreement? |
|---------|---------------------------|--------------------|----------------------------------------|
| CLK GTR | Complete under ASEC | Reference/tracker performance | **Yes** — do not relax merge conflicts |
| C7.R | Complete; No-EIP flagged | No-EIP handling/nitro mismatch | **Yes** — keep out of bulk auto path |

## Modifiers (13)

Standard upgrade costs/parts can be tracked **separately** from unknown EVO/OC effects. Full modifier reconstruction remains out of scope for PR #26.

## Operator-ready workspace

- Validation slot holds **157** `acceptance_tooling_*` confirmations + **70** stock with `user_confirmed_*` (historical acceptance used operator kind for stock).
- `local` is empty at revision **1**.
- **Recommendation:** do **not** silently convert validation → personal daily driver. Add an explicit **copy workspace** (or promote-selected via existing reconfirm only after human review). Keep acceptance tooling labels until promoted.

## Proposed PR #26 scope (after approval)

1. Garage Completion **manual EIP-count / part-entry** assist for the 34 (and optional deferred pair) — not an automatic residual solver.
2. Persist installed counts with dedicated provenance; enable exact remaining-cost when all 16 fields known.
3. Explicit workspace **copy/promote** UX: validation → personal without wiping `local` or silent relabel.
4. Unit + persistence + Playwright coverage.
5. **Out of scope:** residual→EIP inference, EVO/OC reconstruction, speed-unit forcing, verified-current promotion, V1 tag.

## Private artifacts

- `private/validation-rc1/manual-rank-feasibility-audit-34.json`
- `private/validation-rc1/remaining-49-feasibility-audit.json`
