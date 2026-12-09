# Provider conflict handling

When ASEC and A9Garage disagree on a normalized field, GarageLedger **does not** silently prefer either source.

`src/catalog-merge.js` records conflicting paths under `raw.conflicts` and leaves the merged value **null** for those paths (`calculation_blocked` when identity/profile/effect paths conflict).

## Post-RC1 measured dual-cover disagreements

After expanded ASEC acquisition, **43** disagreeing field cells across **5** unlocked cars were measured (private field-level dump; not redistributed):

- Ferrari 12 Cilindri
- Lamborghini Aventador SVJ Roadster
- Lamborghini Murciélago LP 640 Roadster
- Mercedes-Benz CLK GTR
- Mosler Super GT

Typical patterns: small **rank** deltas (often 1–6) and occasional **handling/nitro** skew. These are treated as **release/processing divergence**, not automatic unit bugs and not in-game ground truth.

## Numerical-5 vs merge-18 (distinct sets)

| Set | Meaning | Count | Calculation impact |
|---|---|---:|---|
| **Numerical-5** | Dual-cover audit found unequal normalized stats between ASEC and A9 | 5 | Subset of merge conflicts; all five also appear in merge-18 |
| **Merge-18** | Merged catalog record has `raw.conflicts` and/or `calculation_blocked` | 18 | Only conflicts on `class` / `max_stars` / `stock_stats` / `max_stats` / `star_profiles` / `epic_effects` / `no_eip_stats` set `calculation_blocked` |

**Intersection:** all 5 numerical vehicles are inside the 18.  
**Merge-only (13):** mostly `upgrade_costs` disagreements (and one `evo_supported`). Those paths **do not** set `calculation_blocked`, so batch eligibility usually remains intact under merged mode (cost completeness is forced false when schedules conflict).

**Eligibility under strict modes (measured):**

| Mode | Eligible | Notes |
|---|---:|---|
| ASEC-only | 263/276 | Full non-modifier ceiling; provenance = ASEC release |
| A9-only | 259/276 | 4 cars absent from A9 dump |
| Merged (strict) | 259/276 | 4 cars incomplete after calc-blocking profile/stat conflicts (12 Cilindri, SVJ Roadster, CLK GTR, Mosler). Murciélago stays modifier-blocked in every mode |

Source-specific modes must keep explicit provenance. Never silent-prefer a provider or splice incompatible profile fields.

## Operator rule

Review conflicts explicitly. Do not merge incompatible values into a single “best” reference for automatic batch application.
