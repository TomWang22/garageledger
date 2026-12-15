# A9 packed-v1 refresh preview evidence

**Mode:** preview only (`wrote_workspace: false`). No publication, apply, or attestation.

## Denominators

| Label | Count |
|---|---:|
| Historical umbrella (plan wording) | 49 |
| Audit `star_nitro_deltas` rows | 45 |
| Unique vehicle identities in audit | 23 |
| Unlocked workspace configs previewed | 276 |
| Nitro delta preview rows (retained list ↔ live packed) | see `unlocked-276-nitro-preview.json` |

## Artifacts

- `unlocked-276-nitro-preview.json` — full field-level nitro preview against slim unlocked export (rev 78 read-only).
- `concurrency-guard-sample.json` — multi-tab + `skipped_over_budget` fails clean-copy proof.
- Taxonomy draft: `../venom-f5-nitro-freshness/catalog-freshness/49-vehicle-taxonomy-draft.json`
- Footprint: `../venom-f5-nitro-freshness/rank-regression/workspace-footprint-rev78.json` (~34.58 MB)

## Reproduce

```sh
node tools/a9-reference-refresh-preview.mjs \
  --retained-details=private/api_cars_details.json \
  --retained-lite=private/api_cars_lite.json \
  --live-details=/path/to/live-packed-details.json \
  --live-lite=/path/to/live-lite.json \
  --workspace-json=tmp/tw5126-unlocked-slim-rev78.json \
  --expected-revision=78 \
  --out=docs/superpowers/evidence/a9-packed-v1-preview/unlocked-276-nitro-preview.json
```
