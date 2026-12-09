# ASEC capture ingestion (v0.7 alpha)

This is an offline adapter for authorized rendered text, not a live scraper or an external API. Direct network access was unavailable during development. The public Devel Sixteen page https://asec.tools/cars/306 was inspected for its section structure: stock, star headings, per-stat part counts, cumulative costs, and no-EIP endpoint. Synthetic fixtures test the parser. No external dataset is bundled.

## Run locally

1. Confirm acquisition and reuse permission with the source. Open one car page in Chrome. Select km/h or mph, verify units and the ordering of the four part-count columns (speed, acceleration, handling, nitro). Copy rendered text to a local file; inspect it for headings and values. Browser text may differ from the indexed text format; adjust parser with a real saved fixture if needed.
2. Create a private manifest, e.g.:

```json
{"version":"local-test-001","captures":[{"file":"private/devel.txt","carId":"devel-sixteen","name":"Devel Sixteen","carClass":"S","maxStars":6,"sourceUrl":"https://asec.tools/cars/306","speedUnit":"km/h","orderConfirmed":true}]}
```

Identity mappings and units are explicit human-confirmed inputs, not automatically discovered. Run from the repository root:

```sh
node tools/asec_import.mjs private/manifest.json private/normalized.json
node tools/catalog.mjs private/normalized.json
node tools/batch_audit.mjs /path/to/garage.json private/normalized.json
```

3. Inspect issues and compare normalized records with original pages. The generated envelope deliberately sets reuse_authorized=false. Only after actual authorization, verified mappings and validation, set true and use the existing catalog publisher with --publish. Keep private captures outside Git. The parser emits cumulative slot requirements, stage costs expanded per attribute, and first eligible star inferred from cumulative counts; does not assert exact within-star prerequisites. A failed cost reconciliation suppresses the entire cost schedule but retains other fields. Unknown stats remain null. Existing workspace speed is mph; source unit is explicit and conversion uses 1.609344.
4. Load catalog from Settings, open Quick configuration, choose Batch. Select eligible rows and save candidates; confirm in My Garage > Bulk edit. The individual editor supports no-EIP and all-EIP presets. Batch candidates never update verified observations. No-EIP imports are blocked if missing effects prevent complete calculations. Rank overrides and EVO/OC are routed to manual review. Batch audit reports actual coverage, not hypothetical savings.

## Still missing
- Live HTML/DOM fixtures and automatic authorized catalog discovery, source mapping verification, A9Garage rank/effect extraction, independently validated per-slot stat effects, unit and rounding validation. No assumed per-EIP average is marked validated.
- Field-level merging was added in v0.8; see MULTI-SOURCE.md. Explicit game-version compatibility and reviewed identity mapping remain required.
- PostgreSQL integration, browser build/runtime, OAuth and tenant isolation tests. See V1-GATES.md.
