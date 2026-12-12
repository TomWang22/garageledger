# Custom Build Player-First Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the confusing primary Custom Build sheet with a configuration-first player editor (owned stars → upgrade status → EIP counts → costs → collapsed observations → Option A save confirmation), without claiming unvalidated individual EIP effects as exact.

**Architecture:** Evolve `ConfigurationEditor.jsx` + pure helpers in `custom-build-view.js` / presets / observation modules. Keep Advanced / Blueprint / Artwork tabs. Introduce provenance-aware **source rank reference** types as private/local research structures only — do not ship raw `api_rank.json` in the public repo or set `rank_validated` from package-sum matches. Experimental additive rank preview is designed but **gated behind operator audit sign-off** and is not part of the first implementation slice.

**Tech Stack:** React (existing editor portal), pure JS view helpers, node:test, Playwright disposable fixtures on PG 5556.

## Global Constraints

- Base: main `8af520c` or later verified main; feature-freeze spirit — acceptance correction only.
- No tw5126 password rotate/reset, credential overwrite, or automated garage mutation.
- Mutation tests: disposable accounts only on isolated 5556.
- Preserve live 5545 revisions 4/9/1, Auction ETL 5544, Colima, RC1, sealed/post-auth backups.
- No live cutover, no RC2 tag.
- Unknown ≠ 0; limit 0 ⇒ N/A; optional stat interpolation off by default; never overwrite observations on EIP edits.
- Do not implement experimental rank solver until operator reviews `A9-RANK-REFERENCE-AUDIT.md`.

**Design / audit sources:**

- `/Users/tom/GarageLedger-Backups/release-stabilization-8af520c/CUSTOM-BUILD-PLAYER-REDESIGN-DESIGN.md`
- `/Users/tom/GarageLedger-Backups/release-stabilization-8af520c/A9-RANK-REFERENCE-AUDIT.md`
- `tools/a9_rank_reference_audit.mjs` (already added; read-only)

---

## File map

| File | Responsibility |
|---|---|
| `src/custom-build-view.js` | Rows: installed/max, missing, build/target fields, estimate labels |
| `src/custom-build-presets.js` | Upgrade-status presets; collapse full-max when owned=max |
| `src/ConfigurationEditor.jsx` | Primary hierarchy, Option A confirm sheet, Advanced relocation |
| `src/custom-build-observation.js` | Unchanged safeguards; wire confirm choices only |
| `src/rank-reference.js` (new, later slice) | Provenance-aware source rank reference types — **no validation promotion** |
| `tests/custom-build-*.test.js` | Unit coverage for display/presets/save gating |
| `e2e/custom-build-eip.spec.js` | Disposable fixture flows |
| `docs/superpowers/specs/2026-12-11-custom-build-player-redesign-design.md` | Mirror of approved design |

---

### Task 1: Pure view helpers for installed/max and build presentation

**Files:**
- Modify: `src/custom-build-view.js`
- Test: `tests/custom-build-view.test.js`

- [ ] Add failing tests for:
  - `installed/max` formatting (`1/2`, `unknown/2`, `N/A` when max=0)
  - build stat = unknown for partial EIP without validated effects / estimate off
  - full-EIP target labeled as endpoint, not “current build”
  - optional interpolation still off by default
- [ ] Implement helpers without writing React yet.
- [ ] Run: `node --test tests/custom-build-view.test.js`
- [ ] Commit when green (only if operator requested commits in-session).

### Task 2: Upgrade-status presets + owned-star draft rules

**Files:**
- Modify: `src/custom-build-presets.js`
- Test: `tests/custom-build-presets.test.js`

- [ ] Failing tests: stock / partial / maxed-without-EIP / custom-EIP / current-full / gold-max.
- [ ] When `ownedStars === maxStars`, collapse duplicate full-max options to one.
- [ ] Refuse presets when required caps unknown; never force unknown→maxed.
- [ ] Owned-star reduction leaves recorded parts; surface conflict flags for UI.
- [ ] Run preset tests.

### Task 3: Configuration-first editor chrome (no experimental rank)

**Files:**
- Modify: `src/ConfigurationEditor.jsx` (+ CSS if existing custom-build styles)
- Test: `tests/custom-build-editor.test.js`

- [ ] Reorder primary panel: identity → owned stars stepper → upgrade status → EIP rows → costs → collapsed Performance → footer.
- [ ] Move selected reference profile + candidate checkbox copy into Advanced only.
- [ ] EIP rows show `installed/max`, slots, missing, targets per Task 1 helpers.
- [ ] Source-reported rank per EIP may display as muted “unvalidated reference” **only if** a local private research map is injected later; default UI works with endpoints alone.
- [ ] Run editor unit tests.

### Task 4: Option A save confirmation

**Files:**
- Modify: `src/ConfigurationEditor.jsx`
- Modify/extend: `tests/custom-build-observation.test.js` / editor tests

- [ ] Primary button: **Save configuration**.
- [ ] No-op when draft unchanged (no revision bump, no confirmation write).
- [ ] Confirmation sheet lists: star changes, EIP/parts/status changes, whether observations will be saved.
- [ ] Observations saved only with explicit confirm + freshness.
- [ ] Cancel mutation-free.
- [ ] Hide “candidate” terminology from primary footer.

### Task 5: Disposable integration / e2e

**Files:**
- Modify: `e2e/custom-build-eip.spec.js` (or adjacent disposable spec)

- [ ] Cover: owned-star draft, asymmetric fixture, partial EIP, unknown, zero-slot N/A, endpoint targets, observation freshness, save/reload.
- [ ] Never login as tw5126; never touch live 5545.

### Task 6: Provenance types for rank references (library only)

**Files:**
- Create: `src/rank-reference.js`
- Test: `tests/rank-reference.test.js`

- [ ] Model `source_reported` / `endpoint_reconciled` / `independently_validated`.
- [ ] Package-sum match ⇒ `endpoint_reconciled` + `rank_validated: false`.
- [ ] Zero slots ⇒ reference inapplicable.
- [ ] Do **not** load or commit raw `api_rank.json` into the repo.
- [ ] Do **not** wire experimental preview UI in this task.

### Task 7: STOP — experimental rank preview gate

- [ ] Operator reviews `A9-RANK-REFERENCE-AUDIT.md`.
- [ ] Only after explicit go-ahead: separate plan/slice for opt-in experimental rank preview (off by default; forbidden on Auto/Collection sort/Compare/verified/Analytics/candidates; withhold EVO/OC and baseline disagreements).

---

## Out of scope

- Promoting A9 ranks to `rank_validated: true`
- Redistributing provider datasets
- Live migration 005 / account claim / RC2 tag
- Rewriting Compare / Analytics / Investment

## Verification checklist (before claiming done)

- [ ] Unit tests for view/presets/editor/observation green
- [ ] Disposable e2e green on 5556
- [ ] Manual operator pass on tw5126 (human only)
- [ ] Leave-state 5191/8791/5556 healthy; live 5545 fingerprints 4/9/1 unchanged
- [ ] No experimental rank solver shipped without audit sign-off
