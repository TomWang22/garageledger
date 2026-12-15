# A9 packed-v1 refresh preview evidence

**Mode:** preview only (`wrote_workspace: false`). No publication, apply, or attestation.

## Denominators

| Label | Count |
|---|---:|
| Historical umbrella (plan wording) | 49 |
| Audit `star_nitro_deltas` rows | 45 |
| Unique vehicle identities in audit | 23 |
| Audit material star-delta rows (45 − noise) | 29 |
| Unlocked workspace configs previewed | 276 |
| Nitro delta preview rows (retained list ↔ live packed) | 71 |
| Preview material rows (71 − noise) | 55 |
| Live-only cars (not in retained) | 24 (= 378 − 354 shared) |

## Artifacts

- `unlocked-276-nitro-preview.json` — full field-level nitro preview against slim unlocked export (rev 78 read-only).
- `concurrency-guard-sample.json` — multi-tab + `skipped_over_budget` fails clean-copy proof.
- `disposable-acceptance.json` — acceptance stamp (stop before merge / publish / apply / attest).
- Taxonomy draft: `../venom-f5-nitro-freshness/catalog-freshness/49-vehicle-taxonomy-draft.json`
- Footprint: `../venom-f5-nitro-freshness/rank-regression/workspace-footprint-rev78.json` (~34.58 MB)

## Reproduce (clean-guard sample)

Independent `actual-*` values must come from a separate server/workspace read.
The committed clean preview was generated with the flags below (not a tautology of
`--expected-revision` alone).

```sh
node tools/a9-reference-refresh-preview.mjs \
  --retained-details=private/api_cars_details.json \
  --retained-lite=private/api_cars_lite.json \
  --live-details=/path/to/live-packed-details.json \
  --live-lite=/path/to/live-lite.json \
  --workspace-json=tmp/tw5126-unlocked-slim-rev78.json \
  --expected-revision=78 \
  --actual-revision=78 \
  --expected-fingerprint=<independent-fingerprint> \
  --actual-fingerprint=<independent-fingerprint> \
  --open-tab-count=1 \
  --out=docs/superpowers/evidence/a9-packed-v1-preview/unlocked-276-nitro-preview.json
```

Without `--actual-revision`, fingerprints, and `--open-tab-count`, the tool still
emits the same preview rows but `concurrency_guard.ok` is false and
`clean_working_copy_proven` is false.
