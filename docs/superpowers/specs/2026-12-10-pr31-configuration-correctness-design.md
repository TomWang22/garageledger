# PR #31 Design: Configuration correctness and integrated editing

**Date:** 2026-12-10  
**Baseline:** post-PR #30 (`05ea23f` / current `main`)  
**Prior audit:** `docs/superpowers/specs/2026-12-10-config-calculation-feasibility-audit.md`  
**Live personal-garage:** revision **4** (immutable; acceptance on isolated copies only)  
**Representative case:** Alfa Romeo Giulia GTAm (`alfa-romeo-giulia-gtam`)

## Problem

Collection “Calculated” today often means **selected star-profile reference endpoint**, not **player-installed configuration**. Empty `parts: {}` is treated as “all EIPs installed” (`deriveMissingEpics` → `missing: {}`). Giulia shows this clearly:

| Fact | Value |
|---|---|
| Owned stars | 5 |
| Selected reference profile (`upgStar`) | 4 |
| Installed parts | **unknown** (`{}`) |
| Manual rank | 2844 (preserved) |
| 4★ reference | rank 2386 · 191.942 mph |
| No-EIP | rank 2761 · 194.365 mph |
| Gold-max | rank 2895 · 195.110 mph · cost 8,607,360 |
| EIP slots at 5★ | 2 per attribute |
| Tracker | 194.8 mph (separate unverified observation) |

PR #31 must make configuration semantics honest, reclassify misleading candidates, gate rank effects correctly, and expose one Collection-native editor — **without** a speculative per-part solver.

## Non-goals

- No per-stage / per-EIP performance solver or invented equal coefficients  
- No inferring installed parts from manual rank  
- No artwork production, Overview/Investment redesign, unrelated features  
- No mutation of live personal-garage rev 4, validation rev 9, local rev 1  
- No RC1 / PostgreSQL 5545 / Auction ETL 5544 changes  
- No auto-confirm configurations; no overwrite of raw tracker captures  
- No automatic promotion of calculated performance to verified  

---

## 1. Configuration semantics

### Parts meaning (breaking honesty fix)

| Representation | Meaning |
|---|---|
| Attribute field **absent** or `null` | **Unknown** |
| Integer **0** | Explicit zero installed |
| Integer **> 0** | Explicit positive installed count |
| Entire `parts == null` or `parts == {}` | **Unknown installed configuration** (all attributes unknown) |

**Change:** `deriveMissingEpics` must **fail closed** on absent/empty parts (`Unknown installed configuration`). It must **not** return `missing: {}` (all EIPs installed).

Stock remains a special case only when the operator (or confirmation tooling) has recorded explicit zeros — not when parts are empty.

### Three independent axes

| Axis | Field | Role |
|---|---|---|
| Owned stars | `raw.star` | Ownership ceiling |
| Selected reference profile | `raw.upgStar` | Which catalog endpoint to compare / estimate against |
| Installed regular stages | `parts[attr].stage` | Actual install (unknown / 0 / N) |

Common, rare, and epic counts remain independently editable per attribute. Catalog star-profile package counts define **slot limits and endpoint identity**, not silent fill-ins for unknowns.

### Credit / parts accounting

`investment()` / remaining-cost helpers stay independent of performance calculability. Unknown parts → remaining credits/parts stay **null** (incomplete), never invented.

---

## 2. Evidence classification

Keep these axes **independent** (never collapse into one boolean):

| Axis | Meaning |
|---|---|
| Calculation evidence | Exact endpoint / installed calc / estimate / unsupported |
| Configuration completeness | Unknown / partial / fully known package |
| Confirmation provenance | Unconfirmed / acceptance tooling pending / operator confirmed |
| Performance verification | Unverified vs verified current observation |
| Candidate freshness | Revision + release alignment |

Introduce an explicit calculation-evidence class for Collection / Compare / Refresh (read-time classifier + write-time stamps on new candidates). Do **not** equate catalog arithmetic with confirmed applicability to the user’s build.

