# Standard-extended reference layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permission-gated `garageledger-standard-extended-1` reference layer wired through `resolvePerformanceSnapshot` with synthetic fixtures only; no recovered-dataset activation.

**Architecture:** Separate schema module + loader that only accepts explicit inject / authorized documents; resolver overlays published absolute air/nitro modes with configured-vs-reference separation; consumers read shared snapshot.

**Tech Stack:** Vanilla JS modules, node:test, Playwright e2e, existing snapshot/export UI.

## Global Constraints

- Schema `garageledger-standard-extended-1`; EVO 42/43 and Standard primary unchanged.
- Synthetic fixtures only in public Git — no private recovered values.
- Default `reuse_authorized: false`, `reuse_attested: false`, redistribution unauthorized — do not flip.
- No operator PG 5556 activation/migration; no network acquisition.
- Stop before merge and actual dataset activation.
- Preserve ce1b4d0 freezes (tw5126, Shelby, BP, artwork, Tier A, #80).

---

### Task 1: Schema + permission-gated loader + synthetic fixture

**Files:**
- Create: `src/standard-extended-reference.js`
- Create: `src/standard-extended-loader.js`
- Create: `tests/fixtures/standard-extended/synthetic-cohort.json`
- Create: `tests/standard-extended-reference.test.js`

- [ ] Write failing tests: schema validation, permission gate refuses unauthorized docs, loader accepts explicit inject of synthetic doc, conflict metadata helpers, Venom air-only / dashed nitro classification.
- [ ] Implement schema validate/normalize + loader.
- [ ] Commit.

### Task 2: Resolver integration (TDD)

**Files:**
- Modify: `src/resolved-performance.js`
- Create/modify: `tests/standard-extended-resolver.test.js`

- [ ] Failing tests: gold-max resolves published absolutes; stock/partial actual unavailable + publishedGoldMaxReference section; corrections precedence; no Lab formula on Standard nitro; boost suppressed when baseline incompatible (Nismo-like); provider preference / strict agreement; EVO not overwritten.
- [ ] Implement resolver overlay.
- [ ] Commit.

### Task 3: Guidance + Correct values

**Files:**
- Modify: `src/resolved-performance.js` (`performanceGuidance`)
- Modify: `src/PerformanceCorrectionPanel.jsx` if needed
- Tests in standard-extended-resolver / correction panel tests

- [ ] Guidance exposes A9/ASEC numeric suggestions from injected doc when available; incompatible disclosed not auto-applied.
- [ ] Commit.

### Task 4: Details / Compare / Export consumers

**Files:**
- Modify: `src/PerformanceSnapshotViews.jsx`, Compare-related, `src/garage-export.js`
- Tests: export + snapshot view unit tests; e2e synthetic

- [ ] Separate configured vs published reference fields in export.
- [ ] Details shows reference section separately.
- [ ] Compare basis Configured vs Published gold-max reference.
- [ ] Commit.

### Task 5: E2e screenshots + PR

**Files:**
- Create: `e2e/standard-extended-synthetic.spec.js` (+ evidence dir)
- Docs: results note

- [ ] Disposable e2e with synthetic inject; desktop/mobile screenshots.
- [ ] Push PR; stop before merge.
