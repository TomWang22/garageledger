# PR #56 acceptance / pre-merge findings

**Branch:** `feat/pr56-home-import-format`  
**Base:** main `b1e904b` (PR #55)  
**Date:** 2026-12-12  
**Gate:** Report only — **do not merge** until operator conditional authorization after this report.

## Summary

| Area | Verdict |
|------|---------|
| Home 0/0 flash | **Fixed** — `garageStatus` loading/empty/error/ready; placeholders while loading; failed fetch ≠ empty |
| Imported vs Calculated (Kimera) | **Historical channels, not a mapping bug** — capture time now surfaces; Import & Review refresh CTA |
| Asphalt formatting | **Fixed** — shared `asphalt-format.js`; digits never embed `≈`; Estimated is adjacent |

Engines, tw5126, 5545/5544, research `de8f2b5`, and estimate prefs are untouched.

## 1. Home hydration

### Behavior
- `useWorkspacePersistence` always fetches PostgreSQL when a server path exists (no “skip if LS has cars”).
- Status machine: `loading` → `ready` | `empty` | `error`, plus `retryHydrate` and `hydrateMeta` (`bytes`, `ms`, LS hit, quota outcome).
- `AuthenticatedHome` shows loading copy + placeholder metrics (never numeric 0/0 while loading); empty vs error copy; Retry on error.

### Measured hydrate (read-only local evidence)

| Payload | Bytes | Cars | Notes |
|---------|------:|-----:|-------|
| Pretty personal backup file | **61 999 969** | 300 | Operator export formatting — **not** the API wire size |
| Compact authenticated state (`JSON.stringify` after ingest) | **32 024 605** | 300 | Matches persist-accept export (~32 MB) |
| Compact API envelope `{state,revision}` | ~32 024 630 | 300 | Still ≫ browser cache |
| Local read+parse+ingest of backup | **409 ms** | 300 | File I/O evidence, not end-to-end browser startup |
| `fixtures/demo-workspace.json` | 29 499 | 5 | Under budget |

### Browser-cache policy (post-authorization follow-up)

- Budget: `WORKSPACE_BROWSER_CACHE_BUDGET_BYTES` = **2 MiB** (`src/workspace-browser-cache.js`).
- Compact personal workspace (~32 MB) **skips** full-payload `localStorage` write instead of repeatedly quota-failing.
- Same-key under-budget recovery is replaced with a `skipped_over_budget` sentinel (other keys untouched) so cold start does not paint stale tallies.
- Always fetch PG, but **keep** a differing browser working copy (unsaved local commits / cold LS ahead of server) until Save to PostgreSQL.
- PG authority, in-memory working copy, Save to PostgreSQL, and private JSON backup preserved.
- No IndexedDB / normalized-storage migration in this PR.

## 2. Imported provenance (Kimera EVO37)

Read-only audit against personal backup + Dec 9 tracker capture channel:

| Metric | Calculated 2/0/2/1 (catalog draft) | Imported (card) | Origin |
|--------|-------------------------------------|-----------------|--------|
| Rank | 3064 | 3064 | `manualRank` |
| Top speed | 185.0 | **184.7** | Tracker displayed; KM/H label → mph identity |
| Accel | 80.18 | **80.73** | Tracker displayed |
| Handling | 78.18 | **77.81** | Tracker displayed |
| Nitro | ≈56.41 estimate | **56.79** | Tracker displayed |

Backup fields: `star: 5`, `upgStar: 4`, `captured_at: 2026-12-09T11:09:09.234Z`.

Post-fix `readImportedPerformance` disclosure (from backup car):

> A9Garage card · displayed column · captured 2026-12-09T11:09:09.234Z · rank from manualRank · independent of draft configuration · ASEC/A9Garage catalog endpoints are not personal live performance · speed resolved as mph (card labeled km/h).

CTA: **Refresh via Import & Review** → existing Import & Review flow (no silent Calculated overwrite).

**Note:** Capture-channel storage still uses `toFixed(1)` in `display-capture.js` (unchanged this PR); UI formatting is separate.

## 3. Asphalt formatting

- New `src/asphalt-format.js`: `formatStat`, `formatRank`, `formatCredits` (full/compact), `formatStatDelta`, `statPresentation`.
- Wired: Collection/Compare (`stat-display` / `StatDisplay` / `compare-resolution`), Custom Build (`buildStatText` + panels), ConfigurationEditor Imported/Manual, Investment `CreditAmount`, Quick Config, Garage Completion, Overview credits.
- Estimate marker is **Estimated** adjacent text / aria — not embedded in digits.
- Investment partial-cost `≈ N*` basis markers retained (not planning-estimate Estimated).

## 4. Tests

- Unit suite: **903 pass / 0 fail** (`node --test 'tests/*.test.js'`; 1 skipped elsewhere).
- New: `tests/asphalt-format.test.js`, `tests/imported-provenance.test.js`; Home/persistence source gates in `authenticated-home.test.js`.
- Updated: Kimera PR55 acceptance (`56.41` / `80.58` digits without `≈`), stat-display rank separators / MPH strip-`.0`, compare imported rank `1,500`, Investment compact via `formatCredits`, `main.jsx` line budget 47.

Disposable-account delayed `/workspace` e2e and Playwright visual smoke were **not** run in this implementation pass (unit + read-only personal backup evidence only). Recommend those before merge if the operator wants live UI confirmation on 5191/8791.

## 5. Preserve checklist

- [x] No calculator engine / rank solver changes  
- [x] No silent personal refresh / no `displayCaptureHistory` array  
- [x] No IndexedDB redesign  
- [x] tw5126 / 5545 / 5544 / research `de8f2b5` not mutated  

## Ask

Conditional merge authorization after review of this report (and optional e2e/visual if desired).