| Class | Meaning | When |
|---|---|---|
| **Exact Reference Endpoint** | Stats equal a published stock / star-profile / no-EIP / gold-max endpoint **and** recorded installed parts are fully known and package-consistent with that endpoint | Calculator `direct_endpoint` + parts authorize the package. Does **not** establish actual in-game installation or operator confirmation. |
| **Installed-Configuration Calculation** | Stats derived from known installed parts via validated effect subtraction (or future validated increments) | `profile_endpoint_minus_validated_effects` with `stat_validated` + `rank_validated` as required |
| **Reference-Profile Estimate** | Stats from selected `upgStar` (or explicit estimate action) **without** claiming installed-parts applicability | Empty/unknown parts, incomplete parts, or explicit “estimate from profile”. Never present as installed-configuration calculation. |
| **Tracker Observation** | Website display capture (unit-resolved per PR #30) | Existing tracker path |
| **Unsupported** | No honest performance numbers for this installed mix | Arbitrary mid-package configs; missing validated effects; blockers |

Labels must stay **Unverified** for all calculated/estimate classes. Verified remains observation-only. The **227** acceptance-tooling package-consistent configs remain visibly **Pending confirmation**.

### Historical candidates (263) — reclassification, not coverage theater

Read-only audit of personal-garage rev 4 under ASEC-only, **no writes**:

| Proposed class | Count | Notes |
|---|---:|---|
| Exact Reference Endpoint | **227** | 70 stock + 149 star-profile + 8 no-EIP; parts fully known and package-consistent with stamped endpoint |
| Reference-Profile Estimate | **36** | Empty `parts`; includes Giulia. Of these, **23** have EIP slots > 0 at selected profile (old “all EIP” implication was actively wrong) |
| No revision-aligned candidate | **13** | Auto falls to tracker / unavailable |
| Installed-Configuration Calculation | **0** | No validated catalog effects garage-wide |
| **Former headline “263 calculated”** | — | **Retire as a correctness metric.** Prefer Exact / Estimate / Tracker / Unsupported tallies |

**Preservation rule:** Do not delete or rewrite stored `quickCandidate` blobs on live PG. Reclassify at **display / Auto resolution** time. Optional non-mutating metadata may be attached only on isolated acceptance copies or on future explicit Refresh writes.

Acceptance-tooling confirmations among the 227 remain **Pending confirmation** (`acceptance_tooling_*`) — Exact Endpoint ≠ operator-confirmed.

Retire “263 calculated” as a **correctness** headline. Retain **candidate availability** as a separately labeled metric (revision-aligned candidates still present).

### Auto preference order (approved)

1. Compatible **verified current** observation  
2. Supported **installed-configuration calculation**  
3. Package-consistent **reference endpoint**, with confirmation status disclosed  
4. Revision-aligned **tracker** observation  
5. **Reference-profile estimate**, with unknown installed configuration clearly disclosed  
6. Unavailable  

Prefer compatible tracker evidence over an empty-parts reference-profile estimate when presenting personal configuration performance. Keep explicit Reference and Tracker modes accessible. Measure and report the revised Auto source distribution; do not force prior 263/13 counts.

---

## 3. Calculation safeguards

### Endpoints (unchanged capability)

Support exact: stock, star-profile N (full package), no-EIP, gold-max.

### Fail closed

- Empty/unknown parts → no Installed-Configuration Calculation; Refresh may offer **Reference-Profile Estimate** only as an explicit operator choice  
- Partial EIP without validated effects → null stats for affected fields  
- Arbitrary stage/common/rare mixes that are not a published endpoint → Unsupported (preview shows blockers; no invented stats)  
- Never invent equal per-EIP effects as confirmed  
- Never infer parts from `manualRank`  
- Never emit unsupported rank values  

### `rank_validated` gate

**Bug:** `effectsFromReference` sets `validated: e.stat_validated === true` only; `calculateConfiguration` then subtracts `rankContribution` whenever every ordered effect has an integer rank contribution, without requiring rank validation.

**Fix:**

1. Effect records carry independent `statValidated` / `rankValidated` (or refuse rank contribution unless `rank_validated === true`).  
2. Rank may be subtracted only when every applied effect has `rank_validated === true` and integer `rank_gain`.  
3. Stat subtraction still requires `stat_validated === true`.  
4. Tests cover: stat-only validated → performance OK, rank null; both validated → both apply; unvalidated → neither confirmed.

### Provenance on write

New/refreshed candidates stamp:

- `evidenceClass`: one of the five classes  
- Existing `provenance[]` methods retained  
- `partsFingerprint` or explicit `installedAuthorized: boolean` so later edits can detect staleness beyond revision  

---

## 4. Integrated per-car editor

### Placement

Collection card **Edit** opens a per-car **Configuration** panel/modal (compose existing Parts + Quick Config + investment preview). Keep My Garage → Parts / Quick config tabs as advanced/batch surfaces; do not duplicate the data model.

### Editor contents

1. Owned stars (display + constrained edit if already supported)  
2. Selected reference profile (`upgStar`)  
3. Installed stage / common / rare / epic per attribute — blank = unknown, 0 = zero  
4. Slot limits from catalog star profile at **owned** / selected stars (epic limits; stage/common/rare package maxima where defined)  
5. Preview pane:  
   - Evidence class badge  
   - Supported performance fields only (else “—”)  
   - Remaining credits / remaining parts via existing `investment()` when authorized  
6. Comparison strip (separate columns, never mixed): Tracker · Active candidate · Selected profile reference · No-EIP · Gold-max  
7. Primary action: **Review & confirm** → commits parts via `updateParts` (revision bump, stale verified current) after explicit confirm  

### Confirm flow

1. Diff draft vs saved parts (unknown vs zero called out).  
2. Show post-save candidate plan: Exact / Estimate / Unsupported / blocked reason.  
3. Optional checkbox: “Also write a fresh candidate for this revision” (default on when Exact or explicit Estimate).  
4. Confirm → `updateParts` → optional `applyCandidateRefresh` for that car only.  
5. Never mark verified.

---

## 5. Candidate lifecycle

| Event | Behavior |
|---|---|
| Parts confirm | Revision ++; prior candidate no longer revision-aligned (not “current”) |
| Fresh candidate write | Only when plan is Exact Reference Endpoint, Installed-Configuration Calculation, or explicit Reference-Profile Estimate |
| Unsupported fields | Remain null / unknown in candidate stats |
| Empty parts after semantics fix | Refresh batch **blocks** installed-path; estimate path requires explicit opt-in |
| Historical 36 empty-parts candidates | Keep on disk; Auto/display label as Reference-Profile Estimate until operator edits/refreshes |
| Manual rank | Preserve; performance-only when rank not authorized |

Auto preference order (approved):

1. Compatible verified current observation  
2. Supported installed-configuration calculation  
3. Package-consistent reference endpoint (with confirmation status)  
4. Revision-aligned tracker observation  
5. Reference-profile estimate (unknown installs disclosed)  
6. Unavailable  

Prefer tracker over empty-parts reference-profile estimate for Auto personal performance.  

---

## 6. Experimental effect-data framework

Lightweight, **private**, separate from production calculation.

### Format (extend `effect-evidence.js`)

Before/after observation of a **single** upgrade transition (one stage step **or** one EIP slot), scoped by:

- `carId`, `gameVersion`, `profile` (owned/selected stars context)  
- `attribute`, `transitionKind`: `stage` \| `common` \| `rare` \| `epic`  
- `slotOrLevel` (1-based for EIP; stage index for regular)  
- `before` / `after`: full positive `{rank, top_speed_mph, acceleration, handling, nitro}`  
- Guards: `standardBaselineConfirmed`, `modifiersInactive`, only the target attribute’s performance fields change for EIP; document multi-stat stage transitions explicitly  
- `evidenceId`, `recordedAt`, `notes`

`validateEffectEvidence` continues to return `validated: false` always. Promotion to catalog `epic_effects` / future stage effects remains a **reviewed acquisition** step (`acquisition-review` private proposals only).

### PR #31 scope for this framework

- Schema + validation helpers + unit tests  
- Optional private proposal builder hook  
- **No** UI to drive production calc from experimental data  
- **No** coefficients, solver, or auto-ingest into `epic_effects`

---

## 7. Giulia acceptance (isolated copy)

| Check | Expectation |
|---|---|
| Parts empty | Installed configuration **unknown**; not all-EIP |
| Display of existing candidate | **Reference-Profile Estimate** · 191.9 mph · profile 4 · Unverified |
| Manual rank | 2844 preserved |
| Comparisons visible | Tracker 194.8 · Profile4 191.942 · No-EIP 194.365 · Gold 195.110 / 2895 / 8.61M |
| Refresh without parts | Installed-path blocked; estimate only if explicitly chosen |
| Editor | Can enter stage/common/rare/EIP with unknown≠zero; preview Unsupported or Exact only when package matches |
| Live PG rev 4 | Unchanged |

---

## 8. Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Keep empty-parts = all EIP | Dishonest; contradicts operator requirement |
| Wipe all 263 candidates | Destroys provenance; unnecessary if reclassified |
| Preserve “263 calculated” headline | Misleading coverage theater |
| Ship uniform EIP averages as Exact | Forbidden by QUICK-CONFIG / audit |
| Infer parts from rank 2844 | Explicitly out of scope |
| New parallel parts schema | Duplicate model; reuse `parts` / `upgStar` / `star` |

---

## 9. Open implementation notes

- Collection Edit today navigates toward Parts/search; PR #31 replaces that with the integrated editor entry point.  
- Batch Refresh must gain an explicit estimate opt-in (default: installed-path only → empty parts blocked).  
- Bulk-edit “Load profile candidate” should respect evidence class (do not load Estimate as if Exact installed).  
