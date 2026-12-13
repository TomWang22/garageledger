# Saved-build calculation integration (PR #58)

**Status:** Implementation authorized (2026-12-12). Operator refinements: mode-aware precedence, one rank ladder, estimate propagation, ordinary save without attestation, working-copy protection, fingerprinted memoization.  
**Base:** cumulative main `d0fbb02` (PR #56–57).  
**Acceptance surface:** isolated UI 5191 / API 8791 / PG 5556. Disposable fixtures only for mutation tests.  
**Approach:** Derive-at-read shared resolver (Approach A). Optional fingerprinted in-memory cache only — no second calculator / persistence architecture.

## Problem

Custom Build Calculated correctly computes Kimera EVO37 at 5★ regulars-maxed EIPs **2/0/2/1** (rank 3064, speed 185, accel 80.18, handling 78.18, nitro ≈56.41 Estimated, 3 epics / 540 000 remaining). After **Save configuration** without in-game attestation, Collection shows Profile 5, **Unavailable**, **Stale tracker**, blank stats, blank current rank, while **Imported rank 3064** remains.

### Causal chain (verified on `d0fbb02`)

1. Calculated save is **`parts_only`**: stars/parts persist; preview numbers do **not** (`savePersistencePlan`, `overwritesCalculatedIntoStorage: false` — intentional PR #53/#55 scope).
2. Parts save bumps `revision` → `displayCapture` / prior `quickCandidate` become revision-stale → Auto excludes them.
3. Legacy Collection candidate planner cannot authorize 2/0/2/1 without validated EIP effects → often **no writable** `quickCandidate`.
4. Auto falls to **Unavailable**. `resolveGarageRank` still prefers finite **`manualRank`** over calculated evidence → Rank N · Imported / garage_rank sort disagree with (blank) performance cells.
5. Ordinary Calculated confirmation still surfaces **prefilled observation attestation**.
6. **Save configuration ≠ Save to PostgreSQL.** Read-only tw5126 PG (`account:fdd44f8b-…`, workspace rev 4 @ 2026-12-12 07:35Z) still had Kimera `parts: {}`, `upgStar: 4`, car rev 0 — tonight’s edit may be browser-working-copy only. Preserve operator dirty/saved state; do not revert Kimera.

## Goals

1. A successfully saved Calculated configuration supplies **supported** performance and rank to Collection and Compare **without** in-game attestation.
2. One shared saved-build resolver reusing Custom Build engines — **no arithmetic duplication**.
3. Coherent **per-metric** evidence precedence; stale imports demoted for current-build resolution.
4. Visible rank, sort rank, and source disclosure **agree** under the selected display policy.
5. Ordinary Calculated (and Manual) save is configuration-centric; optional attestation is Advanced/explicit only.
6. Investment and Analytics consume saved parts/config completeness without treating calculation as verification.

## Non-goals

- Reopen calculator mathematics; fabricate per-EIP performance effects; set `rank_validated`.
- Bulk recalculation writes; automatic personal catalog/config rewrites; overwrite historical imports/`manualRank`/`displayCapture`.
- IndexedDB / normalized-storage redesign; RC2 tag; live cutover; tw5126 credential or automated mutation.
- Treating planning estimates as independently verified observations.

## Architecture

```text
Saved car.parts + owned stars + catalog + estimate pref
        │
        ▼
┌───────────────────────────────────────┐
│  resolveSavedBuild(car, catalog, opts) │  ← NEW shared module
│  calls existing:                       │
│   reference-rank / no-EIP baseline     │
│   attribute endpoints / estimates      │
│   owned-star caps / remaining-cost     │
└───────────────────────────────────────┘
        │
        ├─► Collection Auto / Calculated / cards / table
        ├─► resolveGarageRank (aligned disclosure + sort)
        ├─► Compare sides / deltas / heatmaps
        ├─► Investment remaining (parts + cost engine)
        └─► Analytics config completeness (not “verified”)
```

**Persistence model:** Prefer **derive-at-read** from saved configuration + catalog. Do not store redundant stale numeric copies as the source of truth. Optional cache must carry explicit **configuration fingerprint** + **catalog fingerprint**; mismatch → recompute. Keep `rank_validated` unset.

**Legacy `quickCandidate`:** May remain for older Refresh-candidates flows. Saved-build resolution must not depend on the unsupported-effects legacy path for Custom Build mixes. Do not silently promote Custom Build preview into verified/`manualRank`/tracker channels.

## Source-precedence matrix

### Per-metric performance cells (Top speed / Acceleration / Handling / Nitro)

**Mode-aware:** the ladder below is for **Auto**. Explicit **Calculated** uses saved-build only (never silent import/manual). Explicit Tracker / Verified / Manual / Imported modes respect the selected source.

One **basis per metric** under Auto. Never blend incompatible configurations or silently fill a metric from a stale/other build. `manual_performance` requires `configuration_revision === car.revision`.

| Priority | Basis | When eligible | Disclosure |
|---------:|-------|---------------|------------|
| 1 | `confirmed_current` | Complete observation whose recorded configuration matches **current** saved parts/stars | Verified / confirmed |
| 2 | `manual_performance` | Config-compatible `raw.manual_performance` for that metric | Manual |
| 3 | `saved_build_calculated` | Supported endpoint / installed calc from `resolveSavedBuild` for current parts | Calculated (unverified) |
| 4 | `saved_build_estimated` | Intermediate planning estimate when workspace estimate pref enabled and engine supports it | Calculated · **Estimated** |
| 5 | `historical_import_compatible` | Tracker/`displayCapture` **revision-aligned** and configuration-compatible with current build | Tracker |
| 6 | `unavailable` | Nothing above | — |

**Rules**

- Unavailable on one metric must **not** suppress other supported metrics.
- Revision-mismatched tracker → **Stale tracker** badge allowed; **do not** use those numbers as current-build performance.
- Historical import values remain stored; they are demoted when incompatible/stale relative to the saved build.

### Rank (display, sort, disclosure) — single policy

Audit and unify `resolveGarageRank` with the performance resolver so they cannot contradict.

| Priority | Basis | Notes |
|---------:|-------|-------|
| 1 | Configuration-matched confirmed/verified rank | Independently verified |
| 2 | Explicit current `manual_performance.rank` | User-entered current channel |
| 3 | `saved_build_calculated` rank | From same resolver as Collection Calculated; unverified; `rank_validated` unset |
| 4 | Compatible historical import / tracker-associated rank | Only when still current-build-compatible |
| 5 | Stale `manualRank` (historical import) | **Preserved on the car**; shown as **Imported rank** secondary disclosure only — **must not** win Auto/Calculated current rank, sort, or masquerade as calculated rank after config advanced |
| 6 | Unknown | Rank unavailable |

**Kimera-critical:** After saving 2/0/2/1, current rank/sort under Auto or Calculated must be **calculated 3064**, not “Imported” merely because `manualRank === 3064`. After adding one accel EIP → calculated **3081** while historical `manualRank` remains **3064**.

### Display-mode mapping

| Mode | Performance | Rank policy |
|------|-------------|-------------|
| Auto | Precedence matrix above | Same ladder; prefer saved-build calc over stale import |
| Calculated | Saved-build supported + estimated (pref); else unavailable per metric | Calculated rank when present; import secondary only |
| Tracker | Revision-aligned capture only | Import/tracker rules; no fake calc |
| Verified | Verified observation only | Verified rank only |
| Stock / Gold-max | Explicit reference sides (unchanged) | Reference ranks only |

## Save UX (Calculated / Manual)

### Ordinary Calculated Save configuration

Confirm:

- Configuration changes (owned stars, upgrade status, installed parts).
- Resulting **calculated** performance and rank (from live engines / same as post-save resolver).
- Remaining upgrades and costs.

**Do not** present prefilled historical observed values as part of ordinary confirmation.  
**Do not** require in-game attestation to persist the build.

Optional in-game evidence → **Advanced evidence** / explicit verification action (existing `parts_and_stats` path retained, not deleted).

### Manual

Persist `manual_performance` without mandatory in-game confirmation (already planned in `savePersistencePlan('manual')`). Align confirmation copy with Calculated: no forced observation checkbox for ordinary save.

### Imported

Parts-only; never rewrite historical tracker/`manualRank` on this path.

### PostgreSQL

Remind that durable server publish is **Save to PostgreSQL** (separate). Preserve PR #56–57 hydration, over-budget skip, empty-write refusal, in-memory/unsaved local keep.

## Cross-workspace consumers

| Surface | Integration |
|---------|-------------|
| Collection cards / table | `resolveCollectionStats` consumes saved-build cells; labels Calculated / Estimated / Unverified; Stale tracker only as freshness, not as shown stats source when calc wins |
| Auto / Calculated modes | As matrix |
| Rank sorting | `garage_rank` / `rank` sorts use the **same** rank the disclosure shows under the active display mode |
| Compare | `auto_vs_auto`, `calculated_*`, heatmaps/deltas use shared resolver; mixed-source delta disclosure retained |
| Investment | Saved `parts` + existing remaining-cost engine (not performance verification) |
| Analytics | Configuration completeness / installed parts; calculated ≠ verified / gold-max completion |

## Formatting and preferences

- Preserve PR #56 Asphalt formatting (`formatStat`, adjacent **Estimated**, no embedded `≈` in digits).
- Respect workspace-scoped planning-estimate preference.
- No duplicate attribute tables or technical disclaimer walls on Collection primary chrome.

## Required acceptance case

Sanitized workspace-schema fixture (disposable account / fixture — **not** automated tw5126 mutation):

1. Kimera EVO37 · 5/5 · regulars maxed · EIPs **2/0/2/1** · Calculated · Save **without** observations · persist + reload.
2. Collection **and** Compare: rank **3064** (calculated disclosure), speed **185** mph, accel **80.18**, handling **78.18**, nitro **56.41 Estimated** (estimates on).
3. Investment: **3** missing epics · **540 000** credits remaining.
4. Historical `manualRank` / import channel still **3064**, demoted (not current calculated rank/sort under Calculated/Auto-with-calc).
5. Add one acceleration EIP → save → reload: calculated rank **3081**, accel **80.58 Estimated**, remaining **360 000**; `manualRank` still **3064**.

Also cover: incomplete configs, source conflicts, missing rk, unsupported EVO/OC, estimates disabled, Manual mode, Imported mode, genuine stale observations, Sort vs disclosure agreement.

## Operational guards

- Preserve operator’s latest saved Kimera configuration (browser and/or PG); no revert.
- No automated tw5126 mutations, credential changes, bulk recalc writes, or historical import overwrites.
- Preserve PR #56–57 hydration / empty Save-to-PG safeguards.
- Preserve live **5545**, Auction ETL **5544**, Colima, RC1, research **`de8f2b5`**, sealed backups.
- Keep **5191 / 8791 / 5556** on verified main during acceptance.
- No RC2 tag or permanent cutover.

## Open implementation notes (non-blocking)

- Exact fingerprint schema for optional cache (hash of parts + stars + catalog release ids + estimate pref).
- Whether Advanced evidence UI is a collapsed section vs separate dialog — product-equivalent either way if ordinary save is clean.
- Gradual deprecation of unsupported legacy `quickCandidate` for Custom Build mixes once saved-build path covers Collection.
