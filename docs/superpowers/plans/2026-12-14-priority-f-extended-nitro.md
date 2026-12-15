# Priority F (#91) — Extended EVO + nitro modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or executing-plans. Steps use checkbox syntax.

**Goal:** Update #91 against main `66a237c` so extended EVO exposes first-class ground/air/corrected-real-air speeds and per-mode nitro speeds under the locked Option 1/2/withhold policy, producing a shared disclosure shape ready for Details/Compare/Export.

**Architecture:** Extend `evo-extended-effects.js` to derive mode absolute speeds when semantics are established (ASEC additive); keep A9 Lab 0.72 path withheld as reference-only until productized. Wire disclosure into existing `EvoTuningPanels` extended panel. No new PR.

**Tech Stack:** Node tests, existing evo-evaluate / evo-reference, React panel already on #91.

## Global Constraints

- Base main `66a237c`; update existing #91 branch only.
- MPH-first display; store/compare in km/h internally where evaluator does.
- Unknown ≠ zero; identical mode speeds OK.
- No airborne×shockwave invention; no silent gold-max substitution.
- Preserve Shelby cast-iron / SF90 Manual paths; EVO 42/43 immutable.
- Freezes: tw5126, Tier A, Venom separate.

---

### Task 1: Merge main into #91 and confirm green baseline

**Files:** worktree `/tmp/gl-post85-evo-effects` branch `feat/post85-evo-extended-effects` (or current #91 branch name)

- [ ] **Step 1:** `git fetch origin && git merge origin/main`
- [ ] **Step 2:** `node --test tests/evo-extended-effects.test.js`
- [ ] **Step 3:** Resolve conflicts if any; commit merge

### Task 2: Nitro mode absolute speed derivation (TDD)

**Files:**
- Modify: `src/evo-extended-effects.js`
- Test: `tests/evo-extended-effects.test.js`

**Interfaces:**
- Produces: `deriveNitroModeSpeeds({ groundKmh, nitroNode, encoding })` → `{ mode, absoluteKmh, boostKmh, availability, encoding }`
- Produces: `buildExtendedEffectsDisclosure(...)` includes `speedBreakdown` with ground/air/realAir + `nitroModes[]`

- [ ] **Step 1:** Failing tests — ASEC encoding: ground 299.9 + boost 13.1 → absolute 313.0 for each mode when boosts equal; boost-over-ground 13.1; gold-max vs tuned deltas when both sides present
- [ ] **Step 2:** Failing test — unknown boost → mode `reference_only` or `unavailable`, not 0
- [ ] **Step 3:** Failing test — `encoding: 'a9_lab_unproductized'` → reference_only even if boost numeric
- [ ] **Step 4:** Implement derivation + disclosure fields
- [ ] **Step 5:** Pass tests; commit

### Task 3: Wire evaluator encoding hint + panel labels

**Files:**
- Modify: `src/evo-evaluate.js` (pass provider/encoding into disclosure)
- Modify: `src/EvoTuningPanels.jsx` (Speed & Aerodynamics section: ground / max air / corrected real air; nitro table)

- [ ] **Step 1:** Map ASEC bundles → `additive_boost`; A9 → `a9_lab_unproductized` until Lab formula lands
- [ ] **Step 2:** Panel shows MPH, boost column, original vs tuned when available
- [ ] **Step 3:** Unit/UI tests or disposable e2e smoke if present
- [ ] **Step 4:** Commit; push; update PR body with audited matrix

### Task 4: Gates before merge authorization

- [ ] Exact head SHA, CI, GG, Bugbot+Security review comments
- [ ] Matrix in PR body matches audited table
- [ ] **Do not merge** until operator authorizes
