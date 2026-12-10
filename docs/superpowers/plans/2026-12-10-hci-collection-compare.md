# HCI Collection & Compare Implementation Plan (PR #28)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a vehicle-first Collection and searchable Compare on GarageLedger’s navy/gold identity, with private authorization-gated artwork, class colors, Auto display modes, explicit candidate refresh, and corrected personal workspace chrome — without changing evidence semantics or growing `main.jsx`.

**Architecture:** Extract focused modules (`class-colors`, `collection-display`, `refresh-candidates`, `image-registry`, `VehicleArtwork`, `VehicleIdentity`, `VehicleCard`, `VehicleSelector`, `StatDisplay`, Collection/Compare page hosts). Wire through My Garage Collection and Compare; keep Bulk/Completion/Parts/Import intact. Candidate refresh reuses `planBatch`/`applyBatch`/`preview`/`applyQuick` with correct EIP missing maps and no-op skipping.

**Tech Stack:** React 18 (existing), Vite, plain CSS tokens in `src/style.css`, Node test runner (`node --test`), Playwright e2e, PostgreSQL personal workspaces via existing `/dev/workspace/:id` API.

## Global Constraints

- Baseline `3d0d40c`; branch from current `main`; open as PR #28 (frontend only unless a demonstrated bug blocks HCI).
- RC1 immutable; no V1 tag; no verified-current promotion; no automated operator confirmation.
- No new solver; no invented EIP effects; no forced speed-unit resolution.
- No image binaries or private image map in public git or workspace snapshots.
- Do not auto-apply candidate refresh to `personal-garage` in CI; isolated `personal-garage-*` copies only.
- PostgreSQL 5545 and Auction ETL 5544 untouched; no Colima/DB resets.
- Preserve `personal-garage`, `validation-rc1-276`, `local` isolation.
- Prefer IBM Plex / existing navy-gold; A9Garage patterns as HCI reference only.

**Spec:** `docs/superpowers/specs/2026-12-10-hci-collection-compare-design.md`

---

### Task 1: Class color tokens + helpers

**Files:**
- Create: `src/class-colors.js`
- Modify: `src/style.css`
- Test: `tests/class-colors.test.js`

**Interfaces:**
- Produces: `CLASS_ORDER = ['D','C','B','A','S','Unknown']`; `classAccent(cls) → {cssVar, label}`; `classBadgeProps(cls) → {letter, className}`

- [ ] **Step 1: Write failing test**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {CLASS_ORDER, classAccent, classBadgeProps} from '../src/class-colors.js';

test('class order is D C B A S Unknown', () => {
  assert.deepEqual(CLASS_ORDER, ['D', 'C', 'B', 'A', 'S', 'Unknown']);
});

test('each class has accent token name and letter badge', () => {
  for (const c of CLASS_ORDER) {
    const a = classAccent(c);
    assert.match(a.cssVar, /^--gl-class-/);
    assert.equal(classBadgeProps(c).letter, c === 'Unknown' ? '?' : c);
  }
});
```

- [ ] **Step 2: Run test — expect FAIL (module missing)**

Run: `node --test tests/class-colors.test.js`

- [ ] **Step 3: Implement `src/class-colors.js` and CSS variables**

Add to `:root` in `style.css` (example values — tune for contrast on `#0c111b` / `#151e2d`):

```css
--gl-class-d: #7eb6ff;
--gl-class-c: #6fd3a3;
--gl-class-b: #e8bb58;
--gl-class-a: #ff9b6a;
--gl-class-s: #e07aff;
--gl-class-unknown: #a6b1c4;
```

```js
export const CLASS_ORDER = ['D', 'C', 'B', 'A', 'S', 'Unknown'];
const VAR = {D: '--gl-class-d', C: '--gl-class-c', B: '--gl-class-b', A: '--gl-class-a', S: '--gl-class-s', Unknown: '--gl-class-unknown'};
export function classAccent(cls) {
  const key = CLASS_ORDER.includes(cls) ? cls : 'Unknown';
  return {cssVar: VAR[key], label: key};
}
export function classBadgeProps(cls) {
  const key = CLASS_ORDER.includes(cls) ? cls : 'Unknown';
  return {letter: key === 'Unknown' ? '?' : key, className: `class-badge class-${key.toLowerCase()}`};
}
```

Add `.class-badge` with letter text + colored border/background using the CSS vars (never color-only).

- [ ] **Step 4: Re-run tests — expect PASS**

- [ ] **Step 5: Commit** `feat(ui): add accessible class color tokens`

---

### Task 2: Collection display-mode resolver (Auto)

**Files:**
- Create: `src/collection-display.js`
- Test: `tests/collection-display.test.js`

**Interfaces:**
- Consumes: `candidateFields` from `display-capture.js`; car `quickCandidate` revision/release checks (same as Collection Auto audit)
- Produces: `resolveCollectionStats(car, {mode, catalog}) → {source, stats, label, provenance, manualRank, staleTracker?, incomplete}`  
  `source ∈ 'calculated'|'tracker'|'verified'|'reference_stock'|'reference_gold_max'|'unavailable'`

