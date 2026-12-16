# Stage I — Catalog storage separation (decision-ready architecture)

**Status:** architecture proposal + disposable-fixture feasibility. **No migration. No cutover.**  
**Extends:** `2026-12-15-catalog-dedupe-architecture.md`  
**Baseline:** main `90de26d` · rev **78** footprint ~**34.58 MB** · browser LS budget **2 MiB**.

### Option-letter remap (vs earlier dedupe note)

| This Stage I doc | Earlier `catalog-dedupe-architecture.md` |
|---|---|
| A drop durable `catalog` mirror | A (same) |
| B sparse provider views | B (same) |
| C content-addressed blobs | *(new)* — not the old “server projection” |
| D reuse `catalog_releases` pins (**preferred end-state**) | Was “normalized tables, longer horizon / out of scope” |
| E server projection (thin GET) | Was labeled **C** in the dedupe note |

D moved from out-of-scope to preferred because `catalog_releases` + EVO pointers already exist in-tree; content fingerprints from C refine D rather than replacing it.

## Goals

1. Shrink durable personal workspace payloads without losing historical reproducibility.  
2. Keep manual corrections, provider preferences, EVO pins, account isolation, backup portability, and Tier A compatibility.  
3. Allow dual-read during migration and a reversible cutover.

## Constraints / freezes

- tw5126 revision **78** unchanged  
- EVO pointers **42 / 43**  
- Standard-extended inactive  
- #80, Tier A, live **5545**, Auction ETL **5544**, Colima, RC1, sealed backups  
- Personal configurations: **read-only** for this stage  
- Benchmarks: **disposable fixtures only** (no frozen account writes)

## Measured problem (rev 78)

| Slice | ~MB | Role |
|---|---:|---|
| Total `state` | 34.58 | Full JSONB workspace |
| `catalogViews` (a9+asec+merged) | 23.79 | Triple materialization |
| `catalog` | 9.97 | Legacy merged mirror (≈ `catalogViews.merged`) |
| `cars` | 0.78 | Personal garage |

Browser cache cannot hold full state → `skipped_over_budget` (not clean-tab proof).

## Options compared

### Option A — Drop durable `catalog` mirror (first cut)

- Persist `catalogViews` only; ephemeral in-memory `catalog` alias on hydrate for one release.  
- **Savings:** ~10 MB durable/wire.  
- **Fits 2 MiB LS?** No (still ~23 MB views).  
- **Compatibility:** high if `selectCatalog`/`merged_strict` audited.  
- **Reversibility:** re-materialize `catalog` from `catalogViews.merged` on rollback.

### Option B — Sparse provider views (delta documents)

- Full `merged`; `a9`/`asec` store disagreeing fields + provenance only.  
- **Savings:** large when Prefer-resolution converges (fixture ~9.6 MB).  
- **Fits LS?** Still typically no until deltas are tiny.  
- **Risk:** overlay/rollback and fingerprint canonicalization must be delta-aware.

### Option C — Content-addressed immutable catalog blobs

- Workspace stores `catalog_ref: { sha256, provider_pins }` + cars only.  
- Blobs in object/table storage keyed by hash; expand on hydrate.  
- **Savings:** workspace ~tens of KB; catalogs shared across accounts.  
- **Fits LS?** Yes for stub; expanded session still needs RAM.  
- **Compatibility:** dual-read expands to legacy shape for Backup JSON / Compare.  
- **Reproducibility:** excellent (hash pin); needs garbage-collection policy.

### Option D — Reuse existing `catalog_releases` + pointers

- Already used for EVO (`catalog_releases`, `evo_reference_pointers`).  
- Extend kind/`provider` for A9Garage/ASEC **performance** catalogs (not only evo).  
- Workspace holds release IDs + optional sparse overlays for manual corrections.  
- **Savings:** same class as C if full trees leave the personal row.  
- **Compatibility:** strongest with current server patterns; account isolation via workspace overlays, not shared mutable catalogs.  
- **Tier A:** omit-unchanged reference saves already fingerprint-based; pins replace embedded trees.

### Option E — Server projection only (thin GET)

- DB keeps full trees (or C/D); hydrate returns cars + stubs; fetch-per-car.  
- Helps browser; does not shrink PostgreSQL personal rows unless combined with A–D.

