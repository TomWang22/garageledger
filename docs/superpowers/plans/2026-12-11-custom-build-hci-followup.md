# Custom Build HCI follow-up — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refine Custom Build editor presentation per `docs/superpowers/specs/2026-12-11-custom-build-hci-followup.md` without rewriting the configuration engine; keep tw5126 freeze intact and use disposable fixtures for automated auth.

**Architecture:** Presentational-only changes in `CustomBuildPanels.jsx`, `ConfigurationEditor.jsx`, and `style.css`. Reuse `custom-build-view.js` row model (`eipAttributeRows`, `observedGap`, `referenceTargets`). Merge EIP controls + observation fields into per-attribute rows. Compact presets, sticky footer, expandable technical details. Engine modules (`configuration-editor.js`, costs, estimate, observation, presets) stay behavior-identical.

**Tech Stack:** React JSX, existing CSS tokens, Node test runner, Playwright e2e.

**Base:** `991fbc8` · Branch: `feat/custom-build-hci` · Expected PR: #48

---

## File map

| File | Responsibility |
|------|----------------|
| `src/CustomBuildPanels.jsx` | Attribute-row layout: EIP + current/gold-max/gap + optional estimate |
| `src/ConfigurationEditor.jsx` | Compact presets, tabs, sticky save/cancel, expandable details |
| `src/style.css` | Compact rows, sticky footer, reduced empty space |
| `tests/custom-build-*.test.js` / e2e | Layout + behavior regression; Kimera Class D fixture |
| `docs/superpowers/specs/2026-12-11-tw5126-access-investigation.md` | Access findings (already written) |

---

### Task 1: Attribute-row Custom Build layout

**Files:**
- Modify: `src/CustomBuildPanels.jsx`, `src/style.css`
- Test: `tests/custom-build-view.test.js`, add/extend panel render tests if present

- [ ] Replace separate `EipPanel` 3+1 grid + distant observation table with unified per-attribute rows (Top speed / Acceleration / Handling / Nitro)
- [ ] Each row: installed EIP controls, applicable slot count, missing indication, editable observed stat, current-star reference, full gold-max where appropriate, observed gap; estimate cells only when estimate toggle on
- [ ] Keep unknown / explicit zero / N/A distinct; gaps separate from estimates
- [ ] Compact cost summary; move technical comparisons into expandable details
- [ ] Unit tests for row model unchanged; add UI structure assertions where cheap
- [ ] Commit

### Task 2: Editor hierarchy + sticky footer

**Files:**
- Modify: `src/ConfigurationEditor.jsx`, `src/style.css`
- Test: `tests/custom-build-editor.test.js`, e2e as needed

- [ ] Compact player preset selector/grouping (secondary = selected reference profile)
- [ ] Retain Custom Build / Advanced / Blueprints / Artwork tabs and performance-observation workflows
- [ ] Persistent sticky save/cancel footer while scrolling; warnings remain visible
- [ ] Preserve parts-only and parts+observation saves; no auto-overwrite of observations
- [ ] Commit

### Task 3: Visual + regression acceptance, PR, conditional merge

- [ ] Screenshots (Kimera EVO37 Class D, known/unknown EIP, asymmetric mid-star, no EIP slots, editable stats, expanded details, Advanced, Artwork, desktop/mobile, sticky footer scrolled) — synthetic fixtures labeled
- [ ] Full unit, build, PG integration (5556), Playwright; Analytics predicate parity still green
- [ ] Read-only garage integrity check on tw5126 workspace (300/276/24 etc.) — no mutation
- [ ] Open PR #48; merge only if CI + GG + review + visual + freeze gates pass
- [ ] Post-merge FF main, serve 5191/8791/5556, report SHA

## Constraints

- No configuration engine rewrite / speculative EIP solver
- No credential mutation; disposable fixtures for login tests
- No live 005 / permanent account / personal-garage claim
- Preserve 4/9/1, 5545, 5544, RC1, Colima, sealed backups
