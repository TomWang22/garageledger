# Manual / Incomplete EVO gold-max delta presentation (design)

**Status:** Findings returned; A+C authorized for scoped implementation; D feasibility-only  
**Base:** cumulative main `d7203df` (active pointers ASEC 42 / A9Garage 43 on 5556)  
**Related:** PR #74 unified Rank (`2026-12-13-pr74-rank-evo-usability-design.md`)

## Problem

Personal acceptance on Shelby GT350R (4★, EVO Tuned, Manual performance, incomplete equipped components) shows Manual stats correctly but **omits signed gold-max → displayed deltas**.

Expected vs compatible original gold-max (2548 / 186.3 / 75.06 / 58.97 / 52.93):

| Metric | Displayed | Gold-max | Delta |
|--------|-----------|----------|-------|
| Top speed | 186.9 mph | 186.3 mph | +0.6 mph |
| Acceleration | 76.56 | 75.06 | +1.50 |
| Handling | 65.97 | 58.97 | +7.00 |
| Nitro | 63.93 | 52.93 | +11.00 |
| Rank | 3048 | 2548 | +500 |

## Root cause

Not an evaluator bug. **Presentation is coupled to complete component-based calculation.**

1. `evoTunedComparisonFromSaved` (`StatDisplay.jsx`) and `evoTunedComparison` (`compare-resolution.js`) both gate on:

   ```text
   saved.evo.available === true && evo.baseline && evo.tuned
   ```

2. `resolveActiveEvoSavedBuild` sets `evo.available: false` when `isEvoConfigurationIncomplete` (or reference missing). Incomplete → no `baseline`/`tuned` payload for UI deltas.

3. Collection / Auto correctly resolve **displayed performance** from Manual / Imported via `collection-display.js` / `resolveGarageRank` **without** needing equipped components.

4. Therefore Manual (and compatible Imported) EVO can show absolute stats while gold-max change rows stay empty — even when a compatible gold-max reference exists.

5. Compare passes `showEvoChanges={false}` on `StatDisplay` and uses `evoTunedComparison` only when source is `saved_build_evo_calculated`, so incomplete Manual never gets Compare change rows either.

## Separated concerns (required)

| Concern | Role | Must not require |
|---------|------|------------------|
| Effective displayed performance | Resolution of what the player sees (Manual / Imported / Calculated) | Complete equipped components |
| Compatible original gold-max reference | Catalog stock / confirmed package for baseline | Equipped EVO parts |
| Performance delta calculation | Signed (displayed − gold-max) with display rounding | Component evaluation |
| Component-based tuned calculation | `evaluateProductionEvo` → `saved.evo.available` | — (own path) |
| Equipped component completeness | Readiness / Calculated availability | Delta display |

## Approaches (delta presentation)

### A1 — Presentation-layer gold-max delta (recommended)

New pure helper (shared by Collection, table, Compare, Custom Build):

- Inputs: displayed performance resolution + compatible gold-max baseline + explicit source/provenance.
- Outputs: signed delta rows + labels; never invents Calculated provenance for Manual/Imported.
- Baseline: EVO reference stock when providers agree; if ASEC vs A9Garage stock disagree → withhold deltas until explicit compatible baseline selection.
- Incomplete Calculated: still show Manual/Imported deltas when those channels supply the displayed values.
- Complete Calculated: keep existing `saved.evo` baseline/tuned path (no double arithmetic).

**Pros:** Matches acceptance; small blast radius; preserves evaluator.  
**Cons:** Two delta producers (calc vs display) — mitigate by shared row formatter + one baseline resolver.

### A2 — Fake `saved.evo` baseline/tuned from Manual

Stuff Manual numbers into `saved.evo.tuned` when incomplete so existing UI gates pass.

**Rejected:** Labels Manual as EVO calculated; conflates channels; breaks readiness semantics.

### A3 — Only show deltas after reverse-matched components

**Rejected for A:** Blocks Shelby acceptance; D is feasibility-only; multiple matches cannot uniquely identify equipment.

**Recommendation:** A1.

## Streamlined gold-max reconciliation (C)

Today: “Apply Full gold-max draft” presets parts only; unlock / active mode / EIP edits remain fragmented; historical `raw.evo` is not a confirmed unlock.

### C design

One explicit operator action for EVO-unlocked gold-max vehicles:

