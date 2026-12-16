# Stage I2 → I3+ Performance Release Pins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.  
> **I2 authorization covers Tasks 0 only (docs). Do not start Tasks 1+ until a later authorize message.**

**Goal:** Replace embedded Standard performance catalog trees in personal workspaces with immutable `catalog_releases` pins + personal overlays, via dual-read then disposable pins-only — without touching EVO 42/43 or tw5126.

**Architecture:** Extend `catalog_releases` with `kind=performance` and `performance_catalog_payloads` (verified JSONB trees for `asec` / `a9garage`). Workspaces carry `reference_pins` + `catalog_overlays`; expand to legacy `catalog` / `catalogViews` on read. Fail closed on missing/mismatched releases. Spec: `docs/superpowers/specs/2026-12-16-stage-i2-performance-release-pins-design.md`.

**Tech Stack:** Existing Node/Postgres GarageLedger modules, `stableStringify` fingerprints, disposable PG 5556, node:test, Playwright only when authorized later.

## Global Constraints

- Baseline main `7f94e20` (or newer cumulative main when implementing)
- `GL_DROP_DURABLE_CATALOG_MIRROR=false` always; do not reuse for pins-only
- tw5126 rev 78 + personal configs read-only until explicitly authorized
- EVO pointers 42/43 and providers `asec-evo` / `a9garage-evo` untouched
- Standard-extended inactive; #80; Tier A; 5545/5544; Colima; RC1; sealed backups
- No acquisition, attestation, publication, H3 apply, or production cutover in early PRs
- Disposable schemas / fake owners only for writes
- Separate PRs, independent review, CI/GG, report-before-merge

---

## File map (future implementation)

| File | Responsibility |
|---|---|
| `db/00N_performance_catalog_releases.sql` (+ rollback) | DDL for kind/providers/payloads |
| `src/performance-catalog-release.js` | Canonicalize, hash, identity helpers (pure) |
| `server/performance-catalog-store.mjs` | Register/load/verify payloads (operator) |
| `src/workspace-reference-pins.js` | `expandPinsV1`, overlay apply, missing-release errors |
| `src/workspace-reference-fingerprint.js` | Pins+overlays fingerprint material |
| `server/personal-store.mjs` / `src/model.js` | Dual-read expand on read/ingest |
| `tools/register-performance-catalog-release.mjs` | Hash-import CLI (no attestation) |
| `scripts/bench-performance-pins-disposable.mjs` | Size/latency/parity benches |
| `tests/performance-catalog-*.js` + integration | Unit + 5556 |

---

### Task 0: I2 design deliverables (THIS AUTHORIZATION)

**Files:**
- Create: `docs/superpowers/specs/2026-12-16-stage-i2-performance-release-pins-design.md`
- Create: `docs/superpowers/plans/2026-12-16-stage-i2-performance-release-pins.md`

- [x] Architecture spec covering release assessment, workspace contract, migration/recovery, failure matrix, bench plan, PR breakdown
- [x] Implementation plan with independently reviewable PR tasks
- [ ] Open docs PR; CI/GG; independent review; **stop before any DDL/code**

---

### Task 1: I3a — DDL only (later authorize)

**Files:**
- Create: `db/00N_performance_catalog_releases.sql`
- Create: `db/00N_performance_catalog_releases_rollback.sql`
- Modify: `tools/setup_app_role.mjs` (SELECT grants)
- Test: migration apply/rollback on disposable 5556 schema

- [ ] Write failing test that expects `kind` to accept `performance` and rejects `asec-evo` + `performance`
- [ ] Add CHECK extensions + `performance_catalog_payloads` + unique sha index
- [ ] Resolve `UNIQUE(provider, version)` vs legacy `kind=catalog` (namespace versions, forbid overlap, or unique on `(kind, provider, version)` — see spec §1.3)
- [ ] Enforce `payloads.content_sha256 = catalog_releases.sha256` on write (trigger or store assert)
- [ ] Apply/rollback on disposable schema only; prove EVO 42/43 rows unchanged
- [ ] Commit

