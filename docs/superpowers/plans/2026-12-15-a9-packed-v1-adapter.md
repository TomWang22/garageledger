# A9Garage packed-v1 adapter + selective refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a backward-compatible A9Garage details importer for packed `v:1` plus a versioned, selective reference-refresh preview/apply path that keeps provider provenance and personal configurations independent — without bulk overwrite.

**Architecture:** Detect document shape up front. Route list documents through existing `unpackA9Details` / `parseA9DetailsCar`. Expand packed-v1 `cars[]` tuples into the same intermediate records. A pure refresh-preview planner classifies per-vehicle diffs (configured-performance vs target-only vs newly resolved vs genuine conflicts) and emits rollback artifacts. Apply remains separately authorized, revision-checked, and selective. Browser update guards must not treat `skipped_over_budget` alone as proof of a clean working copy.

**Tech Stack:** Node ESM, `src/a9-details.js`, `tools/a9_details_import.mjs`, `src/reference-refresh-preview.js`, node:test fixtures under `tests/fixtures/a9-packed-v1/`.

## Global Constraints

- Baseline freeze: workspace revision **78** until an explicitly authorized write; preserve EVO 42/43, Standard-extended inactive, #80, Tier A, personal data, infrastructure freezes.
- No bulk catalog refresh, publication, reuse attestation, RC2, or cutover in this plan.
- Provider provenance and personal configurations stay independent.
- Fail closed on unknown packed versions and on genuine rank / incomplete-regular conflicts.
- Prefer A9Garage / per-vehicle endpoint choice is UI preference, not a silent catalog mutation.
- Venom surgical overlay already applied at rev 78; do not re-apply as part of adapter work.

---

### Task 1: Synthetic fixtures (list + packed-v1 + unknown)

**Files:**
- Create: `tests/fixtures/a9-packed-v1/venom-list-detail.json`
- Create: `tests/fixtures/a9-packed-v1/venom-packed-v1-snippet.json`
- Create: `tests/fixtures/a9-packed-v1/venom-lite-row.json`
- Create: `tests/fixtures/a9-packed-v1/unknown-format.json`
- Create: `tests/a9-packed-v1-detect.test.js`

**Steps:**
- [ ] Write fixtures: list-shaped detail id 301 with star_5 nitro 41.09; packed `v:1` cars tuple for id 301 with the same star_5 nitro; matching lite row; unknown `{v:2}` stub.
- [ ] Write failing detection tests: `detectA9DetailsFormat(doc)` → `list` | `packed_v1` | throw.
- [ ] Run test — expect FAIL until detector exists.
- [ ] Implement detector in `src/a9-details.js`.
- [ ] Run test — expect PASS.

### Task 2: Packed-v1 → list-compatible detail records

**Files:**
- Modify: `src/a9-details.js`
- Create: `tests/a9-packed-v1-unpack.test.js`

**Steps:**
- [ ] Write failing test: unpack packed Venom snippet → star_profiles[5].nitro === 41.09, no_eip from lite remains 41.77, max 45.61.
- [ ] Implement `expandPackedV1Details(doc)` producing records compatible with `parseA9DetailsCar`.
- [ ] Wire `unpackA9Details` / import tool to detect + expand before parse.
- [ ] Fail closed when `v` present but not `1`, or cars tuples lack required star arrays.
- [ ] Run tests — PASS. Confirm legacy list fixture still parses unchanged.

### Task 3: Diff taxonomy for live-vs-retained audit set

**Files:**
- Create: `src/reference-refresh-classify.js`
- Create: `tests/reference-refresh-classify.test.js`
- Evidence input: `docs/superpowers/evidence/venom-f5-nitro-freshness/live-vs-retained-audit.json`
- Draft taxonomy: `docs/superpowers/evidence/venom-f5-nitro-freshness/catalog-freshness/49-vehicle-taxonomy-draft.json`

**Note on “49”:** The packed-v1 plan historically said “49 vehicles.” The checked-in nitro audit currently yields **45 star-delta rows / 23 unique vehicle ids**. Treat “49” as the prior umbrella label; classification must re-count from the authoritative live-vs-retained artifact (and expand to non-nitro metrics when those diffs are attached). Do not invent a 49-row list.

**Steps:**
- [ ] Define taxonomy enum:
  - `configured_performance_change` — installed/estimated current would move (e.g. Venom 0-EIP 39.85→39.17)
  - `target_only_change` — owned-star / gold-max endpoint moves but configured estimate unchanged under current parts
  - `newly_resolved_field` — null/withheld → concrete value with no opposing provider value
  - `genuine_conflict` — A9 vs ASEC (or live vs retained under merge) disagree after refresh
  - `noise_rounding` — `|round(a·100) − round(b·100)| ≤ 1`