**Confirm standard gold-max configuration and EVO unlock**

1. Preview actual standard stage/common/rare/epic changes (diff vs current draft parts).
2. Apply only after explicit click: set gold-max package + confirm unlock / active mode eligibility per existing confirmation model.
3. Do **not** auto-infer gold-max from historical `raw.evo`.
4. Do **not** require editing every EIP count when confirming the full compatible package.
5. Do **not** conflate historical flags with player-confirmed unlock.

Reuse `maxPartsFromReference` + `presetDraft('gold_max')` + unlock confirmation fields; single CTA wraps both.

## Reverse matching (D) — feasibility only

### Import surface audit

Authorized personal A9Garage / roster import retains:

- Historical `raw.evo` flag
- Optional imported / manual rank headlines

**No** equipped EVO component identities beyond roster export. `evoParts` / `evo_configuration.equipped` are player-recorded only.

### Computational cost (Shelby, releases 42 / 43)

| Provider | Legal combos | Eval time (Node, local 5556) |
|----------|--------------|------------------------------|
| ASEC 42 | 5 880 | ~520 ms |
| A9Garage 43 | 5 880 | ~560 ms |

Browser-side exhaustive search is feasible for typical catalogs (~6k) with caching of bundle + gold-max package; prefer **on-demand / offline / server-assisted** before shipping a default browser exhaustive pass. Cache key: `(provider, release_id, car_id, gold_max_fingerprint)`.

### Shelby Manual target match (operator numbers, display precision)

Target: rank 3048, 186.9 mph, 76.56 / 65.97 / 63.93. Baseline gold-max rank 2548 both providers.

| Provider | Classification | Exact matches | Approx | None |
|----------|----------------|---------------|--------|------|
| ASEC 42 | **Multiple matching candidates** | 6 | 0 | — |
| A9Garage 43 | **Multiple matching candidates** | 6 | 0 | — |

Fixed across all 6 (both providers, independent):

- Engine: V8 5.2L "Voodoo" Titanium (`engine_light`)
- Drivetrain: Lightweight DT Pack (`drivetrain_light`)
- Special: Heavyweight Reduction Pack (`specialPack_light1`)
- Archetype: light

Ambiguous (3 × 2, stats-identical under evaluator):

- Nitro Sys: Nextspeed / Quicklaunch / Longshot (`nitroSys_light1|2|3`)
- Nitro Gain: Advanced KERS Kit / Heavyweight Flywheels Kit (`nitroGainSys_heavy1|2`)

Residuals: all zero at display precision for those 6. **Not unique** — must not auto-write; require explicit equipment acceptance. Do not infer ownership. Do not substitute research Cast Iron + Heavyweight DT.

**Production integration:** deferred pending separate approval. No browser exhaustive search in this PR.

## Implementation boundaries

### In scope (this change)

- **A:** Decouple Collection / table / Compare / Custom Build gold-max delta UI from `saved.evo.available`.
- Compatible Manual and Imported EVO deltas when displayed performance + compatible gold-max baseline exist.
- Provenance: Manual / Imported / Calculated kept distinct; never label Manual as EVO calculated.
- Component incompleteness copy: “configuration not recorded” without inventing equipment.
- Conflicting provider baselines → explicit selection required; no silent pick; no incompatible historical snapshot baselines.
- **C:** One confirm CTA with preview for standard gold-max + EVO unlock.
- Unit tests + disposable authenticated acceptance; zero pageerror / route-error.
- Preserve tw5126 WC / Shelby Manual performance / pointers 42/43 / freezes.

### Out of scope

- Auto-install reverse-match candidates; ownership inference; catalog refresh.
- rank_validated promotion; RC2; permanent cutover; pointer changes.
- Enrichment / personal config writes from D.
- Substituting Cast Iron research config for Shelby.
- Exhaustive browser reverse-match UI (feasibility recorded only).

## Acceptance tests (summary)

Manual EVO unknown components; compatible Imported EVO unknown components; complete Calculated EVO; missing/conflicting baseline; mixed/incompatible historical; ±0 deltas; unified Rank/sort; Standard/EVO switch; explicit gold-max confirm; Save + PostgreSQL; Kimera standard regression; Home/Analytics/Compare/Investment; zero pageerror/route-error.

## Stop

Implement A+C on a feature branch; **stop for review before merge**.
