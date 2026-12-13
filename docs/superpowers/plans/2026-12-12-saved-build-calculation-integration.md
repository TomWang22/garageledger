# Saved-build calculation integration (PR #58) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After Calculated Save (no attestation), Collection/Compare/Investment/rank-sort show the same supported saved-build performance and costs as Custom Build — without treating calculation as verification or letting stale `manualRank` masquerade as current rank.

**Architecture:** Derive-at-read `resolveSavedBuild` reuses Custom Build engines (reference-rank, endpoints, estimates, caps, remaining-cost). Wire Collection Auto/Calculated, `resolveGarageRank`, Compare, and Investment through that resolver. Strip observation attestation from ordinary Calculated/Manual save confirmation.

**Tech Stack:** Existing React/JS modules under `src/`, `node:test` fixtures, disposable PG on 5556, Playwright on 5191/8791. Base main `d0fbb02`.

## Global Constraints

- Base: cumulative main `d0fbb02`. No calculator math reopen; no fabricated EIP effects; `rank_validated` unset.
- No tw5126 automated mutation/credential changes; preserve operator Kimera dirty/saved state; no historical import overwrite.
- Preserve PR #56–57 hydration / empty PG overwrite safeguards; Asphalt formatting; estimate pref.
- Isolated **5191 / 8791 / 5556** only; never mutate live **5545** or ETL **5544**; preserve Colima, RC1, research `de8f2b5`, sealed backups.
- No RC2 tag or permanent cutover. Implementation starts only after design/plan review approval.

**Spec:** `docs/superpowers/specs/2026-12-12-saved-build-calculation-integration-design.md`

## File map

| File | Responsibility |
|------|----------------|
| Create `src/saved-build-resolution.js` | Shared derive-at-read resolver + fingerprints + per-metric cells |
| Modify `src/collection-display.js` | Auto/Calculated consume saved-build; per-metric pack |
| Modify `src/collection-rank.js` | Align garage rank/sort with saved-build; demote stale `manualRank` |
| Modify `src/stat-display.js` / `StatDisplay.jsx` | Per-metric Estimated; Imported rank secondary only |
| Modify `src/VehicleCard.jsx` / `CollectionTable.jsx` | Disclosure labels; Stale tracker vs shown source |
| Modify `src/compare-modes.js` / `compare-resolution.js` | Compare sides use shared resolver |
| Modify `src/CustomBuildPanels.jsx` / `ConfigurationEditor.jsx` | Ordinary save confirmation without observation attestation |
| Modify `src/performance-source.js` | Confirm plan notes / helpers if needed (no arithmetic fork) |
| Touch Investment/Analytics callers only as needed for parts/cost completeness | No verification promotion |
| Create `tests/saved-build-resolution.test.js` | Unit matrix + Kimera 2/0/2/1 and +1 accel |
| Create/extend `tests/kimera-pr58-acceptance.test.js` | End-to-end fixture acceptance |
| Extend collection-display / collection-rank / compare / save UX tests | Regression |
| Optional e2e disposable Playwright | Save → Collection without attestation |

---

### Task 1: Saved-build resolver (pure)

**Files:**
- Create: `src/saved-build-resolution.js`
- Test: `tests/saved-build-resolution.test.js`
- Consumes: `src/reference-rank.js`, `src/custom-build-view.js` (`buildPerformanceRows` / assemble helpers), `src/custom-build-estimate.js`, `src/custom-build-costs.js`, `src/owned-star-slot-limits.js`, `src/custom-build-estimate-pref.js` (read pref at call site)

**Interfaces:**
- Produces: `resolveSavedBuild(car, catalog, { estimateEnabled })` → `{ metrics: { top_speed_mph, acceleration, handling, nitro }, rank, remaining, fingerprints, disclosures, unsupportedReasons }` with per-metric `{ value, basis, estimated }`
- Produces: `configurationFingerprint(car)`, `catalogFingerprint(reference)` (stable strings)

