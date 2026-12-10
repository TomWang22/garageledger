# PR #29 Artwork Independence & HCI Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make vehicle artwork provider-independent with per-asset authorization and local-first overrides, replace letter placeholders with GarageLedger silhouettes, widen Comfortable Collection cards, compress the Collection toolbar into a refresh dialog, polish Compare alignment, and record the NSX 124.9 mph audit — without mutating live personal-garage or changing evidence counts.

**Architecture:** Extend `image-registry.js` from a single A9 gate to multi-source per-asset resolution (local → authorized remote → silhouette). Add operator local import helpers and UI affordances. Retune Collection CSS density and metric rows. Collapse `RefreshCandidatesPanel` into a dialog that still calls `planCandidateRefresh` / `applyCandidateRefresh`. Apply shared artwork/typography fixes to Compare. Keep binaries and private maps out of git and workspace snapshots.

**Tech Stack:** React 18, Vite, plain CSS in `src/style.css`, Node test runner (`node --test`), Playwright e2e, existing `/dev/workspace/:id` API, private `private/image-registry/`.

**Spec:** `docs/superpowers/specs/2026-12-10-pr29-artwork-hci-refinement-design.md`  
**Baseline:** `4b2339369e1935466e058d3679334bf0080c1817`

## Global Constraints

- No coding until this plan + design are operator-approved.
- RC1 immutable; PostgreSQL 5545 / Auction ETL 5544 untouched; no Colima/DB resets.
- Do not modify live `personal-garage` during acceptance — isolated copy of revision 4 only.
- Preserve 263 calculated / 13 tracker fallback / 227 pending / 0 verified.
- No storage redesign, new solver, auto verification, forced speed-unit changes, or Overview/Investment rewrite.
- Do not invent remote artwork URLs; do not treat HTTP 200 as reuse rights.
- Public git: redistribution-cleared silhouettes only. Private maps, local binaries, ASEC/A9 URL tables stay gitignored.
- Prefer TDD for registry resolve, density helpers, and refresh-dialog wiring.

## File map

| Path | Responsibility |
|---|---|
| `src/image-registry.js` | Multi-source load/resolve; per-asset auth; silhouette fallback status |
| `src/artwork-sources.js` | Source enums, priority, provenance labels |
| `src/artwork-import.js` | Node-side local import/remove into private registry (no workspace writes) |
| `src/VehicleArtwork.jsx` | Silhouette rendering; optional import/change/remove controls |
| `src/CollectionPage.jsx` | Compact toolbar; density modes; wire refresh dialog |
| `src/RefreshCandidatesDialog.jsx` | Dialog UI over existing refresh plan/apply APIs |
| `src/RefreshCandidatesPanel.jsx` | Thin wrapper or delete after dialog lands |
| `src/CompareWorkspace.jsx` / `VehicleSelector.jsx` | Alignment polish |
| `src/stat-display.js` / `StatDisplay.jsx` / `model.js` labels | Single-line metric labels |
| `src/style.css` | Density minmax, metric rows, toolbar, compare alignment |
| `public/silhouettes/generic-car.svg` (or `src/assets/`) | GL-owned fallback |
| `private/image-registry/*` | Private maps, local assets, auth notes (gitignored) |
| `tests/image-registry.test.js` (+ new tests) | Resolve order, per-asset auth, silhouettes |
| `tools/build_private_image_map.mjs` | Extend or complement for multi-source; never print URLs in CI logs carelessly |
| `docs/superpowers/specs/…-pr29-…-design.md` | Locked decisions |
| `private/hci-audit-2026-12-10/artwork-reuse-authorization-paths.md` | Append ASEC path findings |

---

### Task 1: Multi-source registry + silhouette resolve

**Files:**
- Create: `src/artwork-sources.js`
- Modify: `src/image-registry.js`
- Modify: `tests/image-registry.test.js`
- Create: `public/silhouettes/generic-car.svg` (original GL outline; no game art)

- [ ] **Step 1: Write failing tests for resolve order**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadImageRegistry, resolveVehicleImage} from '../src/image-registry.js';

