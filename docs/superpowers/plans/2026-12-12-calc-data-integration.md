# Calculation-data integration (PR #52) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover acquired-but-unconnected Custom Build calculation data and fix presentation/accounting defects in one PR with eight independently reviewable phases.

**Architecture:** Shared resolver remains the single cap authority; rank enters as informational `rank_reference` only; costs distinguish component subtotals from complete totals; performance separates EIP applicability from vehicle stats.

**Tech Stack:** Node ESM, existing Vite/React Custom Build UI, product `src/` adapters + `catalog-merge.js`, node:test, Playwright, disposable PG 5556.

**Worktree:** `/Users/tom/garageledger-rc/.worktrees/calc-data-integration-52` · branch `feat/calc-data-integration-52` · base `233900c`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-12-calc-data-integration-design.md`
- `rank_validated` stays false/unset for ingested A9 references; no experimental total-build rank solver
- No Auto / Collection sort / Compare / Analytics / candidate consumption of unvalidated rank
- Extend `resolveOwnedStarSlotLimits` only — no second cap path; preserve PR #51 parity
- Never substitute `cumulative_cost` for remaining partial-build costs
- No tw5126 / personal workspace mutation; fixtures and disposable accounts only
- Raw `api_rank` stays outside the public repo (path arg / `/tmp`); respect reuse restrictions
- Reuse ASEC calculator findings; complete A9Garage investigation without blocking Phases 1–6

## File map

| Area | Files |
|---|---|
| Performance rows | `src/custom-build-view.js`, `src/CustomBuildPanels.jsx`, `tests/custom-build-view.test.js` |
| Remaining EIP costs | `src/custom-build-costs.js`, `src/CustomBuildPanels.jsx`, `tests/custom-build-costs.test.js` |
| Shared resolver | `src/owned-star-slot-limits.js`, `tests/` EIP parity suite |
| Cumulative cost | `src/asec-json.js`, `src/a9-details.js`, `src/catalog-merge.js`, tests |
| Rank ingest | new `src/a9-rank.js` (or extend `rank-ingest.js`), `tools/a9_rank_import.mjs`, merge fields, catalog builders |
| Rank UI | `src/custom-build-view.js`, `src/ConfigurationEditor.jsx`, `src/CustomBuildPanels.jsx` |
| Attribute endpoints | `src/custom-build-estimate.js` / view helpers after diagnosis |
| A9Garage report | `docs/superpowers/specs/2026-12-12-a9garage-calculator-capabilities.md` |
| Coverage | backup-folder audit script reuse or `tools/` fixture coverage |

---

### Task 1: Phase 1 — Zero-EIP does not suppress vehicle performance

**Files:**
- Modify: `src/custom-build-view.js` (`buildPerformanceRows`)
- Modify: `tests/custom-build-view.test.js`
- Possibly: `src/CustomBuildPanels.jsx` if copy implies N/A = no performance

**Interfaces:**
- Consumes: `validatedStats`, `eipAttributeRows` (`state: 'na'` when `limit === 0`)
- Produces: for `na` rows, `perEip.state === 'na'`; `build.state` is `validated` | `estimate` | `unknown` (never `na` solely because slots are zero)

- [ ] **Step 1: Write failing tests**

```js
test('zero EIP slots: installed N/A but validated build stat still shows', () => {
  const rows = buildPerformanceRows(buildFixture({
    limits: limits({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}),
    draft: draft({top_speed: '', acceleration: '', handling: '', nitro: ''}),
    validatedStats: {top_speed: 185, acceleration: 80, handling: 70, nitro: 50},
  }));
  for (const row of rows) {
    assert.equal(row.installedMax.text, 'N/A');
    assert.equal(row.perEip.state, 'na');
    assert.equal(row.build.state, 'validated');
    assert.ok(row.build.value != null);
  }
});

test('zero EIP slots without validated stats: build is Unknown, not N/A', () => {
  const rows = buildPerformanceRows(buildFixture({
    limits: limits({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}),
  }));
  assert.ok(rows.every((r) => r.build.state === 'unknown'));
  assert.ok(rows.every((r) => r.perEip.state === 'na'));
});
```

Update existing tests that assert `hand.build.state === 'na'` when handling limit is 0: expect `unknown` (or `validated` when stats provided); keep `installedMax` / `perEip` as N/A.

- [ ] **Step 2: Run tests — expect FAIL**

`npm test -- tests/custom-build-view.test.js`

- [ ] **Step 3: Implement**

In `buildPerformanceRows`, replace the branch that sets `build = {state: 'na', …}` when `row.state === 'na'` so only `perEip` (and missing-EIP presentation) is N/A; resolve `build` from `validated` → `estimated` → `unknown` as for applicable rows.

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/custom-build-view.js tests/custom-build-view.test.js
git commit -m "$(cat <<'EOF'
fix(custom-build): show planner stats when EIP slots are N/A

Zero applicable EIPs must not suppress supported vehicle performance.
EOF
)"
```

---

### Task 2: Phase 2 — Component-level remaining EIP accounting

**Files:**
- Modify: `src/custom-build-costs.js`
- Modify: `src/CustomBuildPanels.jsx` (`CostPanel`)
- Test: `tests/custom-build-costs.test.js`