## Recommendation

**Sequence:**

1. **I-A (docs+flag):** Inventory `state.catalog` readers/writers; feature-flag Option A on disposable accounts only.  
2. **I-D design spike:** Map performance catalogs onto `catalog_releases` (content sha + version), workspace `reference_pins`, dual-read expander.  
3. **I-C if needed:** Content-addressed blob store when release rows are too coarse (per-car surgical overlays).  
4. Defer B until Prefer-path convergence is stable post Stage H apply (separate auth).  
5. E as orthogonal UX optimization after A or D lands.

**Preferred durable end-state:** **D (+ sparse personal overlays)** — small personal workspace referencing immutable catalog versions, with ephemeral expansion for legacy consumers.

```
workspace.state ≈ {
  cars,                    // personal
  reference_pins: {        // immutable
    a9_release_id, asec_release_id, merged_policy_id, sha256?
  },
  catalog_overlays?: {     // manual corrections / Prefer diffs only
    [carId]: { ...delta, provenance }
  },
  // catalog + catalogViews omitted from durable row (expanded in memory / export)
}
```

## Disposable-fixture feasibility (synthetic)

Evidence: `docs/superpowers/evidence/stage-i-catalog-storage/disposable-fixture-bench.json`  
Sized from rev‑78 proportions; **not** a live Tier A PG round-trip; **no personal account**.

| Approach | ~UTF-8 MB | Save serialize p50 (ms) | Cold parse p50 (ms) | Fits 2 MiB LS? |
|---|---:|---:|---:|---|
| Full (today-like) | 32.26 | 91 | 119 | No |
| A drop `catalog` | 22.74 | 63 | 78 | No |
| B sparse deltas | 9.55 | 27 | 32 | No |
| C content-addressed stub | 0.03 | 0.07 | 0.3 | **Yes** |
| D release pins | 0.03 | 0.07 | 0.3 | **Yes** |

**Recovery:** C/D require expand-from-pin (fixture expand serialize ~same as full cold path once materializing views). Dual-read keeps Backup JSON able to emit expanded legacy shape on demand.

**Caveat:** Real Tier A save p50/p95 must be re-measured on disposable schema with `bench-workspace-save-tiera.mjs` after I-A/I-D prototypes — out of scope until implementation auth.

## Preservation matrix

| Concern | How preserved |
|---|---|
| Historical reproducibility | Immutable release sha / content hash pins |
| Manual corrections | `catalog_overlays` in personal row |
| Provider preferences | Policy id + Prefer metadata on overlays |
| EVO pins | Existing `evo_reference_pointers` 42/43 untouched |
| Account isolation | Overlays + cars per `workspaces.id`; shared catalogs read-only |
| Backup portability | Export path expands pins → full `catalogViews` JSON |
| Tier A | Fingerprint gates; omit-unchanged becomes “pins unchanged” |

## Incremental migration (when authorized)

1. **Dual-read:** writers emit pins **and** embedded views; readers prefer pins if present.  
2. **Disposable soak:** new accounts on flag; parity tests vs expanded legacy.  
3. **Omit embedded views** on save when pins verify (fingerprint match).  
4. **Cutover:** stop writing embedded trees; keep expand-on-read for one release.  
5. **Rollback:** re-embed from pins into `catalogViews`/`catalog` and clear flag — reversible as long as blobs/releases retained.

## Proposed PR boundaries (future)

| PR | Scope | Out of scope |
|---|---|---|
| I0 | This design + fixture bench evidence (docs only) | Code |
| I1 | Inventory `catalog` vs `catalogViews` readers (report PR) | Behavior change |
| I2 | Option A behind flag on disposable accounts | tw5126, live 5545 |
| I3 | `catalog_releases` performance kind + workspace pins + dual-read expander | Cutover |
| I4 | Export/Backup expand path + Tier A bench on disposable | Personal apply |
| I5 | Reversible cutover flag (ops-gated) | RC2, sealed backup rewrite |

## Non-goals (this stage)

- No schema migration on frozen accounts  
- No tw5126 rewrite  
- No Stage H apply  
- No EVO pointer movement  
- No Colima / 5545 / 5544 changes  

**Stop before implementation authorization.**