- [ ] **Step 1: Write failing tests** for Kimera-shaped fixture 2/0/2/1 → rank 3064, stats 185 / 80.18 / 78.18 / 56.41 estimated (pref on); estimates off → nitro unavailable or non-estimated withheld per engine rules; +1 accel EIP → 3081 / 80.58 estimated / remaining credits 360000; EVO/OC unsupported; incomplete parts partial metrics.

- [ ] **Step 2: Run tests — expect fail**

```bash
node --test tests/saved-build-resolution.test.js
```

- [ ] **Step 3: Implement `resolveSavedBuild` by calling existing engines only** (no duplicated rank/stat/cost arithmetic). Prefer assembling from the same functions Custom Build Calculated uses for live preview.

- [ ] **Step 4: Re-run tests — expect pass**

- [ ] **Step 5: Commit**

```bash
git add src/saved-build-resolution.js tests/saved-build-resolution.test.js
git commit -m "$(cat <<'EOF'
feat(saved-build): add derive-at-read resolution from Custom Build engines

EOF
)"
```

---

### Task 2: Collection per-metric integration + garage rank alignment

**Files:**
- Modify: `src/collection-display.js`
- Modify: `src/collection-rank.js`
- Modify: `src/stat-display.js`, `src/StatDisplay.jsx` as needed
- Modify: `src/VehicleCard.jsx`, `src/CollectionTable.jsx` (disclosure / stale badge)
- Test: `tests/collection-display.test.js`, `tests/collection-rank.test.js` (or create if missing), extend `tests/stat-display*.test.js`

**Interfaces:**
- Consumes: `resolveSavedBuild`
- Produces: `resolveCollectionStats` returns per-metric bases; incomplete one metric ≠ blank card; Auto prefers saved-build over stale tracker/import
- Produces: `resolveGarageRank` prefers saved-build calculated rank over stale `manualRank`; secondary Imported disclosure preserved

- [ ] **Step 1: Write failing tests** — after parts save 2/0/2/1 without observation: Auto/Calculated show calculated stats; garage rank/sort source calculated not Imported; `manualRank` still 3064 on car; revision-stale tracker does not supply stats; +1 accel → 3081 sort/disclosure.

- [ ] **Step 2: Run targeted tests — expect fail**

- [ ] **Step 3: Wire Collection + `resolveGarageRank` to shared resolver; demote stale import for current-build rank**

- [ ] **Step 4: Run targeted tests — expect pass**

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
feat(collection): surface saved-build calc and align garage rank policy

EOF
)"
```

---

### Task 3: Compare + Investment + Analytics consistency

**Files:**
- Modify: `src/compare-modes.js`, `src/compare-resolution.js` (and heatmap helpers if separate)
- Modify Investment/Analytics call sites only if they incorrectly treat calc as verified or ignore saved parts
- Test: compare tests + investment remaining tests for Kimera remaining 540000 / 3 epic and 360000 after +1 accel

**Interfaces:**
- Consumes: `resolveSavedBuild` / updated `resolveCollectionStats`
- Produces: Compare calculated/auto sides match Collection; Investment remaining from saved parts + existing cost engine

- [ ] **Step 1: Write failing Compare/Investment assertions for both Kimera configs**

- [ ] **Step 2: Implement wiring — no new cost arithmetic**

- [ ] **Step 3: Run tests — expect pass**

- [ ] **Step 4: Commit**

```bash
git commit -m "$(cat <<'EOF'
feat(compare): use saved-build resolver; keep investment on saved parts

EOF
)"
```

---

### Task 4: Ordinary save confirmation without observation attestation

**Files:**
- Modify: `src/CustomBuildPanels.jsx` (`SaveConfirmation`)
- Modify: `src/ConfigurationEditor.jsx` (Calculated/Manual confirm flow)
- Optionally: `src/performance-source.js` notes only
- Test: `tests/performance-source.test.js`, configuration-editor / custom-build save UX tests

**Interfaces:**
- Ordinary Calculated confirm: config diff + calculated result + remaining cost; **no** prefilled historical observation checkbox
- Advanced/explicit path retains `recordInGameConfirmation` / `parts_and_stats`
- Manual ordinary save still writes `manual_performance` without mandatory confirmation

- [ ] **Step 1: Write failing UX/unit tests for Calculated save without observation UI on ordinary confirm**

- [ ] **Step 2: Implement confirmation redesign; keep Advanced evidence**

- [ ] **Step 3: Run tests — expect pass**

- [ ] **Step 4: Commit**

```bash
git commit -m "$(cat <<'EOF'
fix(custom-build): make ordinary Calculated/Manual save configuration-centric