- [ ] Write failing tests covering Venom (configured_performance_change + genuine A9/ASEC conflict on merged nitro), a rounding-only row, and a max-star-only delta.
- [ ] Implement classifier over before/after normalized star metrics + optional installed car snapshot.
- [ ] Emit JSON summary counts; no workspace write.

### Task 4: Refresh preview planner (no writes)

**Files:**
- Create: `src/reference-refresh-preview.js`
- Create: `tests/reference-refresh-preview.test.js`

**Steps:**
- [ ] Write failing test: given before/after normalized Venom rows + sample installed car, preview lists vehicle/profile, old/new nitro, provider identity, source version/fingerprint, configured estimate impact (39.85→39.17), target impact (41.77→41.09), taxonomy class, genuine conflicts, unknown fields.
- [ ] Include rollback stub fields (before fingerprint, restore row pointers) without applying.
- [ ] Implement pure planner; never mutates workspace state.
- [ ] Run tests — PASS.

### Task 5: Versioned selective apply contract (design + dry-run CLI only)

**Files:**
- Create: `tools/a9-reference-refresh-preview.mjs`
- Create: `docs/superpowers/specs/2026-12-15-selective-reference-refresh.md` (short contract)

**Steps:**
- [ ] CLI loads retained private dump + optional live packed file paths (local files only; no network acquisition in this task).
- [ ] Accept allow-list of `car_id` / star / metric selections; default empty selection = preview-only.
- [ ] Emit JSON preview + rollback artifact under `docs/superpowers/evidence/…` or `tmp/`.
- [ ] Document apply gate (separate authorization): revision match, full reference save (`omitUnchangedReferences: false`), per-vehicle rollback, no silent provider preference changes.
- [ ] Explicitly document that **apply is out of band** for this PR wave.

### Task 6: Strengthen working-copy / update guards

**Files:**
- Modify: `src/use-workspace-persistence.js` and/or `src/workspace-postgres.js` (minimal)
- Create: `tests/workspace-update-guard.test.js` (unit-level; no PG personal write)

**Steps:**
- [ ] Codify: `skipped_over_budget` / empty LS cache **does not** prove another tab has no unsaved in-memory edits.
- [ ] Before authoritative reference overlays / selective refresh apply: require either (a) explicit operator ack that all tabs are clean, or (b) server revision + client `editGeneration`/`savedGen` handshake proving no dirty session, or (c) abort.
- [ ] Add regression test documenting the false-negative of LS-sentinel-only checks.
- [ ] Do not clear dirty state on failed saves.

### Task 7: Guardrail docs

**Files:**
- Modify: `docs/ACQUISITION.md` (short note only)
- Modify: `docs/CATALOG.md` (short note only)

**Steps:**
- [ ] Document packed-v1 support + fail-closed behavior.
- [ ] Explicitly state: newer live values are not assumed universally correct; per-vehicle review required.
- [ ] No `--publish`, no workspace write, no reuse attestation in this plan.

---

## Related work (separate plans / authorization)

### Rank cross-metric blocking (Priority A follow-up)

Evidence: `docs/superpowers/evidence/venom-f5-nitro-freshness/rank-regression/rev-78-investigation.md`.

- Nitro-only merge conflict sets `calculation_blocked`, which hard-withholds #79 same-star subtractive rank (candidate **4787** = 4889 − 102).
- Fix must keep fail-closed for genuine rank conflicts and incomplete regulars.
- Not part of packed-v1 adapter merge; land behind its own review.

### Workspace footprint (~34.6 MB JSON)

Evidence: `docs/superpowers/evidence/venom-f5-nitro-freshness/rank-regression/workspace-footprint-rev78.json`.

| Slice | UTF-8 bytes |
|---|---|
| Total `state` JSON | ~34.58 MB |
| `catalogViews` (a9+asec+merged) | ~23.8 MB |
| `catalog` (merged mirror) | ~9.97 MB |
| `cars` | ~0.78 MB |

Architectural follow-up (not this plan): dedupe merged mirror vs `catalogViews.merged`, sparse provider views, or server-side field projection for hydrate — separate spike.

---

## Out of scope (separate authorization)

- Bulk re-import of the live-vs-retained delta set
- Automatic personal catalog overwrite
- New acquisition / reuse attestation
- Standard-extended activation
- Rank `calculation_blocked` metric-scoping fix (Priority A)
- Footprint reduction / hydrate projection
- Merging this plan’s code before review + CI
- Any personal/workspace write while revision 78 acceptance is closed

## Dependency note

Surgical Venom overlay (41.77→41.09 on A9 only) is **already applied** at rev 78 and does **not** require packed-v1. Packed-v1 unlocks safer future refreshes and preview tooling.
