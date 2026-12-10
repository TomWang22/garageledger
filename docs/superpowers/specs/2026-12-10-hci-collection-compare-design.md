# GarageLedger HCI — Collection & Compare Redesign (PR #28)

**Date:** 2026-12-10  
**Baseline:** `3d0d40c` (PR #27 merged; persistence acceptance passed)  
**Status:** Design for implementation — awaiting operator review of this spec before coding

## Problem

Personal-garage is operationally correct but presentation-poor: database-style Collection cards, checkbox-first Compare, personal workspaces mislabeled `VALIDATION`, and Auto-mode Collection showing ~227 unavailable stat cards after acceptance-tooling configuration confirms invalidated prior `quickCandidate` revisions. Artwork and class color are missing. The goal is a polished vehicle-first Collection and searchable Compare without redesigning persistence, evidence semantics, or the calculation engine.

## Locked decisions

| Topic | Choice |
|---|---|
| Delivery | **PR #28** = shared visual foundation + Collection + searchable Compare. Overview/Investment polish deferred except minimal shared-component hooks. |
| Artwork | **Option A:** private gitignored A9Garage Cloudinary registry, authorization-gated; placeholders until authorized. Preference ≠ claim of rights. |
| Collection default mode | **Auto (C):** valid calculated → revision-aligned tracker → unknown. One coherent source per card. |
| Unavailable cards | **Option A** + compact reference/history affordance; never silent stock/gold-max fill. |
| Candidate regeneration | **Explicit persistent refresh (A)** via existing `preview` / `planBatch` / `applyBatch` / `applyQuick`. Preview before apply. Isolated copy first. |
| Module architecture | Extract reusable modules; do not grow `main.jsx`; leave Bulk/Completion/Parts/Import intact. |
| Branding | GarageLedger dark navy/gold. A9Garage interaction patterns as HCI reference — not a clone. |

## Non-goals (PR #28)

- New rank solver, invented EIP effects, forced speed-unit resolution
- Verified-current promotion or automated operator confirmation
- Persistence redesign; image binaries or image map inside workspace snapshots
- Unauthorized artwork redistribution / public-git image map
- Full Overview/Investment rewrite; Completion/Bulk/Import rewrite
- Final V1 tag; RC1 mutation; PostgreSQL 5545 / Auction ETL 5544 changes
- Applying candidate refresh automatically to `personal-garage` in CI or default flows

## Measured evidence (personal-garage, read-only audits)

### Auto coverage before regeneration

| Bucket | Count |
|---|---:|
| Calculated (revision/release-compatible) | 35 |
| Tracker fallback (revision-aligned) | 14 |
| Fully unavailable | 227 |
| Historical parsed tracker captures | 276 |
| Stale tracker captures (preserved) | 227 |
| Revision-aligned tracker captures | 49 |

Root cause of 227 unavailable: acceptance-tooling confirms bump `revision` and correctly invalidate old `quickCandidate` stamps. Not a UI bug.

### Safe regeneration (existing engine, in-memory, ASEC-only)

| Confirmation cohort | n | Regenerable |
|---|---:|---:|
| Stock | 70 | 70 |
| Gold / standard max | 138 | 138 |
| No-EIP | 8 | 8 |
| Selected-profile | 11 | 11 |
| None | 49 | 36 (13 EVO/OC blocked) |

**Auto after safe ASEC-only regen (expected):**

| Metric | Count |
|---|---:|
| Calculated cards | **263** |
| Tracker fallback | **13** |
| Fully unavailable | **0** |
| Calculated full 5 metrics | **229** |
| Calculated partial | **34** |

**Tracker-fallback completeness (13, all EVO, revision-aligned):** 0 full-5 · **13 partial** (perf metrics present, rank absent) · 0 empty.

**merged_strict:** 259 calculated / 14 tracker / 3 unavailable (catalog conflict) — preserve unless new evidence changes it.

### Artwork coverage (private lite map by `car_id`)

| Set | With image path | Notes |
|---|---:|---|
| A9 lite rows | 354 / 354 | Cloudinary via `img_base` + path |
| Catalog entries | ~353 / 359 | Identity map gaps |
| Unlocked personal | ~271 / 276 | Five misses to resolve individually |

ASEC records carry no image URLs. Persisted workspace JSON currently embeds **zero** images (correct).

## Architecture

```
App shell (main.jsx thinned)
├── WorkspaceIdentity + SaveStatusChrome
├── My Garage → CollectionPage
│   ├── CollectionModeToggle (Auto|Calculated|Tracker|Verified|Stock|Gold-max)
│   ├── RefreshCandidatesPanel (preview → apply)
│   ├── filters / search / sort / density
│   └── VehicleCard[] → VehicleArtwork + VehicleIdentity + StatBlock + evidence labels
└── Compare → ComparePage
    ├── VehicleSelector[] (default 2; add/remove/replace)
    ├── baseline + mode + secondary bulk pick
    └── CompareCards | CompareTable | Heatmap (existing modes)
```

Shared modules (new under `src/`):

| Module | Responsibility |
|---|---|
| `class-colors.js` + CSS tokens | Accessible D/C/B/A/S/Unknown accents; contrast helpers |
| `vehicle-artwork.js` + `VehicleArtwork.jsx` | Resolve URL from private registry / local override; lazy; aspect; fallback |
| `vehicle-identity.jsx` | Class badge + colored title + stars (owned / profile / max) |
| `vehicle-card.jsx` | Collection card composition |
| `vehicle-selector.jsx` | Searchable select with keyboard nav + thumbnails |
| `stat-display.jsx` | MPH-first metrics, unknown dashes, signed deltas, manual-rank label |
| `collection-display.js` | Auto/mode resolution; one coherent source; evidence labels |
| `refresh-candidates.js` | Plan/diff against current revision+parts; skip unchanged; EIP missing maps |
| `image-registry.js` | Load private map only when authorized; never into snapshots |

Private (gitignored): `private/image-registry/` (map JSON, optional local overrides, authorization flag). Not served by an unrestricted JSON server; loaded only by explicit local-dev path or build-time private import gated by auth flag.

## Visual system

- Retain `--gl-*` navy/gold tokens; add `--gl-class-d|c|b|a|s|unknown` with text/border companions meeting readable contrast on navy surfaces.
- Class identification = letter badge **and** title/accent color (never color alone).
- Green/red reserved for signed numeric differences vs baseline.
- Typography: keep IBM Plex Sans; improve hierarchy (card title, meta, stats) via size/weight — not a font swap that breaks brand.

## Vehicle artwork

1. Canonical key = GarageLedger `car_id` / `raw.carId`.
2. Private registry maps `car_id → { remoteUrl, localOverride?, editionNote?, authorized: boolean }`.
3. Resolve five unlocked misses individually (edition/slug mismatches); do not invent URLs.
4. `VehicleArtwork` props: `carId`, `size: 'thumb'|'card'|'compare'`, `className`.
5. Until `reuse_authorized`, render branded placeholder (silhouette / initials / class accent) — Collection and Compare remain buildable.
6. Lazy loading + intersection observer / limited concurrency to avoid hundreds of simultaneous requests.
7. `onError` → placeholder; do not retry storm.
8. Never write registry or binaries into workspace `state` or public git.

## Collection

### Card contents

- Artwork (card size)
- Class badge + class-colored vehicle title
- Owned stars · selected upgrade profile · maximum stars (three distinct fields)
- Performance block from active display mode
- Explicit source label: Calculated / Tracker / Verified / Reference / Unavailable
- Provider provenance + unverified where applicable
- Configuration status: acceptance-tooling pending vs operator-confirmed (visually distinct)
- Manual rank as separately labeled imported attribute when calculated rank unavailable
- Compact Compare + Edit actions

### Display modes

`Auto` (default for populated garages) · `Calculated` · `Tracker` · `Verified` · `Stock` · `Gold-max`

- Auto selects one coherent source; never mixes fields across profiles/revisions.
- Stale / config-incompatible candidates are not shown as current.
- Stock / Gold-max modes are explicit Reference — never Auto fill-ins.
- Historical tracker: accessible with capture date + stale status.
- Remember mode in lightweight UI preferences (localStorage preference key — not workspace snapshot).

### Refresh calculated candidates

- Discoverable control on Collection toolbar.
- Uses workspace’s **currently selected** catalog policy (do not silently switch to ASEC-only).
- Preview: eligible · blocked (with reason) · unchanged (compatible candidate already at current revision with equivalent stats/missing).
- Derive EIP missing maps from recorded installed epic counts vs profile limits; No-EIP → all epic slots missing; never assume unknown parts ⇒ zero missing.
- Apply via existing batch/quick paths; stamp `quickCandidate.revision = car.revision`; skip no-op writes.
- Does not increment car revision; does not alter parts, tracker captures, verified observations, confirmation kinds, or manual ranks.
- Calculated remains unverified; acceptance-tooling remains pending operator confirmation.
- Development/CI: exercise on `personal-garage-*` isolated copies only — never auto-apply to `personal-garage`.

## Compare

- Primary: two searchable `VehicleSelector`s (manufacturer/model autocomplete).
- Results show thumbnail, class badge, stars; full keyboard navigation.
- Independent replace; add vehicle; remove vehicle; baseline select; clear.
- Persist selection when switching Cards / Table / Heatmap / compare modes.
- Retain existing multi-select / bulk checkbox as secondary.
- Cards show artwork + class-colored headers; attribute rows aligned; signed green/red vs baseline.
- MPH-first; manual rank preserved/labeled; unresolved → unknown; no deltas across incompatible/unresolved evidence without warning.
- Large N → automatic table layout (existing behavior).

## Workspace identity & save status

- Sidebar/header: `PERSONAL · {id}` | `VALIDATION · {id}` | `LOCAL DEVELOPMENT` | `ACCOUNT …` using existing `workspace-slot` helpers.
- Compact save chip: Saved to PostgreSQL · Unsaved changes · Saving · Save failed (truthful; retain backup/recovery).
- Prefer compact status over permanent technical banners for personal workspaces.

## Testing & HCI acceptance

- Retain unit, persistence, and browser regression suites.
- Add targeted Playwright coverage: Collection Auto labels, Refresh preview/apply on isolated workspace, VehicleSelector keyboard path, Compare two-vehicle flow, image placeholder/error, class badge+text, save-status chrome, personal vs validation label.
- HCI screenshots (isolated copy): Overview (minimal), Collection multi-class, 2-vehicle dropdown compare, 4-vehicle, large table, Investment (smoke), narrow viewport.
- Confirm Compare selection requires fewer steps than checkbox-first.
- After tests: `personal-garage`, `validation-rc1-276`, `local` data unchanged unless operator explicitly refreshes personal later.

## Follow-up (not PR #28)

- Overview measured counts & 49/276 labeling clarity
- Investment discoverability polish
- Deeper Completion HCI
- Optional card-level reference peek beyond compact affordance

## Success criteria

1. Collection feels vehicle-first (art + class identity + readable stats).
2. After explicit ASEC-only refresh on personal (operator-initiated), Auto coverage matches audit targets above.
3. Compare default path is searchable selectors, not a checkbox grid.
4. Personal workspace is not labeled VALIDATION.
5. Evidence safeguards unchanged; no unauthorized art in public repo or snapshots.