test('local authorized asset wins without provider-wide A9 gate', () => {
  const registry = loadImageRegistry({
    env: {},
    readText: (name) => {
      if (name === 'registry.json' || name === 'a9-lite-map.json') {
        return JSON.stringify({
          schema: 'garageledger-image-registry/2',
          byCarId: {
            'demo-car': {
              source: 'operator_local',
              localOverride: 'file://local/demo.webp',
              authorized: true,
            },
          },
        });
      }
      return null;
    },
  });
  const r = resolveVehicleImage('demo-car', registry);
  assert.equal(r.status, 'ready');
  assert.equal(r.url, 'file://local/demo.webp');
  assert.equal(r.source, 'operator_local');
});

test('unauthorized remote does not block silhouette fallback', () => {
  const registry = {authorizedSources: {}, byCarId: {}};
  const r = resolveVehicleImage('missing-car', registry);
  assert.equal(r.status, 'silhouette');
  assert.ok(r.url); // generic silhouette asset
});

test('A9 remote requires that asset authorized; global gate alone is insufficient if asset false', () => {
  const registry = {
    byCarId: {
      'demo-car': {source: 'a9garage', remoteUrl: 'https://example.invalid/x.webp', authorized: false},
    },
  };
  const r = resolveVehicleImage('demo-car', registry);
  assert.equal(r.status, 'silhouette');
});
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `node --test tests/image-registry.test.js`

- [ ] **Step 3: Implement `artwork-sources.js` + extend `image-registry.js`**

- Sources: `operator_local`, `authorized_local`, `asec`, `a9garage`, `licensed_external`, `original_illustration`, `gl_silhouette`
- Resolve: localOverride if entry.authorized → remoteUrl if entry.authorized → silhouette
- Retire hard requirement that provider-wide auth must be true before reading any map; still allow optional `sources.<name>.authorized === false` to suppress that remote family
- `resolveVehicleImage` returns `{status, url?, source?, sizeHint}` where status includes `silhouette`
- Update `artworkUsesPlaceholder` / `VehicleArtwork` frame logic: silhouette is a real `<img>` or inline SVG, not letter initials
- Keep map files gitignored; do not embed in workspace state

- [ ] **Step 4: Re-run tests — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/artwork-sources.js src/image-registry.js tests/image-registry.test.js public/silhouettes/generic-car.svg
git commit -m "$(cat <<'EOF'
feat(artwork): multi-source per-asset registry with silhouette fallback

