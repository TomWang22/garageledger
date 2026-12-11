# Task 2 report — Sort keys and class grouping

## Status

Implemented with test-first red/green coverage.

## Changes

- Extended `sortCollectionCars` with garage rank, gold-max reference rank, name, top speed, acceleration, handling, nitro, owned stars, and preserved Garage order.
- Added ascending/descending sorting, deterministic name/car-ID tie breakers, and missing-last behavior in both directions.
- Added optional D/C/B/A/S/Unknown grouping; it is disabled and documented as a no-op for a selected class.
- Added versioned localStorage preferences with the unset default of garage rank descending and class grouping enabled.
- Wired Collection sort, direction, and grouping controls plus active-policy helper text.
- Added per-card garage-rank value/source disclosure without changing stored rank data.

## TDD evidence

- Red: new tests initially failed on missing sort preference exports and missing UI controls.
- Green: focused sorting/grouping/preference and UI contract tests passed after implementation.

## Verification

- `npm test` — 527 passed, 0 failed.
- `npm run build` — passed; Vite retained its existing large-chunk advisory.
- `git diff --check` — passed.

## Concerns

- No functional blockers. The production build still reports a bundle chunk above 500 kB; this task did not increase scope to bundle splitting.
