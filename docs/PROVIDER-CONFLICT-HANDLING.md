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

## Operator rule

Review conflicts explicitly. Do not merge incompatible values into a single “best” reference for automatic batch application.
