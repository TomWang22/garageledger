# PR #30 Implementation Plan — Policy persistence + tracker speed units

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist Collection reference policy across reload and fix tracker speed display via corroborated unit resolution without regenerating candidates or mutating live personal-garage.

**Architecture:** Workspace-scoped localStorage prefs for catalog policy; exact release matching retained with a narrow conflict-free equivalence path; `candidateFields` uses `resolveSpeedEndpoints` for ordinary displayed top speed only.

**Tech Stack:** React (Vite), Node test runner, Playwright/Chrome for browser acceptance, PostgreSQL workspace copies via existing `/dev/workspace` API (read-only against live rev 4).

## Global Constraints

- Baseline: `3938b1d`
- Live personal-garage revision 4, validation 9, local 1 unchanged
- No candidate regeneration; no parts/confirmation/capture/rank writes to live PG
- Preserve RC1, PG 5545, Auction ETL 5544
- No artwork / Overview / Investment redesign / storage rewrite / solver

---

### Task 1: Catalog policy preference module + exact-match preservation tests

**Files:**
- Create: `src/catalog-policy-pref.js`
- Modify: `tests/catalog-policy.test.js` (or create `tests/catalog-policy-pref.test.js`)
- Test: `tests/catalog-policy-pref.test.js`

**Interfaces:**
- Produces: `catalogPolicyPrefKey(workspaceId)`, `readCatalogPolicy(workspaceId, storage)`, `writeCatalogPolicy(policy, workspaceId, storage)`, `shouldOfferAsecRecovery({workspaceId, policyUnset, hasAsecAlignedCandidates})`

- [ ] **Step 1: Write failing tests** for key scoping, round-trip, invalid → default `merged_strict`, recovery gate true only for personal-garage + unset + ASEC candidates.

- [ ] **Step 2: Implement pref helpers** validating against `CATALOG_POLICIES`.

- [ ] **Step 3: Commit** `test: catalog policy preference helpers`

---

### Task 2: Wire persistence + visible Collection/Compare policy UI + one-time ASEC banner

**Files:**
- Modify: `src/main.jsx` (init/write policy from pref; pass workspaceId)
- Modify: `src/CollectionPage.jsx` (toolbar select + recovery banner)
- Modify: `src/CompareWorkspace.jsx` (show active policy)
- Modify: `src/style.css` (minimal banner/toolbar styles)
- Test: `tests/collection-display.test.js` unchanged for exact match; add pref integration test if needed

- [ ] **Step 1: Initialize** `catalogPolicy` from `readCatalogPolicy(workspaceId)` and wrap setter to `writeCatalogPolicy`.

- [ ] **Step 2: Collection toolbar** policy select outside Refresh; banner when `shouldOfferAsecRecovery`.

- [ ] **Step 3: Compare** shows `CATALOG_POLICY_LABELS[catalogPolicy]` (pass prop from main).

- [ ] **Step 4: Commit** `feat: persist and surface Collection catalog policy`

---

### Task 3: Narrow conflict-free equivalence (optional path)

**Files:**
- Modify: `src/collection-display.js` (`compatibleQuickCandidate`)
- Test: `tests/collection-display.test.js`

**Interfaces:**
- Equivalence only when: exact fail AND `!ref.raw?.calculation_blocked` AND `!(ref.raw?.conflicts?.length)` AND `qc.release` equals exactly one `source_releases[].release_id`. Provenance must remain candidate release; never rewrite qc.

- [ ] **Step 1: Failing tests** — conflicted merged ref rejects ASEC qc; conflict-free multi-source accepts with same qc object; exact match still preferred.

- [ ] **Step 2: Implement** helper `releaseCompatible(qc, ref)` used by `compatibleQuickCandidate`.

- [ ] **Step 3: Commit** `fix: narrow conflict-free candidate release equivalence`

---

### Task 4: Corroborated tracker speed in candidateFields

**Files:**
- Modify: `src/display-capture.js`
- Modify: `src/collection-display.js` (pass catalog into candidateFields)
- Modify: `src/compare-modes.js` (pass catalog)
- Modify: `src/Workspaces.jsx` Review if it displays speeds
- Modify: `src/speed-units.js` only if tolerance option needed (prefer wrapper in display-capture)
- Test: `tests/display-capture.test.js`, `tests/speed-units.test.js`

- [ ] **Step 1: Failing fixtures** — false KM/H + catalog mph → ~201; genuine KM/H → convert once; ambiguous → null; additional ignored for ordinary top speed; mixed endpoints independent.

- [ ] **Step 2: Implement** `resolveTrackerDisplayedMph(capture, referenceMphValues)` and wire `candidateFields(car, {catalog})`.

- [ ] **Step 3: Update call sites** to pass catalog.

- [ ] **Step 4: Commit** `fix: corroborate tracker top-speed units via catalog endpoints`

---

### Task 5: Garage-wide remediation report (read-only)

**Files:**
- Create: `tools/pr30_tracker_speed_audit.mjs`
- Create: `private/hci-audit-2026-12-10/pr30-speed-remediation/report.json` (generated, gitignored if private)

- [ ] **Step 1: Script** reads isolated workspace copy or PG snapshot read-only; endpoint-level tallies; never writes workspaces.

- [ ] **Step 2: Run** against isolated rev-4 copy; save report.

- [ ] **Step 3: Commit** tool + committed summary markdown under `docs/superpowers/specs/` if private is gitignored.

---

### Task 6: Amend NSX audit + unit/browser acceptance

**Files:**
- Modify: `docs/superpowers/specs/2026-12-10-nsx-1249-mph-audit.md`
- Create: `tools/pr30_browser_acceptance.mjs` (or extend existing Playwright harness)
- Fixtures in tests for conflict / mixed / genuine kmh / ambiguous / policy isolation

- [ ] **Step 1: Amend NSX doc** arithmetic vs unit correctness.

- [ ] **Step 2: Browser acceptance** on isolated `personal-garage-pr30` copy: policy persist, ASEC-only coverage, four-car rendered values, screenshots.

- [ ] **Step 3: Commit** docs + acceptance tool + screenshots under `private/hci-audit-…` or docs.

---

### Task 7: Open PR #30

- [ ] Verify live personal-garage still revision 4 via read-only SELECT.
- [ ] Push branch; `gh pr create` with summary, remediation report link, screenshots, test plan.
