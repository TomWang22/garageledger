# A9Garage packed-v1 adapter Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a backward-compatible A9Garage details importer that accepts both the legacy list-shaped `api_cars_details.json` and the current R2 packed `v:1` document, failing closed on unknown formats — without performing bulk re-import or overwriting personal catalogs.

**Architecture:** Detect document shape up front. Route list documents through the existing `unpackA9Details` / `parseA9DetailsCar` path. Add a packed-v1 unpacker that expands `cars[]` tuples into the same intermediate detail records the list parser already consumes (or directly into normalized cars). Keep lite join / identity resolution unchanged. A separate refresh-preview planner consumes before/after normalized rows and reports metric diffs + configured-performance impact; preview only.

**Tech Stack:** Node ESM, existing `src/a9-details.js`, `tools/a9_details_import.mjs`, node:test fixtures under `tests/fixtures/a9-packed-v1/`.

---

### Task 1: Synthetic fixtures (list + packed-v1 + unknown)

**Files:**
- Create: `tests/fixtures/a9-packed-v1/venom-list-detail.json`
- Create: `tests/fixtures/a9-packed-v1/venom-packed-v1-snippet.json`
- Create: `tests/fixtures/a9-packed-v1/venom-lite-row.json`
- Create: `tests/fixtures/a9-packed-v1/unknown-format.json`
- Create: `tests/a9-packed-v1-detect.test.js`

**Steps:**
1. Write fixtures: list-shaped detail id 301 with star_5 nitro 41.09; packed `v:1` cars tuple for id 301 with the same star_5 nitro; matching lite row; unknown `{v:2}` stub.
2. Write failing detection tests: `detectA9DetailsFormat(doc)` → `list` | `packed_v1` | throw.
3. Run test — expect FAIL until detector exists.
4. Implement detector in `src/a9-details.js`.
5. Run test — expect PASS.

### Task 2: Packed-v1 → list-compatible detail records

**Files:**
- Modify: `src/a9-details.js`
- Create: `tests/a9-packed-v1-unpack.test.js`

**Steps:**
1. Write failing test: unpack packed Venom snippet → star_profiles[5].nitro === 41.09, no_eip from lite remains 41.77, max 45.61.
2. Implement `expandPackedV1Details(doc)` producing `{id, stars: {star_N: {rank, stats}}, …}` records compatible with `parseA9DetailsCar`.
3. Wire `unpackA9Details` / import tool to detect + expand before parse.
4. Fail closed when `v` present but not `1`, or cars tuples lack required star arrays.
5. Run tests — PASS. Confirm legacy list fixture still parses unchanged.

### Task 3: Refresh preview planner (no writes)

**Files:**
- Create: `src/reference-refresh-preview.js`
- Create: `tests/reference-refresh-preview.test.js`

**Steps:**
1. Write failing test: given before/after normalized Venom rows + a sample installed car, preview lists vehicle/profile, old/new nitro, provider identity, source version/fingerprint, configured estimate impact (39.85→39.17), target impact (41.77→41.09), genuine conflicts, unknown fields.
2. Implement pure planner; never mutates workspace state.
3. Run tests — PASS.

### Task 4: Operator preview CLI (dry-run only)

**Files:**
- Create: `tools/a9-reference-refresh-preview.mjs`

**Steps:**
1. CLI loads retained private dump + optional live packed file paths (local files only; no network acquisition in this task).
2. Emits JSON preview to `tmp/` / evidence dir.
3. Document that bulk apply / attestation / workspace overlay remain separately authorized.

### Task 5: Guardrails

**Files:**
- Modify: `docs/ACQUISITION.md` (short note only)
- Modify: `docs/CATALOG.md` (short note only)

**Steps:**
1. Document packed-v1 support + fail-closed behavior.
2. Explicitly state: newer live values are not assumed universally correct; per-vehicle review required.
3. No `--publish`, no workspace write, no reuse attestation in this plan.

---

## Out of scope (separate authorization)
- Bulk re-import of the 49 live-vs-retained delta vehicles
- Automatic personal catalog overwrite
- New acquisition / reuse attestation
- Standard-extended activation
- Merging this plan’s code before review + CI

## Dependency on Venom Option 1
Surgical Venom overlay (41.77→41.09 on A9 only) does **not** require packed-v1. Packed-v1 unlocks safer future refreshes and preview tooling.