EOF
)"
```

---

### Task 2: Local import / change / remove workflow

**Files:**
- Create: `src/artwork-import.js`
- Modify: `src/VehicleArtwork.jsx` (or `VehicleCard.jsx` menu)
- Test: `tests/artwork-import.test.js`
- Update: `private/image-registry/README.md`

- [ ] **Step 1: Failing tests for import helpers**

Cover: write local file path into registry entry with `authorized: true` + `source: operator_local`; remove clears override; never touches workspace JSON; rejects path traversal.

- [ ] **Step 2: Implement Node helpers + minimal UI**

- UI: per-card “Artwork…” control (import / change / remove) visible in operator/dev contexts
- Store under `private/image-registry/assets/local/{carId}.webp` (or original ext)
- Prefer WebP thumbnails when generating derivatives is cheap; otherwise store original + consistent 16/9 CSS crop
- Exact edition mapping via existing canonical `carId`

- [ ] **Step 3: Manual five-vehicle cohort dry-run (no full catalog)**

Pick five unlocked cars (operator-confirmed IDs). Import local authorized images. Verify resolve order and lazy load.

- [ ] **Step 4: Commit**

---

### Task 3: Comfortable / Compact density + metric rows

**Files:**
- Modify: `src/style.css`
- Modify: `src/stat-display.js` / `StatDisplay.jsx` and/or display labels
- Modify: `src/CollectionPage.jsx` (optional `table` density stub or defer)
- Test: CSS/visual via Playwright or component smoke; unit-test label helper if abbreviated

- [ ] **Step 1: Change Comfortable grid**

```css
.cards.collection-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
}
.cards.collection-grid[data-density="compact"] {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
}
```

Tune `22rem` / `12rem` against screenshots at 1280, 1440, 1600, 1920.

- [ ] **Step 2: Single-line metric labels**

- Prefer label `Top speed` with unit on the value (`124.9 mph`) or a column unit hint — avoid wrapping `Top speed (mph)` on three lines
- Keep right-aligned tabular nums; fixed `min-height` on `.vehicle-stat`
- Compact provenance chips; aligned titles/actions; clear stars/config states

- [ ] **Step 3: Viewport check**

Capture Comfortable/Compact at 1280/1440/1600/1920 + mobile ≤760.

- [ ] **Step 4: Commit**

---

### Task 4: Compact Collection toolbar + refresh dialog

**Files:**
- Create: `src/RefreshCandidatesDialog.jsx`
- Modify: `src/CollectionPage.jsx`, `src/RefreshCandidatesPanel.jsx`, `src/style.css`
- Test: extend refresh candidate tests / e2e for dialog open → preview → apply on isolated workspace

- [ ] **Step 1: Dialog wraps existing APIs**

Reuse `planCandidateRefresh`, `summarizeRefreshPlan`, `eligibleRefreshIds`, `applyCandidateRefresh`, `confirmCandidateApply`. No semantic changes.

- [ ] **Step 2: Toolbar layout**

Single compact row: display mode · sort · density · Refresh…  
Move long explanatory copy into dialog `<details>`. Keep card-level unverified/stale/pending chips.

- [ ] **Step 3: Isolated apply test**

Confirm eligible/blocked/unchanged counts match pre-dialog panel on a throwaway workspace copy.

- [ ] **Step 4: Commit**

---

### Task 5: Compare visual refinement

**Files:**
- Modify: `src/CompareWorkspace.jsx`, `src/VehicleSelector.jsx`, `src/style.css`
- Keep searchable selectors primary; retain table + heatmap

- [ ] **Step 1: Align artwork frames, names, metric rows, signed deltas for 2- and 4-vehicle layouts**
- [ ] **Step 2: Screenshot Compare dropdown + 2/4 vehicle**
- [ ] **Step 3: Commit**

---

### Task 6: NSX audit documentation (no numeric change)

**Files:**
- Append: `private/hci-audit-2026-12-10/` (or new dated audit note)
- Optionally surface provenance in UI later — **not** required if it risks scope creep; do not change `124.9`

- [ ] **Step 1: Write audit note** with raw km/h `201`, factor `1.609344`, mph `124.9`, source `tracker_displayed_unverified`
- [ ] **Step 2: Explicit statement:** not a systemic conversion bug; no code change to speed math in this PR
- [ ] **Step 3: Commit audit note only if path is tracked; otherwise keep under `private/`

---

### Task 7: Acceptance on isolated personal-garage rev 4

**Files:** scripts/reports under `private/hci-audit-*` (untracked)

- [ ] **Step 1:** Clone/copy workspace `personal-garage` → `personal-garage-pr29-accept` (or similar); verify revision 4
- [ ] **Step 2:** Do **not** write live personal-garage
- [ ] **Step 3:** Capture before/after screenshots listed in the design Acceptance section
- [ ] **Step 4:** Re-count Auto buckets: expect 263 / 13 / 0 unavailable; 227 pending; 0 verified
- [ ] **Step 5:** Confirm five-vehicle local art + silhouette fallback demos
- [ ] **Step 6:** Open PR #29 with summary, test plan, and screenshot links (private paths referenced, not committed binaries)

---

## ASEC remote mapping (optional follow-on inside #29 only if authorized)

If operator obtains written ASEC permission for private/local hotlink:

1. Build private `asec-id-map` from catalog identity (numeric ASEC id ↔ GarageLedger `carId`) — no invented IDs
2. Candidate URL template: `https://img.asec.tools/{asecId}.webp`
3. Mark each asset `source: asec`, `authorized: true` only under that permission
4. Still prefer local overrides; never commit the map

Without permission: ship local + silhouette only; keep ASEC path documented as discovered-but-gated.

## Done when

- Design acceptance criteria 1–9 all met on isolated copy
- CI green on PR #29
- Live personal-garage untouched; evidence counts preserved