**Interfaces:**
- Produces: e.g. `customBuildRemaining` (or sibling helper) returns `{…, eip: {missing: number|null, credits: number|null, complete: boolean}, …}` without claiming total completeness when regulars are unknown

- [ ] **Step 1: Failing tests** — known epic caps + installed → missing EIP count; known epic price rows → EIP credits; unknown stage/common/rare → total `complete: false` with disclosure that distinguishes EIP subtotal from total
- [ ] **Step 2: Implement** minimal helper + CostPanel copy
- [ ] **Step 3: Tests pass + commit** `feat(custom-build): surface known remaining EIP counts and credits`

---

### Task 3: Phase 3 — Regular caps from star_profiles in shared resolver

**Files:**
- Modify: `src/owned-star-slot-limits.js`
- Test: existing owned-star / EIP parity tests + new cases for incomplete schedule with profile caps; profile/schedule conflict; pricing-incomplete but profile caps present

- [ ] **Step 1: Failing tests** for the 12-car pattern (complete profile caps, incomplete/`complete=false` schedule → regular limits known; epic still via existing resolver)
- [ ] **Step 2: Extend `regularThrough` / resolver** to read `star_profiles[S].stage|common|rare` when schedule incomplete; disagree → null that limit
- [ ] **Step 3: Run parity suite + commit** `fix(resolver): resolve regular caps independent of pricing conflicts`

---

### Task 4: Phase 4 — Preserve cumulative_cost

**Files:**
- Modify: `src/asec-json.js`, `src/a9-details.js` (stop hard-null; map A9 `cost_details[].cumulative` where present)
- Modify: `src/catalog-merge.js` if needed for provenance visibility
- Tests: adapter + merge fixtures
- Doc note in commit/PR: established scope after reconciliation helper/tests

- [ ] **Step 1: Failing tests** that cumulative is retained from A9 fixture and null when absent
- [ ] **Step 2: Implement + reconcile helper** comparing cumulative vs sum of schedule where definitions match (report agree/disagree; do not auto-replace remaining costs)
- [ ] **Step 3: Commit** `feat(catalog): retain cumulative_cost with provenance`

---

### Task 5: Phase 5 — Rank reference ingest + primary UI

**Files:**
- Create/extend: `src/a9-rank.js` (parse `pr`/`rk`, build `rank_reference` + optional `rank_effects`)
- Modify: `tools/a9_rank_import.mjs` (path to private/tmp rank JSON; write normalized provider doc — not committed raw)
- Modify: `src/catalog-merge.js` — add `rank_reference` to merge fields (conflict → null leaf)
- Modify: catalog view builders / populate tooling as needed for fixture catalogs
- Modify: `ConfigurationEditor.jsx`, `CustomBuildPanels.jsx`, `custom-build-view.js`
- Tests: ingest, merge conflict, zero slots N/A, provenance labels, UI row presence

- [ ] **Step 1: Failing ingest tests** for `source_reported` vs `endpoint_reconciled` (reconcile = no_eip.rank + Σ pr_epic×maxEpic == gold rank)
- [ ] **Step 2: Implement adapter + merge**
- [ ] **Step 3: Wire `rankReferenceDisplay` into primary attribute rows** (not Advanced-only)
- [ ] **Step 4: Guard** grep/tests that Auto/Compare/candidates do not read `rank_reference`
- [ ] **Step 5: Commit(s)** ingest then UI if cleaner as two commits

---

### Task 6: Phase 6 — Attribute-level endpoint diagnosis + supported resolution

**Files:**
- Diagnosis note under `docs/superpowers/` or PR body
- Modify: `src/custom-build-view.js` / estimate path only after evidence of independence for **endpoint extremes** (0/cap and cap/cap with regulars complete)
- Tests: Kimera-like 2/0/2/1 — complete attributes may show endpoint; partial middle stays unknown without estimate

- [ ] **Step 1: Document diagnosis** (what is supported vs assumed)
- [ ] **Step 2: Implement only supported promotions**
- [ ] **Step 3: Commit**

---

### Task 7: Phase 7 — A9Garage calculator investigation

**Files:**
- Create: `docs/superpowers/specs/2026-12-12-a9garage-calculator-capabilities.md`
- Reuse ASEC report by reference

- [ ] **Step 1: Exercise A9Garage** car detail / calculator (browser), record inputs/outputs
- [ ] **Step 2: Commit report** (may land anytime before Task 8)

---

### Task 8: Phase 8 — Integrated acceptance

- [ ] **Step 1:** Fixture-based before/after coverage for baseline audit populations (269/267/2/7 rank; 272 cumulative; 12 cost-conflict; 43 zero-EIP visibility)
- [ ] **Step 2:** Kimera 2/0/2/1 Playwright or unit UI fixture — known vs unknown regulars
- [ ] **Step 3:** Full `npm test`, build, disposable PG integration, Playwright, cross-workspace parity, visual acceptance
- [ ] **Step 4:** PR via `gh` with coverage matrix + residual gaps; no tw5126 write; note post-merge catalog-refresh preview as separate authorization

---

## Execution notes

- Prefer subagent-driven development: one subagent per task, review between tasks.
- Parent agent cannot `move_agent_to_root` from a subagent session — implementers must `cd` to `.worktrees/calc-data-integration-52` or re-root the parent conversation.
- Open PR only when Phases 1–6 are green; Phase 7 report must be included before final acceptance.
