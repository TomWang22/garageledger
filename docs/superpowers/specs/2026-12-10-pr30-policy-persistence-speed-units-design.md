# PR #30 Design: Reference-policy persistence + tracker speed-unit correctness

**Date:** 2026-12-10  
**Baseline:** `3938b1d1f24e6ab2116bad175d1cd38c6e429386`  
**Live personal-garage:** revision **4** (immutable during implementation; acceptance uses isolated copies)

## Problem

1. Collection resets `catalogPolicy` to `merged_strict` on reload. ASEC-stamped `quickCandidate.release` values fail exact `release_id` match against composite merged releases → Auto shows tracker/unavailable while offline ASEC-only audits report 263/13/0.
2. Tracker captures labeled `TOP SPEED (KM/H)` often carry native MPH numbers matching ASEC/A9 catalog endpoints. Label-only `toCanonicalMph` understates speeds (e.g. 201 → 124.9).

## Non-goals

No artwork expansion, Overview/Investment redesign, persistence/storage rewrite, solver changes, candidate regeneration, live PG mutation, RC1 / validation / local mutation, PostgreSQL 5545 or Auction ETL 5544 changes.

## A. Reference-policy persistence

### Approach (chosen)

**Persist the operator-selected catalog policy** in lightweight workspace-scoped UI preferences (same class as `garageledger.ui.collectionMode.v1`). Restore on load. Surface the active policy in Collection outside Refresh…. Keep exact release matching. Do **not** broadly accept any `source_releases` entry under merged_strict.

### Alternatives rejected

- Broaden `compatibleQuickCandidate` to any `source_releases` match — bypasses strict conflict withholding.
- Rewrite candidate `release` stamps to merged composite — silently relabels ASEC work as merged; mutates garage data.

### Behavior

| Concern | Rule |
|---|---|
| Pref key | `garageledger.ui.catalogPolicy.v1:<workspaceId>` (localStorage only; never in workspace snapshot) |
| Default when unset | `merged_strict` |
| One-time recovery | If workspace is `personal-garage`, preference unset, and ≥1 revision-aligned candidate has `release` starting with `asec:`, show a non-destructive Collection banner: choose **ASEC-only** (recommended) or keep Strict merged. Choice writes the pref. |
| Collection UI | Visible policy `<select>` in toolbar (labels from `CATALOG_POLICY_LABELS`); Refresh dialog remains a second control for the same state |
| Compare / Quick config / Investment | Continue using the same React `catalogPolicy` state → `calcCatalog`; Compare toolbar shows active policy label for consistency |
| `compatibleQuickCandidate` | Exact `qc.release === catalog[carId].release_id` retained |
| Narrow equivalence (optional, explicit) | Only when exact match fails: accept if `!calculation_blocked`, `conflicts.length === 0`, `qc.release` equals exactly one `source_releases[].release_id`, and provenance remains ASEC/provider-stamped — **never** rewrite `qc.release` or present as merged-strict. If any conflict field exists on the ref, refuse. |
| Workspace isolation | Prefs keyed by workspace id; switching `personal-garage` ↔ `validation-rc1` must not leak policy |

### Persistence tests

Reload, in-app navigation, browser restart (storage survives), workspace switch (prefs isolated).

## B. Tracker speed-unit resolution

### Approach (chosen)

Route Collection / Compare / Review tracker display through corroborated resolution using existing `dualInterpretSpeed` / `resolveSpeedEndpoints`. Keep raw `displayCapture` untouched. Do not use additional/perfect-nitro/modifier values as ordinary top speed.

### Display path contract

`candidateFields(car, {catalog})` → resolves **displayed** ordinary top-speed endpoint only:

1. Collect native endpoints: stock, displayed (exclude additional/modifier from ordinary top-speed identity).
2. Build `referenceMphValues` from active catalog stock/max `top_speed_mph` when present.
3. Pass `displayedUnit` from parsed label; `requestedPageUnit` from capture URL / stored request if present (else null).
4. Per-endpoint resolution; Collection uses **displayed** endpoint’s canonical mph.
5. Outcomes:
   - Corroborated native MPH → `identity_mph` (even if label said KM/H).
   - Corroborated genuine KM/H → convert **once** via `KMH_PER_MPH`.
   - Ambiguous / contradictory without corroboration → `top_speed_mph: null` (incomplete tracker; do not invent).
6. Accel/handling/nitro unchanged (never speed-converted).
7. Expose resolution metadata on the fields object for audits (`speed_resolution`) without mutating captures.

Call sites: `collection-display.js` `fromTracker`, `compare-modes.js` `trackerStats`, Review candidate listing — pass catalog when available.

### Garage-wide remediation report

Read-only audit of all tracker captures among the 276 unlocked cars. Endpoint-level tallies: native MPH, genuine KM/H, contradictory labels, ambiguous, additional/modifier, changed rendered values. Do **not** claim 267 fully resolved performance profiles unless every ordinary endpoint for that car is resolved.

## C. Acceptance

Isolated copy of personal-garage revision 4. Browser assertions on rendered source labels and numbers.

| Case | Expectation |
|---|---|
| Persisted ASEC-only Auto | 263 calculated / 13 tracker / 0 unavailable |
| Acura 2017 NSX tracker | ~201 mph (not 124.9) when corroborated |
| NSX GT3 Evo | Calculated ~191.1 under ASEC-only; Tracker mode ~194.8 when supported |
| Giulia GTAm | Calculated ~191.9; Tracker ~194.8 when supported |
| Ajlani Drakuma | Calculated 274.0, rank 4702 under ASEC-only |
| Fixtures | Genuine KM/H; ambiguous; mixed-unit; strict-merge conflict; policy reload + workspace isolation |
| Fingerprint | 227 acceptance-tooling pending; 0 operator-confirmed; 0 verified; parts/ranks/captures unchanged |

Report metric completeness separately if ambiguous speeds make tracker incomplete.

## D. Docs

Amend `docs/superpowers/specs/2026-12-10-nsx-1249-mph-audit.md`: arithmetic of 201/1.609344=124.9 is correct **if** 201 were km/h; corroboration shows 201 is native mph with a false KM/H label.
