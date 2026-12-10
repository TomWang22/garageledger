# Investigation: Collection Auto source selection + tracker speed units (post–PR #29)

**Date:** 2026-12-10  
**Baseline:** `3938b1d1f24e6ab2116bad175d1cd38c6e429386`  
**Live personal-garage:** revision **4** (unchanged during this investigation)  
**Status:** Root causes identified — **no implementation in this document**

## Executive summary

Two separate problems explain the operator screenshots.

1. **Source selection is not a PR #29 resolver rewrite.** Browser Collection defaults to catalog policy **`merged_strict`**. ASEC-refreshed `quickCandidate.release` values are `asec:live-netlify-carSingle-2026-12-09`, while merged catalog `release_id` is a JSON multi-source string. `compatibleQuickCandidate` therefore rejects **all 263** revision-aligned calculated candidates under the default policy → Auto falls through to tracker or unavailable. Post-merge acceptance counted **ASEC-only**, which reports 263/13/0 and does **not** match the default UI.

2. **Tracker speeds labeled `TOP SPEED (KM/H)` are numerically already MPH** for the audited cars (and a large garage cohort). They match ASEC/A9 canonical `top_speed_mph` stock/max endpoints. Dividing by 1.609344 understates speed (e.g. NSX 201 → 124.9). The prior NSX note only proved arithmetic, not that 201 was km/h.

---

## Issue 1 — Source-selection / coverage mismatch

### Browser wiring (actual rendered path)

| Layer | Behavior |
|---|---|
| `main.jsx` | `useState('merged_strict')` — **not** persisted across reload |
| `calcCatalog` | `selectCatalog(state.catalog, catalogViews, catalogPolicy)` |
| `CollectionPage` | `sortCollectionCars(cars, mode, catalog, …)` → `resolveCollectionStats` |
| Auto rule | `compatibleQuickCandidate` (revision + **exact** `qc.release === catalog[carId].release_id`) → else tracker → else unavailable |
| Preference persisted | Display mode only (`garageledger.ui.collectionMode.v1`). Catalog policy resets to merged_strict on reload |

PR #29 did **not** change `collection-display.js` or `catalog-policy.js` relative to `4b23393` (PR #28 merge). Diff on those files in the PR #29 range is empty.

### Coverage under each policy (personal-garage rev 4, offline = same resolver as UI)

| Policy | Calculated | Tracker | Unavailable |
|---|---:|---:|---:|
| **merged_strict (browser default)** | **0** | **49** | **227** |
| **asec_only (post-merge audit assumption)** | **263** | **13** | **0** |

Candidate inventory: **263** revision-aligned `quickCandidate` rows; **263** stamped `release: asec:live-netlify-carSingle-2026-12-09`; **0** compatible under merged_strict; **263** compatible under asec_only.

### Four example vehicles

| carId | car rev | qc rev | qc.release | qc stats (mph / a / h / n / rank) | merged release_id | compatible merged? | Auto merged_strict | Auto asec_only |
|---|---:|---:|---|---|---|---|---|---|
| `acura-2017-nsx` | 0 | — | *no qc* | — | multi-source JSON | n/a | **Tracker** 124.9 / 84.32 / 63.02 / 54.66 | Tracker (same; no qc) |
| `acura-nsx-gt3-evo` | 0 | 0 | `asec:…` | 191.13 / 70.13 / 79.24 / 67.41 / null | multi-source JSON | **no** | **Tracker** 121.0 / 73.62 / 85.02 / 72.86 | **Calculated** 191.1… |
| `ajlani-drakuma` | 1 | 1 | `asec:…` | 274.02 / 81.56 / 47.91 / 60.58 / **4702** | multi-source JSON | **no** | **Unavailable** (tracker capture rev **0** ≠ car rev **1** → stale, not usable) | **Calculated** 274.0… |
| `alfa-romeo-giulia-gtam` | 0 | 0 | `asec:…` | 191.94 / 74.24 / 43.66 / 39.97 / null | multi-source JSON | **no** | **Tracker** 121.0 / 76.95 / 47.74 / 48.53 | **Calculated** 191.9… |

Exact reject reason for calculated (when qc present):  
`compatibleQuickCandidate` → `qc.release !== (catalog[carId].release_id ?? null)`  
because merged `release_id` is `JSON.stringify([[provider, release], …])` from `catalog-merge.js`, not the ASEC release string stamped on candidates at refresh.

### Browser reproduction (isolated assertions; live PG not written)

Script blocked PUT/POST to `personal-garage` and artwork. Fresh load `?workspace=personal-garage`:

| Vehicle | Default merged_strict (rendered) | After session switch to ASEC-only |
|---|---|---|
| Acura 2017 NSX | Tracker · **124.9 mph** | Tracker · 124.9 mph |
| Acura NSX GT3 Evo | Tracker · **121.0 mph** | Calculated · **191.1 mph** |
| Ajlani Drakuma | Unavailable · — · Stale tracker | Calculated · **274.0 mph** |
| Alfa Romeo Giulia GTAm | Tracker · **121.0 mph** | Calculated · **191.9 mph** |

Artifacts: `private/hci-audit-2026-12-10/pr29-source-regression/browser-assertions.json` (+ screenshots).

This matches the operator’s PR #28 (ASEC-only / post-refresh session) vs PR #29 live (default merged_strict after reload) comparison. **Not** unexplained data loss of candidates.

### Why post-merge audit disagreed with the UI

