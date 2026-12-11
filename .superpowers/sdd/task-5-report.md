# Task 5 Report: Public Landing CTA (Option A)

## Status

Implemented Option A for the `local_account` public landing page:

- Signed-out visitors see **Sign in** as the header and primary hero CTA.
- **First-time setup** remains available when `bootstrapRequired` is true.
- Signed-in visitors remain on `/` and see **Open Home** in both CTA locations.
- Both **Open Home** actions call `go('Home')`, which routes to `/app`.
- The existing branded feature-discovery landing remains unchanged and receives no garage state, counts, catalog, or authenticated API payloads.
- Existing login return-path behavior was not changed.

No `LandingPage.jsx` polish was needed after adopting the locked **Open Home** copy.

## Tests

- Added a focused collection-shell assertion for signed-out and signed-in CTA labels/actions.
- Confirmed the new assertion failed against the old **Open garage** / **Open your garage →** copy before implementation.
- `node --test tests/collection-shell.test.js tests/app-routes.test.js`: 27 passed, 0 failed.
- `npm run build`: passed (existing Vite chunk-size warning only).
- `git diff --check`: passed.

## Concerns

The full baseline `npm test` run has two pre-existing, unrelated compare-layout failures:

- `compare rows share one value edge when any delta is shown`
- `two- and four-vehicle compare rows line up`

Baseline result was 507 passed and 2 failed before Task 5 changes. The focused landing/routing suite is green.

## Commit

`fix(landing): Open Home CTA for signed-in visitors on public /`
