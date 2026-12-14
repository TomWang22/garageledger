# Approach 3 — read-only reference enrichment preview

**Status:** Preview only — no personal catalog refresh, workspace mutation, `rank_validated` promotion, RC2, or cutover.  
**Inputs:** post-#77 garage coverage audit + acquired `/tmp/a9-rank-backup.json` (read-only).  
**Freezes:** tw5126 · Manual Shelby · releases 42/43 · 5191/8791/5556 · 5545/5544.

## Cohort

| Measure | Count |
|---------|------:|
| Unlocked cars | 276 |
| Below max-star | 50 |
| Below-max with `pr` | 45 |
| Below-max with `rk` (catalog today) | 0 |
| Below-max same-star full rank endpoint | 49 |
| Below-max same-star no-EIP endpoint | 0 |

## Before / after (reference-only)

### Before Slice 2
- Absolute calculated below-max: **0**
- Relative EIP computable from data but UI-nulled on withhold: **45**

### After Approaches 1+2 (engine; no enrichment)
- Relative EIP strip when `pr` + epic caps known: **45/50**
- Absolute via same-star subtractive when regulars maxed + same-star full + `pr`: **45/50 candidates**
- Devel mandatory: configured **4932**, remaining EIP rank **106**, profile5 top speed **345.1 mph** (canonical MPH)

### Approach 3 ingest preview (not applied)
- Acquired rank backup records: **344**
- Records with `rk`: **344**
- Records with `pr`: **344**
- Below-max catalog rows still missing `rk`: **50**
- Same-star no-EIP endpoints still missing below-max: **50** (blocks equal-share performance estimates; rank/cost unaffected)

## Compatibility / conflicts
- Hard-gated source-conflict cars remain withheld.
- Full rk/pr vs same-star subtractive disagreement → `path_disagreement` gate; relative EIP retained.
- Do not infer performance-stat deltas from rank contributions alone.

## Machine-readable
`docs/superpowers/specs/2026-12-13-post77-approach3-enrichment-preview.json`
