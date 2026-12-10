# PR #31 Implementation Plan — Configuration correctness and integrated editing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make installed-configuration semantics honest (empty parts = unknown), classify evidence correctly, gate rank validation, and ship a Collection-native configuration editor — without a speculative solver or live personal-garage mutation.

**Architecture:** Fix `deriveMissingEpics` + `effectsFromReference` / rank application; add a pure evidence classifier used by Collection Auto and Refresh; compose Parts + Quick Config + investment preview into one Edit flow; stamp new candidates with `evidenceClass`; keep experimental effect evidence private and non-producing.

**Tech Stack:** React (Vite), existing `upgrade-effects` / `quick-config` / `refresh-candidates` / `analytics.investment`, Node test runner, Playwright acceptance on isolated workspace copies.

**Design:** `docs/superpowers/specs/2026-12-10-pr31-configuration-correctness-design.md`

## Global Constraints

- Baseline: current `main` (post-PR #30)
- Live personal-garage revision **4**, validation **9**, local **1** unchanged
- No auto-confirm; no raw tracker overwrite; no RC1 / PG 5545 / Auction ETL 5544 changes
- No artwork / Overview / Investment redesign / solver
- Acceptance only on isolated copies of personal-garage

### Expected candidate reclassification (read-time; live PG untouched)

| Class | Count |
|---|---:|
| Exact Reference Endpoint | 227 (70 stock + 149 star-profile + 8 no-EIP) |
| Reference-Profile Estimate | 36 (empty parts; includes Giulia) |
| No aligned candidate | 13 |
| Installed-Configuration Calculation | 0 |

Retire “263 calculated” as a correctness headline.

---

### Task 1: Empty-parts semantics + fail-closed missing EIP derivation

**Files:**
- Modify: `src/refresh-candidates.js` (`partsAbsent`, `deriveMissingEpics`)
- Test: `tests/refresh-candidates.test.js` (or create)

**Interfaces:**
- `deriveMissingEpics`: empty/absent parts → `{ok:false, reason:'Unknown installed configuration'}`
- Explicit epic integers (including 0) continue to compute `missing = limit − installed`
- Unknown epic field on a present parts object → fail closed

- [ ] **Step 1: Write failing tests** — `{}` / `null` fail; `{top_speed:{epic:0},…}` with limits yields full missing; partial null epic fails; profile 0 still ok with empty missing for stock path only when explicitly stock-authorized (document interaction with Refresh stock profile).

- [ ] **Step 2: Implement** fail-closed empty-parts behavior; remove all-EIP implication.

- [ ] **Step 3: Commit** `fix: treat empty parts as unknown installed configuration`

---

### Task 2: Evidence classifier + Collection Auto labeling

**Files:**
- Create: `src/configuration-evidence.js`
- Modify: `src/collection-display.js` (`resolveCollectionStats` / labels)
- Modify: `src/VehicleCard.jsx` (source labels)
- Test: `tests/configuration-evidence.test.js`

**Interfaces:**
- `classifyConfigurationEvidence(car, reference, {catalog})` → `{class, label, endpoint, installedAuthorized, reasons[]}`
- Classes: `exact_reference_endpoint` | `installed_configuration_calculation` | `reference_profile_estimate` | `tracker_observation` | `unsupported`
- Package consistency helpers for stock / star-profile / no-eip / gold-max
- Axes stay independent: calculation evidence ≠ confirmation provenance ≠ verification ≠ freshness
- Auto order: verified current → installed calc → package-consistent exact endpoint (show pending/operator status) → tracker → reference-profile estimate (disclose unknown installs) → unavailable
- Prefer tracker over empty-parts estimate for Auto personal performance
- Giulia fixture: empty parts + profile-4 candidate → `reference_profile_estimate`, not exact; Auto prefers tracker when present
- Retain candidate-availability metric separately from Exact/Estimate correctness tallies

- [ ] **Step 1: Failing tests** for Giulia + stock/no-eip/gold package matches + empty parts.

- [ ] **Step 2: Implement classifier**; wire Collection labels (“Reference-profile estimate”, “Exact reference endpoint”, …) while keeping Unverified.

- [ ] **Step 3: Commit** `feat: classify configuration evidence for Collection display`

---

### Task 3: Enforce `rank_validated` gate

**Files:**
- Modify: `src/quick-config.js` (`effectsFromReference`)
- Modify: `src/upgrade-effects.js` (rank subtraction path)
- Test: `tests/upgrade-effects.test.js` / `tests/quick-config.test.js`

- [ ] **Step 1: Failing tests** — `stat_validated` only → rank null; both validated → rank applied; unvalidated rank_gain ignored.

- [ ] **Step 2: Gate rank** on `rank_validated === true` independently of stat validation.

- [ ] **Step 3: Commit** `fix: require rank_validated before subtracting EIP rank effects`

---

### Task 4: Refresh lifecycle — installed path vs explicit estimate

**Files:**
- Modify: `src/refresh-candidates.js` (`planCandidateRefresh`, apply)
- Modify: `src/RefreshCandidatesDialog.jsx`
- Test: refresh plan tests

**Behavior:**
- Default batch = **installed path** only (empty parts blocked)
- Explicit opt-in: generate **Reference-Profile Estimate** from `upgStar` without claiming installed authorization
- Stamp `evidenceClass` (+ keep provenance) on written candidates
- Unsupported fields stay null; never promote verified

- [ ] **Step 1: Tests** for blocked empty parts, estimate opt-in row, evidenceClass stamp.

- [ ] **Step 2: Implement** plan modes + dialog checkbox/copy.

- [ ] **Step 3: Commit** `feat: separate installed refresh from explicit profile estimates`

---

### Task 5: Integrated Configuration editor from Collection Edit

**Files:**
- Create: `src/ConfigurationEditor.jsx` (+ thin `configuration-editor.js` helpers if needed)
- Modify: `src/CollectionPage.jsx` / `src/VehicleCard.jsx` / `src/main.jsx` (Edit entry)
- Reuse: Parts inputs, Quick Config preview, `investment()` from `analytics.js`
- Modify: `src/style.css` (minimal editor layout)
- Test: component/logic tests for draft unknown≠zero, confirm gate, preview class

**UI contract:**
- Owned stars, selected profile, stage/common/rare/epic by attribute with catalog limits
- Preview: evidence class, supported stats, remaining credits/parts
- Compare strip: Tracker · Candidate · Profile · No-EIP · Gold-max (separate)
- Confirm → `updateParts` → optional single-car candidate write

- [ ] **Step 1: Logic helpers + failing tests** for draft validation and preview class.

- [ ] **Step 2: Build editor UI**; wire Collection Edit to open it (keep Parts tab for advanced).

- [ ] **Step 3: Commit** `feat: Collection configuration editor with explicit confirm`

---

### Task 6: Experimental effect-evidence format (non-producing)

**Files:**
- Modify: `src/effect-evidence.js` (generalize transition kinds beyond EIP-only if needed)
- Modify: `src/acquisition-review.js` (private proposal builder only)
- Test: `tests/effect-evidence.test.js`
- Doc note in `docs/QUICK-CONFIG.md` (short pointer; no solver)

- [ ] **Step 1: Tests** for stage/EIP before-after records; always `validated:false`.

- [ ] **Step 2: Implement** schema/validation; ensure production calc paths ignore private proposals.

- [ ] **Step 3: Commit** `feat: experimental upgrade effect evidence format (private)`

---

### Task 7: Isolated acceptance — Giulia + garage-wide reclassification report

**Files:**
- Create: `tools/pr31_configuration_acceptance.mjs` (and/or browser script)
- Create: `docs/superpowers/specs/2026-12-10-pr31-candidate-reclassification-report.md` (generated or hand-filled from tool)

- [ ] **Step 1: Read-only tally tool** reproducing Exact 227 / Estimate 36 / None 13 on a copy.

- [ ] **Step 2: Browser acceptance** on isolated personal-garage copy:
  - Giulia labeled Reference-profile estimate · 191.9 · manual 2844 preserved
  - Empty parts ≠ all EIP
  - Editor unknown≠zero; confirm required
  - Tracker 194.8 separate
  - Gold-max / no-EIP / cost references visible
  - Live rev 4 untouched

- [ ] **Step 3: Open PR #31** with design + plan + report; no live PG writes.

---

## Done when

- Empty parts mean unknown everywhere Refresh/classifier care about  
- Collection no longer presents empty-parts profile endpoints as installed-config “Calculated”  
- Rank effects require `rank_validated`  
- Configuration editor reachable from Collection Edit with confirm-before-write  
- Experimental evidence cannot drive production stats  
- Giulia acceptance passes on an isolated copy; live revision 4 unchanged  
