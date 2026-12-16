# A/B/C export variant comparison (revision 78)

**Stop before personal conversion.** Same workspace fingerprint on all three runs: revision **78**, md5 `45bf8d6dfaa1caf7c2bf57a3de652eca`, pre-008, both storage flags off. JSON/CSV identity parity **276/276** identical order within each variant and across A→B→C.

Private outputs (not git):

| Variant | Settings | Directory |
|---|---|---|
| **A** | withhold / estimates off | `~/GarageLedger-Backups/final-acceptance/variant-A-withhold/` |
| **B** | prefer `a9garage` / estimates off | `~/GarageLedger-Backups/final-acceptance/variant-B-a9garage/` |
| **C** | prefer `a9garage` / estimates on | `~/GarageLedger-Backups/final-acceptance/variant-C-a9garage-estimates/` |

Also: `variant-comparison.json`, `residual-gaps-variant-C.csv`. Canonical top-level `garageledger-export-1.*` mirrors **A**.

## Coverage present (276 unlocked)

| Metric | A | B | C |
|---|---:|---:|---:|
| top_speed | 272 | 272 | **276** |
| acceleration | 268 | 268 | **276** |
| handling | 268 | 269 | **276** |
| nitro | 265 | 266 | **276** |
| rank | 274 | 274 | 274 |
| rank_target | 273 | **276** | **276** |
| maximum_air_speed | 14 | 15 | 15 |
| upgrade_costs exact | 263 | 263 | 263 |
| blueprints | 0 | 0 | 0 |

## 43 gross vs 38 net

Gross newly present cells A→B→C = **10 + 33 = 43**. Five of the ten provider wins are extended air/nitro-mode cells that were `permission_gated` on A (not in the 57 non-blueprint actionable set). Net reduction in that set: **57 − 19 = 38** (= 5 in-set provider wins + 33 estimates).

Variant **C** is the practical analysis baseline; Variant **A** remains the conservative comparison. Calculation-correctness investigation is closed.

## Gaps resolved by provider preference (A→B)

**10** cells gained presence when preferring A9Garage (estimates still off):

| Metric | Count | Notes |
|---|---:|---|
| rank_target | 3 | `ferrari-12-cilindri`, `lamborghini-aventador-svj-roadster`, `lamborghini-murcielago-lp-640-roadster` |
| handling | 1 | `ferrari-12-cilindri` → calculated 55.63 |
| nitro | 1 | `ferrari-12-cilindri` → calculated 47.64 |
| maximum_air_speed + nitro modes | 5 | one gold-max car unblocked for air/modes |

No A→B value changes on cells that were already present (0 numeric diffs).

## Gaps resolved by authorized estimates (B→C)

**33** cells move from unavailable → `estimated` (provenance often `saved_build_estimated_unverified` on speeds):

| Metric | Count |
|---|---:|
| nitro | 10 |
| acceleration | 8 |
| handling | 7 |
| top_speed / ground_top_speed | 4 + 4 |

Includes **Devel Sixteen** and **Venom F5** primary dynamics. Estimates are authorized Collection estimates — not confirmed personal absolutes and not OCR imports.

## Residual non-blueprint actionable (variant C)

**19** rows (down from 57 under A):

| Class | Count | Contents |
|---|---:|---|
| `provider_conflict` | 12 | Same 12 upgrade-cost schedule conflicts |
| `missing_personal` | 7 | F40 + Onyx **rank**; Corvette C7.R four epic part counts + upgrade_costs incomplete |

Blueprints remain 276 optional `missing_personal` (not in the 19).

## Genuine missing configuration

- `ferrari-f40` / `peugeot-onyx` — calculated rank still unavailable under A/B/C; targets present (`3530` / `4145`).
- `chevrolet-corvette-c7-r` — missing epic part counts block exact upgrade credits.

## Valid captured observations awaiting confirmation

| Car | Observation | Export |
|---|---|---|
| F40 | OCR RANK 2054 ▸ **3475** | rank unavailable; target 3530 — **not applied** |
| Onyx | OCR RANK 2855 ▸ **4085** | rank unavailable; target 4145 — **not applied** |
| Devel / Venom OCR primaries | displayCapture values | With estimates on, C publishes **estimated** values near OCR (e.g. Devel TS ~344.9 vs OCR 345.1). Still unverified — not durable confirmations. |

## Fixture checks

| Fixture | Expected | Observed | Pass |
|---|---|---|---|
| Venom rank / target | 4787 / 4889 | 4787 calculated / 4889 reference | yes |
| Venom A9 ★5 nitro leaf | 41.09 | Merged conflict still blocks calculated nitro under A/B; C estimates **39.17** (not the conflicted 41.09 absolute) | rank yes; nitro remains conflict-scoped |
| Devel rank / target | 4932 / 5038 | match | yes |

## Remaining calculation / export defects

**None confirmed.** No implementation PR opened.

## Boundaries

Permission-gated extended / unsupported calc remain withheld where applicable. No workspace writes. No conversion / 008 / flag enable / redeploy.