---

### Task 2: I3b — Register/verify tool (later authorize)

**Files:**
- Create: `src/performance-catalog-release.js`
- Create: `server/performance-catalog-store.mjs`
- Create: `tools/register-performance-catalog-release.mjs`
- Test: `tests/performance-catalog-release.test.js`

- [ ] Hash body with `stableStringify` + sha256; round-trip verify
- [ ] Upsert by sha (identical bytes ⇒ same release, no duplicate body)
- [ ] Provenance records import source **without** attestation/publication events
- [ ] Refuse providers outside `asec`/`a9garage`/`merged`
- [ ] Commit

---

### Task 3: I3c — Dual-read expand (later authorize)

**Files:**
- Create: `src/workspace-reference-pins.js`
- Modify: `src/model.js` (`ingest`)
- Modify: `server/personal-store.mjs` (`readPersonalState`)
- Modify: `src/workspace-reference-fingerprint.js`
- Test: unit + `tests/integration/performance-pins-dual-read.test.js` on 5556

- [ ] `expandPinsV1` loads+verifies releases via triad `id + provider + kind=performance` then sha/payload verify; derives merged via existing merge policy
- [ ] Missing/mismatched sha → `missing_release` / fail closed (no fabricated trees)
- [ ] Legacy rows without pins unchanged
- [ ] Fingerprint accepts pins material; dual-read accepts client-acked legacy or pins fp
- [ ] Commit

---

### Task 4: I3d — Overlays (later authorize)

**Files:**
- Modify: `src/workspace-reference-pins.js`
- Test: fixtures including Venom-shaped nitro overlay

- [ ] Apply overlay only when `base_sha256` matches target row
- [ ] Stale overlay → withheld, not silent apply
- [ ] Account isolation: overlays never written into `performance_catalog_payloads`
- [ ] Commit

---

### Task 5: I4a — Backup/restore (later authorize)

**Files:**
- Modify: export / `annotateWorkspaceRead` / restore ingest paths
- Test: portable backup round-trip on disposable account

- [ ] Export emits expanded trees + pins + overlays
- [ ] Restore: pins hit → use; else register embedded trees as releases then pin
- [ ] Commit

---

### Task 6: I4b — Raw-SQL expand gate (later authorize)

**Files:** every I0 group G tool listed in the inventory

- [ ] Route raw row reads through `expandCatalogMirror` then `expandPinsV1`
- [ ] Integration smoke on compacted and pins-only disposable rows
- [ ] Commit

---

### Task 7: I4c — Disposable 276 benches + parity (later authorize)

**Files:**
- Create: `scripts/bench-performance-pins-disposable.mjs`
- Create: `docs/superpowers/evidence/stage-i2-performance-pins/*`

- [ ] Measure durable JSONB, HTTP, server/client heap, LS eligibility, save/hydrate latency, backup size
- [ ] **Hard gate:** calculation parity for all 276 vehicles (rank + resolved performance; Shelby EVO where equipped)
- [ ] Distinguish serialized vs HTTP vs RAM in README
- [ ] Commit evidence; report-before-merge

---

### Task 8: I5 — Disposable pins-only save (later authorize)

**Files:**
- New env e.g. `GL_WORKSPACE_PINS_ONLY` (default false); **not** Option A flag
- Modify: `savePersonalState` disposable path only

- [ ] Dual-write soak must pass Task 7 parity first
- [ ] Env `GL_WORKSPACE_PINS_ONLY` default false; never alias to `GL_DROP_DURABLE_CATALOG_MIRROR`
- [ ] Hard-block `tw5126` / `fdd44f8b`
- [ ] Rollback path re-embeds trees from pins
- [ ] Commit; no production enablement

---

## Done when (full program)

- Spec reviewed; I3+ authorized separately  
- EVO 42/43 unchanged after every PR  
- Disposable parity 276/276  
- tw5126 still rev 78 legacy embedded until an explicit conversion auth (out of this plan’s default scope)
