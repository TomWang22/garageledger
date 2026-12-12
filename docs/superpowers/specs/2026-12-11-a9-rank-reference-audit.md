# A9 rank-reference audit (catalog-wide)

**Audited:** 2026-12-11  
**Sources:** A9 backup `api_rank.json` (public CDN mirror of documented A9 backup data) vs `private/a9-details-normalized.json`, cross-checked against `private/asec-cohort-normalized.json`  
**Tool:** `tools/a9_rank_reference_audit.mjs` → machine JSON at `private/a9-rank-reference-audit.json` (gitignored private)  
**Permission posture:** counts and derived summaries only. Raw `api_rank.json` is **not** committed to the public repository. Restricted A9 scripts were not bypassed (`a9_unpack.js` remains 403).

---

## Encoding

| Field | Shape | Working interpretation |
|---|---|---|
| `pr` | 4 × `[common, rare, epic]` integers | Per-attribute import-part **rank** contributions. Attribute order: top_speed, acceleration, handling, nitro |
| `rk` | N × 4 integers (N varies; often 10–12) | Regular-stage rank reference rows per attribute. Present for all mapped cars; **not** production-validated |

Gold-max reconciliation used in this audit:

```text
sum_attr( epic_rank[attr] × gold_max_epic_slots[attr] )  ?==  (max_stats.rank − no_eip_stats.rank)
```

An exact match is **endpoint bookkeeping**. It does **not** set `rank_validated` and does **not** prove every intermediate configuration is additive in-game.

---

## Coverage tallies

| Metric | Count |
|---|---:|
| Rank table entries | **344** |
| A9 details cars | **354** |
| Rank IDs mapped to details identity | **344** (100%) |
| Rank IDs unmapped | **0** |
| Details cars missing rank row | **10** |
| `pr` parse OK / fail | **344 / 0** |
| `rk` parse OK / fail | **344 / 0** |
| Both no-EIP and gold ranks present | **344** |
| Gold-max epic slot maps known | **344** |
| Asymmetric **max-star** epic slots | **0** |
| Mid-star asymmetric epic profiles | **200** profiles · **152** cars |
| Zero EIP at max stars | **9** |
| Gold-max epic-sum **exact** vs package Δrank | **344 / 344** (100%) |
| Gold-max epic-sum mismatch | **0** |
| Mid-star full-package steps with new EIP unlocks | **702** |
| Mid-star step equals new-EIP rank sum alone | **0** |
| Mid-star step includes other rank movement | **702** |
| EVO-capable cars with rank row | **15** |
| ASEC overlap / endpoint agree / disagree | **269 / 267 / 2** |

---

## Key findings

1. **Identity mapping is complete for the rank table.** All 344 `api_rank` IDs resolve through A9 details `provider_car_id`. Ten details cars lack rank rows (mostly security variants with negative provider IDs, plus a few normal cars: Ferrari F40, CLK GTR, 12 Cilindri, Mazzanti).

2. **Gold-max epic bookkeeping reconciles 100%** of comparable cars: source epic rank × max-star epic slots sums exactly to the no-EIP→gold package Δrank. Kimera’s +31/+17/+11/+10 × 2 slots = 138 is the general pattern, not a one-off.

3. **That still is not independent validation.** Mid-star full-package rank steps **never** equal newly unlocked EIP rank sums alone (0 / 702). Regular upgrades also move rank between stars. Do not treat additive EIP rank as a complete star model.

4. **Max-star EIP slot maps are symmetric** in this A9 details extract (0 asymmetric at max). **Mid-star asymmetry is common** (152 cars). UI must keep using owned-star cumulative caps, never assume equal mid-star EIP limits.

5. **Zero-EIP cars still carry nonzero epic rank numbers** in `pr` (all 9 zero-slot cars). Package Δrank is 0, so bookkeeping still “exact,” but the UI must show **N/A** for zero slots and must **not** present those epic ranks as applicable upgrades.

6. **ASEC vs A9 endpoint disagreement** on 2 overlapping cars (Murciélago LP 640 Roadster; Aventador SVJ Roadster). Experimental rank preview must pin a single catalog policy and refuse mixed disagreeing baselines.

7. **Common/rare rank arrays** parse cleanly (no negatives) but were **not** endpoint-reconciled here — no-EIP already includes all regulars. They remain source-reported references for future partial-regular research only.

8. **EVO/OC:** 15 EVO-capable cars have rank rows. Existing product gates already withhold EIP estimates under EVO/OC; experimental rank preview must do the same.

---

## Provenance classes (for design)

Keep these distinct in any future ingest shape:

| Class | Meaning | May set `rank_validated`? |
|---|---|---|
| `source_reported` | Values from A9 `pr`/`rk` or reviewed page capture | **No** |
| `endpoint_reconciled` | Package-sum bookkeeping matched no-EIP→gold | **No** |
| `independently_validated` | Reviewed in-game / attested promotion | **Yes** (only path) |

Production calculation gates stay fail-closed without `rank_validated: true` / `stat_validated: true`.

---

## Implication for experimental rank preview

- Data quality for **source-reported epic rank references** is high at gold-max bookkeeping level.
- Preview may be designed as **opt-in / experimental / off by default** after operator review of this report.
- **Do not implement** the solver until that review. Even then: not for Auto, Collection garage-rank sorting, Compare, verified evidence, Analytics completion, or production candidates.
- Exact endpoints remain the honest default build/target numbers.
