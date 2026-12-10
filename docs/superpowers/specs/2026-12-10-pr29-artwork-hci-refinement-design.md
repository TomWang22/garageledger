# PR #29 — Artwork independence & HCI refinement

**Date:** 2026-12-10  
**Baseline:** `4b2339369e1935466e058d3679334bf0080c1817` (PR #28 merged)  
**Personal garage:** revision 4; ASEC refresh complete  
**Status:** Design for implementation — awaiting operator approval before coding

## Problem

Operator review of post–PR #28 Collection shows remaining visual and usability defects:

- Comfortable density uses `minmax(240px)`, yielding ~six narrow cards at demonstrated desktop widths; “Top speed (mph)” wraps across three lines.
- Collection toolbar + always-visible refresh panel consume too much vertical space.
- Vehicle artwork remains unavailable: the registry is still a single A9Garage-oriented authorization gate, and letter-initial placeholders read as unfinished.
- Compare should inherit the same artwork/typography polish without changing searchable-selector primacy.

## Locked decisions

| Topic | Choice |
|---|---|
| Artwork dependency | **Provider-independent.** GarageLedger must not require A9Garage authorization to show any artwork. Multiple sources coexist; authorization is **per asset**, not one provider-wide switch for unrelated sources. |
| Preferred source | **Authorized local overrides win** over remote candidate URLs. |
| Missing art | **GarageLedger-owned generic vehicle silhouettes** (SVG/WebP cleared for public redistribution), not letter-only initials. |
| ASEC artwork | Site delivery paths are now identified (see Investigation). **Discovery ≠ permission.** Register ASEC URLs only when that asset is explicitly authorized; Terms forbid redistribution without permission. |
| A9Garage artwork | Remains an optional source where permitted; same per-asset gate; binaries/maps stay private. |
| Cohort | **Five-vehicle artwork cohort** before full-catalog production mapping. |
| Comfortable density | Substantially wider cards — generally **3–4 across** at 1280–1920 desktop via content-driven `minmax` (target ~320–380px), not fixed column counts. |
| Compact density | Image-first; typically **5–6 across** where space permits (~180–220px). |
| Table density | Optional third mode only if it reuses existing table components cleanly; otherwise defer. |
| Refresh UX | Compact action → **preview dialog** (policy, eligibility, blocked reasons, explicit confirm). Preserve existing `planCandidateRefresh` / `applyCandidateRefresh` semantics. |
| NSX 124.9 mph | **Audit-only in this PR.** Provenance shows correct km/h→mph conversion of tracker display `201` → `124.9`. Do not change numerical values. Not a systemic conversion bug. |
| Acceptance | Isolated copy of personal-garage revision 4; before/after screenshots; preserve **263 calculated / 13 tracker / 227 pending / 0 verified**; do not mutate live personal-garage. |

## Non-goals

- Storage redesign; new solver; automatic verification / operator confirmation
- Forced speed-unit resolution or changing stored/displayed mph without new evidence
- Unauthorized artwork redistribution; public-git private maps/binaries; workspace snapshot embedding of images
- Full-catalog artwork production before five-vehicle cohort passes
- Overview / Investment redesign
- RC1 mutation; PostgreSQL 5545 / Auction ETL 5544 changes
- Inventing remote URLs or assuming public accessibility grants reuse rights

## Investigation findings

### A. ASEC artwork delivery (separate from JSON)

| Channel | Finding |
|---|---|
| Acquired `private/asec/carSingle-*.json` | **No** image / photo / CDN fields (false negatives if JSON-only). |
| Calculator Guide | Documents per-car blocks **with images**; click-through to Cars Database. |
| Live site JS (`assets/index-*.js`) | Constructs `https://img.asec.tools/${id}.webp` for Cars Database / detail / compare; calculator also uses `images/cars/${link\|carId}.webp`. |
| Verified live | `https://img.asec.tools/1.webp` → **200** `image/webp` (~601×300). Same numeric id works on `https://asec.tools/images/cars/1.webp`. Fallback: `https://img.asec.tools/placeholder.webp`. |
| Cars list `/cars` | Card visuals are CSS/background-driven; EVO cards reference site assets. Detail pages mount `<img class="_carImg_*" src="https://img.asec.tools/{numericId}.webp">`. |
| Mapping key | ASEC **numeric car id**, not GarageLedger slug. Slug-shaped CDN keys 404 (e.g. `mitsubishi-lancer-x-evolution.webp`). |
| Terms of Use (May 2026) | Personal non-commercial use of the Site; **do not reproduce/redistribute content without permission**; no large-scale automated extraction. Game-related marks/content attributed to Gameloft / manufacturers. |

**Implication:** ASEC is a real, separate artwork source path. GarageLedger may record `asecId → img.asec.tools/{id}.webp` in a **private** map only after per-asset (or written ASEC) authorization. Do not hotlink or ship ASEC binaries in public git without permission.

### B. Current GarageLedger registry (PR #28)

- `loadImageRegistry` opens `a9-lite-map.json` only after **provider-wide** `reuse_authorized.json` / `GL_IMAGE_REUSE_AUTHORIZED=1`.
- Gate closed → all placeholders. Letter initials via `artworkInitials`.
- `localOverride` already preferred over `remoteUrl` once the gate is open — but local art still blocked by the global A9-oriented flag.
- Binaries / maps stay under `private/image-registry/` (correct).

### C. Comfortable / toolbar

- `.cards.collection-grid { minmax(240px, 1fr) }` → ~6 columns at ~1440–1600.
- Metric label `Top speed (mph)` from `metrics` in `model.js`; narrow value column + long label causes wrap.
- `RefreshCandidatesPanel` always expands preview chrome + explanatory copy under the mode/density toolbar.

### D. Acura 2017 NSX — 124.9 mph (targeted audit)

| Field | Value |
|---|---|
| `carId` | `acura-2017-nsx` |
| Status | `missing` (no calculated / quick candidate on this row in the audited snapshot) |
| Capture revision | aligned (`0`) |
| Raw visible lines | `TOP SPEED (KM/H)` · stock `190.1` · displayed `201.0` |
| Parsed | `speed_unit: km/h`, `metrics.top_speed.displayed: 201` |
| `candidateFields` | `top_speed_mph: 124.9`, `source: tracker_displayed_unverified` |
| Math | `201 / 1.609344 = 124.896…` → **124.9** via `toCanonicalMph` (`divide_by_1.609344`) |

**Verdict:** Not a conversion defect. Tracker page was in km/h; Auto/Tracker display correctly shows canonical mph. Do not alter the number in this PR. If UX still confuses operators, a later label/provenance polish can surface “from km/h capture” without changing values — out of numerical-change scope here.

## Architecture

```
private/image-registry/          (gitignored payloads)
  registry.json | by-source maps
  assets/local/{carId}.*         (operator imports)
  authorization notes            (per-asset / per-source)

public/ or src/assets/           (redistributable only)
  silhouettes/generic-car.svg    (GarageLedger-owned)

src/image-registry.js            (multi-source resolve + per-asset auth)
src/artwork-import.js            (Node helpers for local import/remove; no workspace writes)
VehicleArtwork.jsx               (silhouette fallback; import affordance hook)
CollectionPage.jsx               (density + compact toolbar)
RefreshCandidatesDialog.jsx      (preview dialog; same plan/apply APIs)
CompareWorkspace.jsx             (shared artwork/typography alignment)
style.css                        (density minmax, metric rows, toolbar)
```

### Resolution order (per car)

1. **Authorized local override** (operator import / authorized local file or blob URL served privately)
2. **Explicitly authorized remote asset** for that car (ASEC / A9 / licensed external / original illustration) — each entry carries its own `authorized` + `source` provenance
3. **GarageLedger generic silhouette** (always available; not gated on third-party auth)
4. Never invent URLs; never treat “URL returns 200” as authorization

Provider-wide `reuse_authorized` is **retired** as a hard gate for all sources. Optional source-level flags may still block an entire remote source (e.g. `sources.a9garage.authorized`) without blocking local or silhouettes.

### Import / change / remove workflow

Per-card (or card menu) actions when running in an operator-capable environment:

- **Import / change:** choose image → store under private local registry → set `localOverride` + `source: operator_local|authorized_local` + `authorized: true` for that car only
- **Remove:** clear local override; fall back to authorized remote if any, else silhouette
- No manual JSON editing required for the five-vehicle cohort path
- Registry mutations never write workspace state / personal-garage snapshots

### Collection density

| Mode | Target | Mechanism |
|---|---|---|
| Comfortable | 3–4 cards @ 1280–1920 | `auto-fill` + `minmax(min(100%, 22rem), 1fr)` (tune to measured screenshots) |
| Compact | 5–6 where space allows | lower minmax (~11–13rem), tighter padding/stat rows |
| Table | optional | reuse existing Collection/Bulk table patterns if clean |

Metric rows: single-line labels (abbreviate to `Top speed` with unit in column header or `mph` suffix on value); right-aligned tabular nums; fixed row height; compact provenance chips.

### Toolbar

- One compact row: search (existing shell filters) · class · display mode · sort · density · **Refresh…** button
- Refresh opens dialog: catalog policy, Preview, Eligible/Blocked/Unchanged, blocked reasons, Apply with existing confirm semantics
- Move long explanatory copy into `<details>` / dialog help
- Keep unverified / stale / pending-confirmation **visible on cards** (do not bury)

### Compare

- Keep searchable `VehicleSelector` primary
- Align artwork frames, titles, metric rows, signed deltas for 2- and 4-vehicle layouts
- Retain table + heatmap alternatives

## Acceptance criteria

Isolated copy of personal-garage revision 4 (no live mutation):

1. Comfortable Collection: ~3–4 wide cards at 1280/1440/1600/1920; metric labels single-line; no three-line “Top speed (mph)” wrap at those widths
2. Compact Collection: image-first denser grid; usable on mobile (1 column ≤760px)
3. Authorized local artwork examples for the five-vehicle cohort
4. Missing-artwork → generic silhouette (not letters)
5. Searchable Compare dropdown unchanged in primacy; 2- and 4-vehicle alignment polished
6. Refresh via dialog; preview/apply counts match prior semantics on isolated copy
7. Evidence counts unchanged: **263 calculated, 13 tracker fallback, 227 pending operator confirmations, 0 verified**
8. Screenshots: before/after for Comfortable, Compact, local art, silhouette fallback, Compare dropdown, 2-/4-vehicle Compare, responsive widths
9. Public git contains only redistribution-cleared silhouette assets; private maps/binaries remain ignored

## Open operator choices (approve with design)

1. Confirm five-vehicle cohort IDs (proposal: one each D/C/B/A/S from unlocked personal set with easy local captures, plus NSX if desired for audit continuity).
2. Confirm silhouette style (side-profile outline vs ¾ view) — must be original GarageLedger art, not scraped game renders.
3. Confirm whether optional Table density ships in #29 or defers.
4. ASEC/A9 remote hotlink remains **off** until written permission; local+silhouette path ships regardless.
