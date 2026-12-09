# Extraction runbook

## Evidence and limitations

The December 8 ownership export has 300 unique IDs, 276 unlocked and 24 locked. None of the records includes four actual performance statistics. Public listing https://a9garage.pages.dev/cars exposes class-labeled links. Public Camaro page https://a9garage.pages.dev/car/chevrolet-camaro-lt exposes a standard stock/max table. https://a9garage.pages.dev/evo exposes supported identities but component effects were not retrieved. No verified API endpoint, license or cost table has been acquired.

## Inspect the source before automating

Use Chrome DevTools on public pages: Network > Fetch/XHR and JS, reload, select a car or change a part. Inspect response schema and initiator. If no request occurs, investigate public frontend resources. Do not bypass login, anti-bot controls or restrictions. Obtain permission for bulk acquisition and redistribution. A sanitized HAR from a public-only browsing session can be inspected locally with `python3 tools/inspect_har.py file.har` (outputs aggregate MIME categories/status only; never share raw HARs containing credentials). Record observed resource URLs and field meanings separately, with authorization and provenance. Do not assume a public URL is a supported API.

## Personal card capture

Run the reviewed DevTools snippet on the user's own visible garage, not a public catalog. Export the matching ownership file first. Capture collects visible text from Edit-associated cards, attempts name reconciliation, rejects duplicates and emits missing IDs. Names split across lines are normalized; overlapping names are resolved by the longest contained candidate only if unique. This is heuristic and must be validated against the actual DOM. Inspect captured identities before importing. If the garage is virtualized, capture each visible batch separately, using the same export; do not assume a single capture covers all cars. Repeated captures update candidate records, not verified observations.

The parser intentionally accepts only ordered TOP SPEED (MPH or KM/H), ACCELERATION, HANDLING, NITRO rows with 2 or 3 plain positive numeric values. First value is treated as stock candidate, second as displayed candidate, third as additional value (not presumed current or max). Any extra labels, nitro speed badges, ambiguous layout or trailing text can trigger rejection. The raw card remains available. Validate semantics against the actual page before changing selectors. No rank inferred. Speed conversion uses 1.609344 km/h per mph, rounds to one decimal for editor display, and retains original capture. Imported capture is bound to the latest export timestamp and local revision. This is not cryptographic identity proof; verify source and configuration manually.

## Reference pipeline

Discover resources using tools/discover.py only with authorization. Use tools/capture_public.js on an individual public car page, then tools/normalize_capture.py for strict stock/max normalization. Publish authorized normalized data using tools/catalog.mjs. Keep unknown class, star cap, cost and effects null. Never turn stock or max reference stats into a verified current observation automatically.

## Acceptance evidence required

- Actual capture count, missing IDs, duplicate IDs, unmatched controls.
- Inspect 8 representative cars (standard max, stock, partial EIP, no-EIP, manual rank, EVO, similar name, locked excluded).
- Confirm the displayed number role for each metric and any extra nitro badge.
- Confirm capture imports cannot overwrite verified values, stale candidates cannot be applied, export/restore retains raw data.
- Test on the full 276-car export; do not claim 276 successful captures before measuring it.
