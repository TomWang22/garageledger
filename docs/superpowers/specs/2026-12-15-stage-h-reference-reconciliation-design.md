# Stage H — Reference reconciliation (design / feasibility)

**Status:** planning + read-only feasibility. **No apply. No acquisition. No attestation.**  
**Baseline:** main `90de26d` · rev **78** · tooling from #104.

## Purpose

Produce a complete, classed impact matrix for unlocked personal cars and a prioritized selective-update proposal with provenance and rollback requirements — without mutating any workspace.

## Evidence (read-only)

| Artifact | Role |
|---|---|
| `docs/superpowers/evidence/stage-h-reference-reconciliation/unlocked-276-nitro-preview.json` | Full #104 preview vs slim unlocked export |
| `…/impact-matrix-summary.json` | Class counts + P0 configured rows |
| `…/selective-update-proposal.json` | Prioritized batches + gates |
| `…/venom-f5-nitro-freshness/catalog-freshness/49-vehicle-taxonomy-draft.json` | Authoritative **45** star-delta / **23** vehicle audit |

## Two layers (do not conflate)

### Layer A — Taxonomy audit (45 rows / 23 vehicles)

Historical umbrella label **49** is not a row count. Authoritative nitro audit:

| Class | Rows |
|---|---:|
| `configured_performance_change` | 1 |
| `target_only_change` | 28 |
| `newly_resolved_field` | 0 |
| `genuine_conflict` | 0 |
| `noise_rounding` | 16 |
| **Material (45 − 16)** | **29** |

### Layer B — Unlocked 276 preview (71 nitro delta rows)

Retained list ↔ live packed_v1 across shared cars, classified against owned stars:

| Class | Rows |
|---|---:|
| `configured_performance_change` | **5** |
| `target_only_change` | 24 |
| `newly_resolved_field` | 26 |
| `genuine_conflict` | 0 |
| `noise_rounding` | 16 |
| Preview material (71 − 16) | 55 |
| Live-only cars (not in retained) | 24 |

**P0 configured (owned-star) rows:**

| Car | ★ | before → after |
|---|---:|---|
| chevrolet-corvette-c7-r | 5 | 57.03 → 57.31 |
| mercedes-benz-clk-gtr | 5 | 57.24 → 58.49 |
| ferrari-12-cilindri | 1 | 51.25 → 54.75 |
| vanda-electrics-dendrobium | 6 | 84.92 → 84.90 |
| hennessey-venom-f5 | 5 | 41.77 → 41.09 |

## Prioritized selective-update proposal

| Batch | Priority | Class | Action when authorized |
|---|---|---|---|
| 1 | **P0** | configured_performance_change | Surgical per-vehicle overlay; full reference save; rollback stubs mandatory |
| 2 | P1 | genuine_conflict | Prefer-provider decision first (currently **0** nitro rows) |
| 3 | P2 | newly_resolved_field | Fill null→value after Prefer policy locked |
| 4 | P3 | target_only_change | Catalog completeness / non-owned stars |
| 5 | skip | noise_rounding | Never apply (`|round(a·100)−round(b·100)|≤1`) |

### Provenance required (any future apply)

1. Retained list snapshot identity  
2. Live packed_v1 unpack fingerprint  
3. Workspace revision **78** match (**independent** actual server read — fixture-supplied fingerprints in Stage H evidence are evidence-only)  
4. Catalog reference fingerprint match  
5. Single-tab clean-copy proof via `assertConcurrencyGuardsForMutation` (gate lives here under provenance, not rollback)

### Rollback required

- Per-row `restoreValue` + before/after fingerprints (already emitted by preview)  
- `omitUnchangedReferences: false` on reference-changing saves  
- Operator-held rollback JSON before write; no silent overwrite

## Feasibility

- **Ready now:** matrix + proposal + guards + packed unpack (deployed).  
- **Blocked without new auth:** any WC write, Prefer-policy change beyond preview, multi-metric (non-nitro) expansion, live-only 24-car import.  
- **Risk:** taxonomy Layer A vs preview Layer B counts differ by construction (audit subset vs all shared-car deltas × owned-star intersection). Operators must cite the layer.

## Proposed PR boundaries (future)

| PR | Scope | Out of scope |
|---|---|---|
| H1 | Commit Stage H evidence + this design (docs only) | Apply |
| H2 | Optional: multi-metric classify (accel/hand/TS) preview | Apply |
| H3 | Apply authorization for **P0 only** (one PR per batch or per car) | Bulk import, attest |

**Stop:** no implementation beyond docs/evidence unless separately authorized.
