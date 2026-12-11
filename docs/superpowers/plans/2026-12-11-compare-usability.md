# Multi-car Compare usability — Implementation Plan

> **For agentic workers:** Execute task-by-task with commits. Do not rewrite the comparison engine.

**Goal:** Approach A — enhance existing Compare shell + Collection “Compare selected (N≥2)” CTA; fix N>4 tab sync, table/heatmap imported rank + baseline markers, opposite-side sort mismatch; document isolated artwork restore lifecycle.

**Architecture:** Keep `compare-modes`, `compare-resolution`, Auto preference, shared `selection[]`. UI/chrome only in CompareWorkspace/ComparePage/CollectionPage + CSS; small pure helpers for strip/count/disclosure.

**Tech Stack:** React, existing VehicleArtwork registry, Playwright, node:test.

**Base:** `c533d26` · **Branch:** `feat/compare-usability` · **Expected PR:** #46

## Global constraints

- Isolated **5191 / 8791 / 5556** only; never mutate 5545 / 5544
- tw5126 freeze: no rotate/reset/credential-file overwrite
- No live 005 / claim / speculative EIP/EVO
- Do not difference imported manual rank; unknown stays unknown
- Sealed backups never overwritten
- Workstream F + Custom Build HCI out of scope

## File map

| File | Change |
|---|---|
| `src/ComparePage.jsx` | Prominent Add; count; wire strip |
| `src/CompareWorkspace.jsx` | Selected strip; baseline hint/markers; N>4 force table + tab sync; sort fix for opposite-side |
| `src/compare-resolution.js` | Table/heatmap cells include imported rank disclosure |
| `src/stat-display.js` / CSS | a11y labels on deltas if needed |
| `src/CollectionPage.jsx` | Compare selected (N≥2), clear, hidden-by-filter disclosure, select filtered cohort |
| `src/main.jsx` | Pass nav-to-Compare helper if needed |
| `src/style.css` | Strip, Add prominence, table baseline, mobile |
| `docs/ARTWORK-STORAGE.md` | End-to-end restore rehearsal results |
| Tests + e2e | Unit for sort/tab/rank; Playwright multi-car + Collection CTA |

## Tasks

### Task 1: Compare shell UX + N>4 tab + table rank/baseline

- [ ] Failing tests: N>4 switches to Table and `aria-pressed` matches; table shows imported rank when canonical absent; baseline row marked
- [ ] Implement strip, Add, count, baseline markers, tab sync, imported-rank in table/heatmap, delta a11y labels
- [ ] Unit tests green; commit

### Task 2: Opposite-side sort vs display + baseline removal disclosure

- [ ] Failing test: gold-max (or opposite) baseline sorts by displayed baseline value
- [ ] Deterministic baseline replacement + notice when removed
- [ ] Commit

### Task 3: Collection multi-select CTA

- [ ] Failing tests: CTA enabled at N≥2; preserves selection across filter changes; discloses hidden selections; Clear; no duplicate IDs; select filtered cohort
- [ ] Implement; keep per-card Compare; commit

### Task 4: Isolated artwork restore lifecycle (docs + scripted acceptance)

- [ ] Disposable account: PUT artwork → tar owners path + note DB dump approach → restore to temp dir / disposable schema → GET succeeds; other account 404
- [ ] Document in `docs/ARTWORK-STORAGE.md`; do not touch sealed backups; commit

### Task 5: Acceptance — suites, screenshots, PR, conditional merge

- [ ] Full unit/build/integration/Playwright; credential-gated HCI if credentials file exists (no rotate)
- [ ] Screenshots 2/3/4/5+ table/heatmap/baseline/Collection/artwork/mobile/desktop
- [ ] Open PR #46; merge only if CI + GG pass and gates met; post-merge FF main + serve isolated stack