EOF
)"
```

---

### Task 5: Kimera PR #58 acceptance fixture + reload

**Files:**
- Create: `tests/kimera-pr58-acceptance.test.js`
- Fixture: sanitized workspace-schema car + catalog slice (no personal secrets)
- Optional: disposable Playwright covering Save → Collection (5556 only)

**Acceptance checklist (must all pass):**

- [ ] Open/configure Kimera 5/5 regulars-maxed EIPs 2/0/2/1, Calculated, save **without** observations
- [ ] Persist (in-memory fixture and/or disposable PG) + reload
- [ ] Collection: rank 3064 calculated, 185 mph, 80.18, 78.18, 56.41 Estimated
- [ ] Compare agrees
- [ ] Investment: 3 epics, 540 000 credits
- [ ] `manualRank` remains 3064 but does **not** control calculated-mode sorting / current rank disclosure
- [ ] Add one accel EIP → rank 3081, accel 80.58 Estimated, remaining 360 000; `manualRank` still 3064
- [ ] Matrix extras: incomplete, conflicts, missing rk, EVO/OC, estimates off, Manual, Imported, stale obs

- [ ] **Step 1: Author fixture + failing acceptance test**

- [ ] **Step 2: Implement any remaining glue until green**

- [ ] **Step 3: Full unit suite + build**

```bash
npm test && npm run build
```

- [ ] **Step 4: Disposable PG integration / Playwright as applicable (5556 only)**

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
test(pr58): Kimera saved-build Collection/Compare/Investment acceptance

EOF
)"
```

---

### Task 6: PR gates and leave-state

- [ ] Full unit suite green; production build; disposable PG integration; Playwright regression
- [ ] Desktop/mobile visual: Calculated save confirm (no obs attestation); Collection Kimera card; Compare; Investment
- [ ] Product CI + GitGuardian pass
- [ ] Independent review: no unresolved correctness/persistence defects
- [ ] Do **not** mutate tw5126 / 5545 / 5544; preserve sealed backups / `de8f2b5`
- [ ] Keep 5191/8791/5556 on verified main until merge authorization
- [ ] Open PR #58 with design+plan linked; **stop for merge authorization**

## Cross-workspace acceptance criteria (review checklist)

| # | Criterion | Pass |
|---|-----------|------|
| A1 | Saved Calculated config supplies supported stats/rank to Collection without attestation | |
| A2 | Compare matches Collection for same car/mode | |
| A3 | Investment remaining matches cost engine for saved parts | |
| A4 | Analytics treats calc as config completeness, not verification | |
| A5 | Per-metric: one unavailable metric does not blank others | |
| A6 | Stale tracker/import preserved but demoted for current-build Auto/Calculated | |
| A7 | Visible rank ≡ sort rank ≡ disclosure under selected mode | |
| A8 | Kimera 2/0/2/1 and +1 accel cases (3064→3081) both pass with `manualRank` 3064 retained | |
| A9 | Ordinary Calculated/Manual save has no mandatory observation attestation | |
| A10 | PR #56 formatting + estimate pref honored; `rank_validated` unset | |
| A11 | #56–57 persistence safeguards intact; no live/ETL/sealed/research damage | |

## Source-precedence matrix (plan copy)

See design § “Source-precedence matrix”. Implementers must not invent a second ladder in Compare or sort.

## Risk notes

- **PG vs browser dirty:** Operator Kimera may not yet be in PostgreSQL. Acceptance uses fixtures/disposables; never overwrite tw5126 to “fix.”
- **Legacy `quickCandidate`:** Leave Refresh path working; Collection Auto for Custom Build mixes must not require validated-effects legacy success.
- **Identical 3064 ranks:** Second config (3081) is mandatory to prove demotion of `manualRank`.
