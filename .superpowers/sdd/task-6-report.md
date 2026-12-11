# Task 6 report — Investment presentation polish

## Status

Complete. Investment now separates acceptance-prepared tooling records from operator-confirmed records, displays compact credit amounts with exact values in hover titles and the technical detail section, and states the shared installed/remaining cohort and denominator.

No analytics, solver, or cost-accounting logic changed.

## Commit

- `3ea1591 feat(investment): polish cost presentation`

## TDD evidence

- RED: `node --test tests/investment-presentation.test.js` failed all 3 presentation assertions before implementation.
- GREEN: the focused suite passes 3/3.

## Verification

- `npm test` — 544/544 passed.
- Isolated-port Investment Playwright tests — 2/2 passed.
- `npm run build` — passed.
- `git diff --check` — passed before commit.

## Concerns

- No Task 6 blocker.
- The build retains the existing Vite warning for a bundle over 500 kB.
- The default Playwright server initially reused a stale server on port 5173; final browser verification used this worktree on isolated port 5187.
