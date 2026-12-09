# Reference acquisition and publication

A9Garage and ASEC are external sources. Public pages and observed network endpoints may be inspected for schema research; that does not grant redistribution rights. Prefer maintainer-provided exports when available. Never commit raw third-party dumps, personal garage exports, or credentials.

## Observed public access (v0.8.4)
- ASEC: `/.netlify/functions/carsList`, `/.netlify/functions/carSingle?carID=`
- A9Garage: R2/jsDelivr `api_cars_lite.json` / `api_cars_details.json` referenced by `app.js`
- Browser captures via `tools/capture_reference_page.js` for DOM validation

Normalize authorized/reviewed data into the envelope in `tools/catalog-example.json`. Each car supports class, max_stars, stock_stats, max_stats, star_profiles, no_eip_stats, evo_supported, upgrade_costs and optional evo_parts. Upgrade entries: metric, kind (`stage`/`common`/`rare`/`epic`), slot, credits, required_stars. Unknown fields remain null.

```sh
node tools/catalog.mjs normalized.json
node --env-file=.env tools/catalog.mjs normalized.json --publish
```

`--publish` requires `reuse_authorized=true` (operator attestation for local personal catalog use — not a license determination). `redistribution_authorized` is a separate flag and defaults to false; unknown `game_version` values must not be marked `game_version_compatible`. Envelope validation lives in `src/catalog-release.js`. The example fixture is intentionally not publishable. Latest per-car reference release is exposed by `GET /catalog`. UI must not overwrite verified observations with reference candidates.