- [ ] **Step 1: Write failing tests** covering: Auto prefers compatible calculated over tracker; stale calculated ignored; tracker requires revision alignment via `candidateFields`; verified only when `status==='verified'`; stock/gold_max modes return reference labeled Reference; never mixes fields; exposes `raw.manualRank` separately when calculated rank null.

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement resolver** matching audit semantics (ASEC/release check on `quickCandidate.release === catalog[id].release_id`).

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit** `feat(collection): add Auto display-mode stats resolver`

---

### Task 3: Safe candidate refresh planner

**Files:**
- Create: `src/refresh-candidates.js`
- Modify: `src/batch-config.js` only if EIP-from-parts helpers must be shared (prefer keep logic in refresh-candidates and call `preview`)
- Test: `tests/refresh-candidates.test.js`

**Interfaces:**
- Produces:
  - `deriveMissingEpics(car, reference, profile) → {ok, missing, reason}`
  - `planCandidateRefresh(cars, catalog) → {eligible: [], blocked: [], unchanged: []}`
  - `applyCandidateRefresh(state, {catalog, ids}) → state` (writes only eligible; stamps current revision; skips unchanged)

Rules:
- Stock / profile 0 → empty missing
- No-EIP / `raw.noEip` → all profile epic slots missing
- Gold-max / selected-profile / parts present → missing = slotLimit − installed epic; fail closed if installed epic unknown/invalid
- Modifiers (evo/oc) → blocked
- Unchanged: existing `quickCandidate` at current revision with deep-equal stats+missing+profile+release
- Do not bump `car.revision`; do not touch parts/captures/confirmations/verified

- [ ] **Step 1: Failing tests** with fixtures for stock, gold_max, no_eip, selected_profile, evo blocked, unchanged skip, unknown parts fail-closed

- [ ] **Step 2: Run — FAIL**

- [ ] **Step 3: Implement planner/applier reusing `preview` from `quick-config.js`; for batch apply mirror `applyBatch` persistence shape of `quickCandidate`

- [ ] **Step 4: Integration-style unit test on a **cloned** personal-garage fixture JSON if available under `private/` (do not write live DB). Assert eligible≈263 under ASEC-only when using exported fixture; if fixture absent, use synthetic cars covering each cohort.

- [ ] **Step 5: Commit** `feat(collection): plan/apply calculated candidate refresh`

---

### Task 4: Private image registry + VehicleArtwork

**Files:**
- Create: `src/image-registry.js`, `src/VehicleArtwork.jsx`
- Create: `private/image-registry/README.md` (documents auth flag + map schema; map file itself gitignored)
- Ensure `.gitignore` covers `private/` (already) and any accidental `public/car-images`
- Test: `tests/image-registry.test.js`

**Interfaces:**
- Produces: `loadImageRegistry(options) → {authorized, byCarId}`; `resolveVehicleImage(carId, registry) → {status:'ready'|'placeholder'|'unauthorized', url?, sizeHint}`;  
  `<VehicleArtwork carId size="thumb"|"card"|"compare" alt />`

- [ ] **Step 1: Tests** — unauthorized → placeholder; authorized missing id → placeholder; authorized url → ready; broken-image handling via callback path documented; never mutates workspace state objects

- [ ] **Step 2: Implement registry loader reading **only** from `private/image-registry/a9-lite-map.json` when `reuse_authorized.json` says true (or env `GL_IMAGE_REUSE_AUTHORIZED=1` for local). Default unauthorized.

- [ ] **Step 3: Build map generator tool** `tools/build_private_image_map.mjs` from `private/api_cars_lite.json` via `unpackA9Lite` — writes gitignored map; lists the five unlocked misses for manual resolution notes in `private/image-registry/misses.md`

- [ ] **Step 4: `VehicleArtwork` with fixed aspect ratio (e.g. 16/9), `loading="lazy"`, concurrency gate (module-level queue max 6), `onError` → placeholder

- [ ] **Step 5: Commit** code + README only (not the map). Message: `feat(ui): add authorization-gated vehicle artwork component`

---

### Task 5: VehicleIdentity, StatDisplay, VehicleCard

**Files:**
- Create: `src/VehicleIdentity.jsx`, `src/StatDisplay.jsx`, `src/VehicleCard.jsx`
- Test: component logic via small pure helpers tested in `tests/stat-display.test.js` (delta formatting, manual-rank label). Playwright covers DOM in Task 8.

**Interfaces:**
- `<VehicleIdentity car />` — badge + colored title + `owned/profile/max` stars
- `<StatDisplay resolution deltaBase? />` — MPH-first rows; `—` for unknown; signed green/red only for finite deltas; `Imported rank` when `manualRank != null` and calculated rank absent
- `<VehicleCard car resolution selected onToggleCompare onEdit />`

- [ ] **Step 1–4:** TDD helpers for `formatDelta(n)`, `statRows(resolution)`; implement components; commit `feat(ui): add VehicleCard identity and stat display`