The audit called `resolveCollectionStats` with **`asec_only`**. The UI, unless the operator re-selects ASEC-only in Refresh…, uses **`merged_strict`**. Same function, different catalog argument.

### PR #28 vs PR #29

| Question | Finding |
|---|---|
| Did PR #29 change Auto acceptance rules? | **No** |
| Did PR #29 change default catalog policy? | **No** (still `merged_strict`) |
| What changed operationally? | Refresh UI moved into a dialog; policy still session-only. After reload, Collection again uses merged_strict while candidates remain ASEC-stamped |
| Are candidates still on disk? | **Yes** — 263 revision-aligned ASEC candidates intact |

---

## Issue 2 — Speed-unit interpretation

### Method

For each car: raw capture lines, parsed unit, displayed number, `candidateFields` mph, ASEC/A9/merged reference stock/max **already stored as mph**, ratio vs calculated when present.

### Cohort

#### Acura 2017 NSX

| Field | Value |
|---|---|
| Raw | `TOP SPEED (KM/H)` · stock **190.1** · displayed **201.0** |
| Requested page unit | **not stored** on this `displayCapture` |
| Parsed label | `km/h` |
| Current UI mph | **124.9** (`201 / 1.609344`) |
| ASEC/A9 stock / max mph | **190.14** / **201.01** |
| Corroboration | Capture stock/displayed **match mph endpoints**, not km/h (190 mph ≈ 306 km/h if genuine) |
| Confidence | **High** that numerical values are **already mph** with a **false KM/H label** |
| Correct identity path | `identity_mph` → **201** (not 124.9) |
| Upstream conversion | Catalog refs already mph; capture numbers align with those mph figures |

#### Acura NSX GT3 Evo

| Field | Value |
|---|---|
| Raw | `TOP SPEED (KM/H)` · **183.3** / **194.8** |
| Converted UI | **121.0** mph |
| qc (ASEC) | **191.13** mph |
| ASEC stock / max mph | **183.30** / **195.36** |
| displayed / qc | **1.019** (displayed ≈ max mph, not km/h) |
| Confidence | **High** — mislabeled mph; conversion harmful |

#### Alfa Romeo Giulia GTAm

| Field | Value |
|---|---|
| Raw | `TOP SPEED (KM/H)` · **186.4** / **194.8** |
| Converted UI | **121.0** mph |
| qc | **191.94** mph |
| ASEC stock / max mph | **186.41** / **195.11** |
| Confidence | **High** — same pattern |

### Garage-wide read-only scan

Among cars with revision-aligned calculated + km/h-labeled tracker: **36** with `calcMph / trackerMph ≈ 1.609` (near `KMH_PER_MPH`), i.e. tracker “mph” after conversion ≈ calculated/1.609 while **displayed ≈ calculated**. Examples: CLK GTR, C7.R, Senna GTR, Zonda Cinque, … Pattern is systemic for this capture set, not three one-offs.

**Do not** multiply all speeds by 1.609344. Prefer corroboration: if labeled km/h but stock/displayed match catalog mph endpoints within tolerance → treat as mph (or mark unit **ambiguous/unknown** until confirmed). Modifier-only / non-corroborated rows stay unresolved.

---

## Minimal corrective plan (implementation later — not in this pass)

### A. Collection Auto / release compatibility (priority)

1. **Fix `compatibleQuickCandidate` (or release equality helper)** so under merged catalogs a candidate remains compatible when `qc.release` equals **any** `raw.source_releases[].release_id` (or `calculation_policy_release`), not only the composite `release_id` string.  
   *Alternative (weaker):* persist Collection catalog-policy preference / default personal post-ASEC-refresh UX to `asec_only` — restores screenshots but leaves merged_strict Auto broken for ASEC-stamped candidates.
2. Keep Refresh… policy selector; make **active Collection policy visible** on the Collection toolbar (not only inside the dialog).
3. Acceptance: browser assertions on rendered source labels + numeric samples under **default** policy and under ASEC-only; stop treating asec_only-only offline tallies as UI acceptance.
4. **Do not** regenerate candidates or rewrite personal-garage to “fix” coverage.

### B. Tracker speed units (separate change set)

1. Extend unit resolution with **catalog corroboration** (stock/displayed vs reference mph) and confidence; false KM/H labels → identity mph or ambiguous.
2. Re-evaluate `candidateFields` / displayCapture parse path for existing captures **without** blind rescale.
3. Garage-wide report of remediations before applying; preserve raw capture text.
4. NSX audit doc should be amended: 124.9 is arithmetically correct **if** 201 were km/h; corroboration now says 201 is **mph**.

### C. Non-goals (unchanged)

No artwork expansion, Overview/Investment redesign, storage redesign, forced unit resolution for ambiguous modifiers, live personal-garage mutation during investigation, RC1 / PG 5545 / Auction 5544 changes.

---

## Preservation checks (this investigation)

| Item | Status |
|---|---|
| personal-garage revision | **4** (read-only SELECT; no PUT) |
| Acceptance-tooling confirmations | Still **227** (fingerprint unchanged) |
| Verified observations | Still **0** |
| Revision-aligned ASEC candidates | Still **263** |
| validation / local / PG 5545 / Auction 5544 | Untouched |
| Candidate regeneration | **Not run** |

Full write-up path: `docs/superpowers/specs/2026-12-10-pr29-collection-auto-regression-investigation.md`  
Browser evidence: `private/hci-audit-2026-12-10/pr29-source-regression/`
