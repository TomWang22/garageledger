# Collection usability — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship evidence-honest Collection sorting, an EVO-installed filter with distinct badges, layout fixes for sticky nav / workspace width, Compare Auto default, and Investment wording polish — without inventing performance or mutating live data.

**Architecture:** Pure helpers for garage-rank resolution, EVO predicates, and sort/filter composition; wire into `CollectionPage` + existing class/search filters in `main.jsx`; extend Compare modes using `resolveCollectionStats`; CSS-only layout offset/width changes for functional pages.

**Tech Stack:** React 18, existing Collection/Compare evidence modules, Node test runner, Playwright on isolated `5191/8791/5556`.

**Design:** `docs/superpowers/specs/2026-12-11-collection-usability-design.md` (**approved**).

**GitHub:** expected PR **#39** after merged #38 (Home/nav). Password recovery remains independently unopened.

**Locked:** Universal Compare Auto default (not zero-verified-only); Collection default Garage rank desc + All class grouping; EVO = `raw.evo === true`; Investment presentation-only.

## Global Constraints

- Base: main `e6a6ced` (or later green main containing GitHub #38 Home/nav).
- Isolated acceptance only: `tw5126` · `5191` / `8791` / `5556`. Never live `5545`, migration 005, permanent account, live credentials, or personal-garage claim.
- Preserve live revisions 4/9/1, both backup sets, Auction ETL 5544, RC1, Colima.
- No unauthorized artwork; no speculative EVO/EIP solver; keep EVO calc fail-closed.
- No investment cost-accounting changes.
- GitGuardian reported independently (queued ≠ pass).

---

## File map

| File | Responsibility |
|---|---|
| `src/collection-rank.js` (new) | Garage-rank resolver + sort key metadata + missing-last comparator |
| `src/collection-evo.js` (new) | EVO state predicates (`recordedInstalled`, supported, oc-only, …) |
| `src/collection-page.js` | Extend `sortCollectionCars` for new keys, direction, class grouping |
| `src/CollectionPage.jsx` | Sort UI, EVO toggle, badges, compose with density/mode |
| `src/VehicleCard.jsx` | Rank source chip + EVO badge (visual distinct) |
| `src/main.jsx` | Pass search/class into Collection; ensure filter∩EVO composition |
| `src/compare-modes.js` / `CompareWorkspace.jsx` | Add `auto_vs_auto`; change default; persist pref |
| `src/Workspaces.jsx` | Investment label polish + compact credit display helpers |
| `src/style.css` | scroll-padding for sticky nav; functional page width; compact card empty space |
| `tests/collection-rank.test.js` | Precedence, missing-last both directions, class grouping |
| `tests/collection-evo.test.js` | Predicates; no inference from supported/gold-max |
| `tests/collection-page.test.js` / existing | Sort regression |
| `tests/compare-modes.test.js` | Auto mode labels; no fabrication |
| `e2e/collection-usability.spec.js` | Sort, EVO filter count 13, Compare Auto default, layout smoke |

---

### Task 1: Garage-rank resolver (TDD)

**Files:** Create `src/collection-rank.js`, `tests/collection-rank.test.js`

- [ ] **Step 1: Failing tests** for precedence verified → manualRank → installed/exact calc → estimate → missing; missing sorts last ASC and DESC; gold-max key separate; source labels stable.

- [ ] **Step 2: Implement** `resolveGarageRank(car, {catalog, displayMode})` and `compareNullableNumber(a, b, dir)`.

- [ ] **Step 3: Pass tests; commit**

```bash
git commit -m "$(cat <<'EOF'
feat(collection): evidence-aware garage rank resolver

Disclose rank source; keep manual, verified, and reference ranks non-equivalent.
EOF
)"
```

---

### Task 2: Sort keys + class grouping (TDD)

**Files:** `src/collection-page.js`, `src/CollectionPage.jsx`, tests

- [ ] Extend sort keys: garage rank ↑↓, gold-max rank ↑↓, name ↑↓, top_speed/accel/handling/nitro ↑↓, owned stars ↑↓.
- [ ] Optional group-by-class when All.
- [ ] Wire direction control; disclose active source policy in muted helper text.
- [ ] Commit.

---

### Task 3: EVO installed filter + badge (TDD)

**Files:** `src/collection-evo.js`, `CollectionPage.jsx`, `VehicleCard.jsx`, tests

- [ ] Predicate `evoRecordedInstalled(car) => car.raw?.evo === true`.
- [ ] Do not treat `evo_supported`, gold-max, or manualRank as installed.
- [ ] Prominent toolbar toggle with live count; compose with class + search + sort.
- [ ] Distinct EVO badge on cards (`Installed (import)` until confirmation exists).
- [ ] Fixture/assert tw5126 expected **13** identities from design §4.2 in an integration/e2e check (not hardcoded into production UI).
- [ ] Commit.

---

### Task 4: Layout — sticky offset + workspace width

**Files:** `src/style.css` (+ minimal shell tweaks if needed)

- [ ] `scroll-padding-top` / main offset for sticky `.app-topnav`.
- [ ] Keep Home `.authenticated-home` max-width centered.
- [ ] Ensure Collection/Compare/Investment/Analytics use full `app-main` width.
- [ ] Compact density: reduce empty silhouette vertical budget; **preserve focus rings**.
- [ ] Manual/Playwright screenshots desktop/tablet/mobile; note remaining issues.
- [ ] Commit.

---

### Task 5: Compare Auto best-available default

**Files:** `src/compare-modes.js`, `CompareWorkspace.jsx`, tests

- [ ] Add `auto_vs_auto` using Collection Auto resolution per side.
- [ ] Explicit per-vehicle source + confirmation/verification status (separate axes).
- [ ] Universal initial default = Auto when no saved preference; persist explicit mode in localStorage.
- [ ] Mixed-source numeric deltas allowed with disclosure; never fabricate coherent multi-metric profiles; manual rank ≠ calculated performance rank; null unknowns.
- [ ] Keep verified-only / tracker / calculated / stock / gold-max modes.
- [ ] Commit.

---

### Task 6: Investment presentation polish

**Files:** `src/Workspaces.jsx` (+ small CSS)

- [ ] Relabel acceptance-prepared vs operator-confirmed.
- [ ] Compact credits with full exact in `title`/detail.
- [ ] Chart cohorts/denominators identical; caption states cohort.
- [ ] No math changes.
- [ ] Commit.

---

### Task 7: Acceptance on tw5126 + PR

- [ ] Unit + build + integration + Playwright.
- [ ] Verify EVO filter shows **13** cars listed in design.
- [ ] Verify Compare Auto usable with 0 verified.
- [ ] Verify sort missing-last both directions; class group + filter compose.
- [ ] Screenshots; live guard 4/9/1; open GitHub PR (expected **#39**); do not merge until reviewed.
- [ ] Report GitGuardian independently.

---

## Done when

- [ ] Design-approved behaviors shipped and tested on isolated tw5126
- [ ] No live 5545 mutation; password recovery still unopened/independent
- [ ] No fabricated ranks/metrics; EVO calc remains fail-closed
