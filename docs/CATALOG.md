# Reference acquisition and publication

A9Garage and ASEC are external sources. Public pages and observed network endpoints may be inspected for schema research; that does not grant redistribution rights. Prefer maintainer-provided exports when available. Never commit raw third-party dumps, personal garage exports, or credentials.

## Observed public access (v0.8.4)
- ASEC: `/.netlify/functions/carsList`, `/.netlify/functions/carSingle?carID=`
- A9Garage: R2/jsDelivr `api_cars_lite.json` / `api_cars_details.json` referenced by `app.js`
- Browser captures via `tools/capture_reference_page.js` for DOM validation

Normalize authorized/reviewed data into the envelope in `tools/catalog-example.json`. Each car supports class, max_stars, stock_stats, max_stats, star_profiles, no_eip_stats, evo_supported, upgrade_costs and optional evo_parts. Upgrade entries: metric, kind (`stage`/`common`/`rare`/`epic`), slot, credits, required_stars. Unknown fields remain null.

A9Garage details import supports packed `v:1` and legacy list shapes. Packed support does **not** authorize bulk re-import, personal overwrite, `--publish`, or reuse attestation — those remain separate operator gates. Prefer per-vehicle preview (`tools/a9-reference-refresh-preview.mjs`) before any selective apply.

```sh
node tools/catalog.mjs normalized.json
node --env-file=.env tools/catalog.mjs normalized.json --publish
```

`--publish` requires `reuse_authorized=true` (operator attestation for local personal catalog use — not a license determination). `redistribution_authorized` is a separate flag and defaults to false; unknown `game_version` values must not be marked `game_version_compatible`. Envelope validation lives in `src/catalog-release.js`. The example fixture is intentionally not publishable. Latest per-car reference release is exposed by `GET /catalog`. When verified Standard performance releases exist, that route merges those trees; otherwise it reads `car_versions`. UI must not overwrite verified observations with reference candidates.

## Add blueprint requirements to an existing workspace
Export the workspace with **Backup JSON**. Reuse the acquired ASEC cohort (its `raw_provider.bp_patterns` is sufficient). Regenerate the A9 details document **offline** if it predates BP retention: those older normalized details omitted both the joined lite BP string and the details pattern.

```sh
node tools/a9_details_import.mjs private/api_cars_lite.json private/api_cars_details.json private/a9-details-with-bp.json
node tools/refresh_catalog_blueprints.mjs private/workspace-backup.json private/asec-cohort-normalized.json private/a9-details-with-bp.json private/workspace-with-bp.json
```

Import the new backup into the originating workspace and use its normal save path. The command does not access a database, overwrite its input, or require publishing a release. It overlays `raw.blueprint_schedule` on matching rows in `catalog` and any existing `catalogViews.{merged,asec,a9}`. It leaves other reference fields, release IDs, candidates and car revisions intact. The schedule carries its own source release IDs. A conflicting max-star count must be resolved before the BP overlay can be applied.

The strict view includes BPS observations from the workspace's own tracker captures. For example, a disputed unlock withholds the unlock and total, not the agreeing higher-star costs. Source-only views use only that provider's BP observations. Agreement between A9Garage and ASEC is not an independent verification.
