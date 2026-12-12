# Calculation-data integration & accounting correction (PR #52)

**Status:** Approved (Approach A). Proceed to plan + implementation without further design rounds unless a material architectural conflict emerges.

**Baseline:** Product main `233900c`. Audit: `/Users/tom/GarageLedger-Backups/calc-diagnosis-233900c/acquisition-coverage.{md,json}` (276 unlocked tw5126 cars, read-only).

**Research branch (out of scope):** `de8f2b5` independent rank validation.

## Problem

Acquired calculation inputs are incomplete in the product path:

| Finding | Nature | Fixable now |
|---|---|---|
| `rk`/`pr` not ingested | Integration gap | Yes |
| `rankReferenceDisplay` never called | Dead UI path | Yes |
| `cumulative_cost` discarded | Normalization gap | Yes |
| Regular caps ignored (costs-only) | Calculation input gap | Yes |
| 43 cars N/A over planner stats | Rendering defect | Yes |
| Missing EIP costs buried in total | Accounting presentation | Where supported |
| Exact EIP **stat** gains | Missing source data | Not currently |
| Mid-star no-EIP endpoints | Missing source data | Not directly |
| Independently validated partial rank | Missing evidence | Research (`de8f2b5`) |

Do not hold the first six hostage to the last three.

## Architecture (eight phases, one PR)

One PR with independently reviewable commits and per-phase tests. One integrated acceptance gate.

### Phase 1 — Zero-EIP N/A performance presentation

**Rule:** EIP applicability ≠ vehicle performance.

When `limit === 0` for an attribute:

- Installed/max and EIP-specific gains: **N/A**
- Build stat: planner-supported value (`validatedStats`) or **Unknown** — never suppress supported performance as N/A

When every attribute has zero EIP slots and the planner yields an exact/installed outcome, all four build cells show the planner stats (or Unknown if absent).

### Phase 2 — Component-level remaining EIP accounting

When EIP caps and installed counts are known, show **known missing EIP count** even if regular upgrades are unknown.

Where epic price rows are known, show **EIP credit remaining** separately.

Distinguish:

- Known remaining EIPs
- Known EIP credit cost
- Unknown regular requirements
- Unknown **total** remaining cost

Never present a partial subtotal as an exact complete total.

### Phase 3 — Regular caps vs pricing (shared resolver only)

Extend `resolveOwnedStarSlotLimits` so stage/common/rare can resolve from compatible `star_profiles[S]` when the schedule is incomplete or prices conflict.

- Pricing conflict → costs unknown; **compatible limits retained**
- Genuine limit disagreement (profile vs schedule, or ASEC vs A9 under merge) → fail closed for the affected limit only
- No second resolver path; preserve PR #51 cross-workspace EIP parity

### Phase 4 — Preserve `cumulative_cost`

Stop hard-coding `null` in `asec-json.js` / `a9-details.js`. Carry through merge with provenance.

Before any accounting use: establish package scope (which parts/stars) and reconcile against detailed `upgrade_costs` where definitions match.

Never substitute cumulative package cost for remaining partial-build cost.

### Phase 5 — Rank reference ingest + primary Custom Build UI

Ingest A9 `api_rank` (`pr`/`rk`) via authorized private-path import (raw JSON stays out of the public repo).

Catalog shape (per existing player-redesign design):

```text
rank_reference[attr].epic = {
  value: integer,
  provenance: "source_reported" | "endpoint_reconciled" | "independently_validated",
  source: { provider, method, … },
  rank_validated: false   // always for this PR
}
```

Also retain stage/`rk` and common/rare/`pr` under documented fields with provenance for future use; primary UI shows **per-EIP epic** contribution via `rankReferenceDisplay` (or one tested equivalent) in the **primary** Custom Build attribute rows.

Distinguish baseline audit populations:

- 269 acquired
- 267 endpoint-reconciled compatible
- 2 endpoint conflicts
- 7 missing

**Forbidden:** set `rank_validated`; experimental total-build rank solver; consumption by Auto, Collection sorting, Compare, Analytics, or candidate generation.

### Phase 6 — Attribute-level endpoint resolution

Investigate whether, with a **compatible maxed regular baseline**, an attribute at 0/cap or cap/cap can take the same-star no-EIP or full-EIP endpoint **without** assuming independence for partial middle counts.

Kimera draft (2/0/2/1): only promote exact endpoints where evidence supports it; leave unsupported intermediates Unknown. Optional equal-increment stays off by default. Do **not** invent individual EIP stat coefficients.

### Phase 7 — A9Garage interactive calculator investigation

ASEC interactive audit already complete (`calc-diagnosis-233900c/asec-calculator-capabilities.md`): endpoints + costs only; no per-EIP stats/rank.

Complete A9Garage in parallel; document inputs/outputs/intermediate behavior/permitted acquisition. Must not delay Phases 1–6; findings in final PR report. Scope expansion only after compatibility evaluation.

### Phase 8 — Integrated acceptance

Before/after coverage matrix for 276 unlocked cars (fixtures + disposable accounts; **no tw5126 mutation**). Full unit, build, disposable PG integration, Playwright, cross-workspace parity, visual acceptance. Kimera 2/0/2/1 with known vs unknown regulars.

## Safeguards (global)

- Evidence levels for rank stay distinct; `rank_validated` remains false/unset for ingested references.
- No silent personal catalog rewrite; post-merge refresh is a separate read-only preview + operator authorization.
- Preserve live 5545, Auction ETL 5544, Colima, RC1, sealed backups, research `de8f2b5`, tw5126 fingerprint.
- UI 5191 / API 8791 / PG 5556 for acceptance only.
- No RC2 tag or live cutover.

## Non-goals

Generic UI redesign; experimental arbitrary-build rank solver; inventing EIP stat effects; rewriting personal configurations.
