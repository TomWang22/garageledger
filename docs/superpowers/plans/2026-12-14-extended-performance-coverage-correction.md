# Extended Performance Coverage + Correction Panel Implementation Plan

> **For agentic workers:** subagent-driven-development or executing-plans.

**Goal:** Recover whole-garage extended performance through `resolvePerformanceSnapshot`, productize established A9/ASEC derivations with fixtures, polish Details, and add Option C focused per-metric correction with A9/ASEC guidance — without merging until authorized.

**Architecture:** New `performance-corrections.js` store + fingerprint; audit script (read-only); expand `evo-extended-effects` / Standard reference path; wire corrections into `resolvePerformanceSnapshot`; `PerformanceCorrectionPanel.jsx` from Details; Details CSS polish.

**Tech Stack:** Existing React + node:test + Playwright disposable; PG 5556 read-only for audit.

## Global Constraints

- Base `287520b`; stack on new branch; no merge without auth.
- Preserve tw5126 WC/credentials, Manual Shelby, BP, artwork, Tier A, EVO 42/43, #80.
- No migration, publication, enrichment, RC2, cutover. Venom F5 separate.
- Unknown ≠ zero; reference-only ≠ calculated; no silent A9↔ASEC package switch.
- Corrections do not force whole-vehicle Manual mode.
- Disposable accounts for mutation e2e.

### Task 1: Read-only coverage audit

**Files:** Create `scripts/extended-performance-coverage-audit.mjs`; output under `tmp/extended-perf-coverage/`.

- [ ] Query 5556 personal garage unlocked cars (read-only).
- [ ] For each car run `resolvePerformanceSnapshot` (current main).
- [ ] Emit per-vehicle JSON + aggregate CSV by metric/class/provider/config.
- [ ] Classify gaps 1–6 per authorized taxonomy.
- [ ] Commit audit artifacts (no secrets).

### Task 2: performance-corrections module + tests

**Files:** Create `src/performance-corrections.js`, `tests/performance-corrections.test.js`.

- [ ] Metric key allowlist; fingerprint; apply/reset; invalidation history.
- [ ] Tests: independent metrics; fingerprint mismatch; unknown≠zero; rank compatibility.

### Task 3: Snapshot integration

**Files:** Modify `src/resolved-performance.js`; tests in `tests/resolved-performance.test.js`.

- [ ] Apply valid corrections after calculated/reference paths with provenance `manual_entry` / `provider_guidance`.
- [ ] Recompute boost-over-ground from effective ground + mode absolute when both calculated/corrected.
- [ ] Export/Compare automatically pick up via snapshot.

### Task 4: A9 Lab productization + Standard recovery

**Files:** Modify `src/evo-extended-effects.js`; fixtures/tests.

- [ ] When fixtures validate Lab formula for A9, emit calculated; else keep reference-only.
- [ ] Standard: map air/nitro from selected endpoint gold-max/stock with explicit reference labels.
- [ ] No partial-upgrade interpolation.

### Task 5: Correction panel + Details polish

**Files:** Create `src/PerformanceCorrectionPanel.jsx`; modify `VehicleDetailsPanel.jsx`, `PerformanceSnapshotViews.jsx`, `style.css`, `main.jsx` / Collection wiring for Apply/Save.

- [ ] Correct values… opens panel; Cancel effect-free; Apply WC; Save Tier A.
- [ ] Guidance fills; collapsible Source & calculation details; wider desktop layout.

### Task 6: Disposable e2e + PR

- [ ] Correction save/reload + Details/Compare/Export consistency e2e.
- [ ] Screenshots desktop/mobile.
- [ ] Re-run coverage audit after recovery; before/after table.
- [ ] Open PR; CI/GG/Bugbot/Security; **do not merge**.