---

### Task 6: VehicleSelector + Compare page host

**Files:**
- Create: `src/VehicleSelector.jsx`, `src/ComparePage.jsx`
- Modify: `src/CompareWorkspace.jsx` (compose selectors as primary; move checkbox grid behind “Bulk select” details)
- Test: `tests/vehicle-selector.test.js` for filter/rank of autocomplete pure function

**Interfaces:**
- `filterVehicleOptions(cars, query) → [{id, name, class, stars, …}]` (manufacturer/model substring, stable sort)
- `<VehicleSelector value onChange cars />` — combobox pattern: input, listbox, aria-activedescendant, Enter/Arrow/Escape
- `<ComparePage />` — default two slots; add/remove/replace; baseline; retains mode/table/heatmap from existing `CompareWorkspace` logic

- [ ] **Step 1:** Pure filter tests
- [ ] **Step 2:** Implement selector + refactor CompareWorkspace to selectors-first without deleting bulk path
- [ ] **Step 3:** Commit `feat(compare): searchable vehicle selectors as primary UX`

---

### Task 7: Collection page host + Refresh panel + shell chrome

**Files:**
- Create: `src/CollectionPage.jsx`, `src/RefreshCandidatesPanel.jsx`
- Modify: `src/main.jsx` (replace Collection card map with `<CollectionPage />`; identity labels; save-status chip; do not expand monolith — move Collection JSX out)
- Modify: `src/Workspaces.jsx` only if Quality/Overview needs shared badge components (minimal)
- Prefer UI mode prefs key: `garageledger.ui.collectionMode.v1`

**Shell changes:**
```js
import {isPersonalWorkspaceId, isValidationWorkspaceId} from './workspace-slot.js';
// aside label:
session ? 'ACCOUNT DEVELOPMENT'
  : isPersonalWorkspaceId(workspaceId) ? `PERSONAL · ${workspaceId}`
  : isValidationWorkspaceId(workspaceId) ? `VALIDATION · ${workspaceId}`
  : workspaceId ? `NAMED · ${workspaceId}`
  : 'LOCAL DEVELOPMENT';
```

Save chip driven by `{dbRevision, dirty, saving, saveError}` already available from DatabasePanel/commit — lift minimal status to header without rewriting persistence.

- [ ] **Step 1:** Extract Collection into `CollectionPage` with mode toggle + RefreshCandidatesPanel wired to `planCandidateRefresh` / `applyCandidateRefresh` then existing `commit`
- [ ] **Step 2:** Wire identity + compact save status; soften permanent banner for personal
- [ ] **Step 3:** Commit `feat(ui): Collection page, candidate refresh, personal workspace chrome`

---

### Task 8: Browser tests + isolated refresh acceptance

**Files:**
- Create: `e2e/collection-compare-hci.spec.js`
- Create: `tools/hci_refresh_candidates_isolated.mjs` (copies personal → `personal-garage-hci-accept`, applies refresh, asserts counts, leaves `personal-garage` untouched)
- Modify: existing e2e only if selectors break

- [ ] **Step 1:** Playwright — personal/validation label; Collection Auto source labels visible; VehicleSelector keyboard select two cars; Compare shows aligned delta; artwork placeholder renders without authorized map; Refresh panel preview numbers on isolated workspace
- [ ] **Step 2:** Run isolated refresh tool against API; expect ASEC-only ≈ 263 eligible (allow small drift if garage changed); assert `personal-garage` revision unchanged
- [ ] **Step 3:** Run full unit + e2e suites
- [ ] **Step 4:** Capture before/after screenshots into `private/hci-audit-2026-12-10/` (gitignored)
- [ ] **Step 5:** Commit tests/tools only: `test(hci): collection compare and isolated candidate refresh`

---

### Task 9: PR hygiene

- [ ] Ensure `private/image-registry/*.json` map not staged; `git status` clean of secrets/binaries
- [ ] Open PR #28 with summary: foundation + Collection + Compare; link design spec; note Overview/Investment deferred; note refresh must be operator-initiated on personal
- [ ] CI green; no persistence redesign; report image coverage + Auto coverage in PR body

---

## Spec coverage checklist

| Spec requirement | Task |
|---|---|
| Class colors accessible + not color-only | 1 |
| Auto / modes / evidence labels | 2, 5, 7 |
| Refresh with preview, EIP maps, skip unchanged | 3, 7, 8 |
| Private artwork + VehicleArtwork | 4 |
| VehicleCard / Identity / Stats / manual rank | 5 |
| Searchable Compare selectors | 6 |
| Personal identity + save chrome | 7 |
| Isolated tests + HCI screenshots | 8 |
| PR #28 split / no monolith growth | 7, 9 |

## Expected ASEC-only Auto after operator refresh (personal)

| Bucket | Count |
|---|---:|
| Calculated | 263 |
| Tracker fallback | 13 (all partial: 4 perf metrics, no rank) |
| Unavailable | 0 |
| Calculated full-5 | 229 |
| Calculated partial | 34 |
