# Task 4 report — Authenticated Home feature hub

## Status

DONE_WITH_CONCERNS

Implemented the authenticated `/app` feature hub with six distinct whole-card navigation
buttons, live ownership/review/Auto-availability values, original inline SVG compositions,
responsive 3×2 / 2-column / 1-column layouts, and the shared catalog-policy chooser.
Configuration opens **My Garage → Completion**; Garage Analytics remains `/app/overview`.

The local-account catalog preference now uses `localSession.ownerKey` (`account:*`) while
named workspaces retain `workspaceId`. Home and existing workspaces consume the same
`catalogPolicy` state and `onCatalogPolicy` writer. Home reuses the established explicit
ASEC recovery checks and never silently switches policy.

## Files

- Added `src/authenticated-home-cards.js`
- Added `src/AuthenticatedHome.jsx`
- Added `tests/authenticated-home.test.js`
- Updated `src/main.jsx`, `src/style.css`, and the superseded Task 3 shell assertion

## TDD evidence

RED:

```text
node --test tests/authenticated-home.test.js
5 failed — buildHomeCards was undefined, AuthenticatedHome.jsx was absent,
and Workspace still rendered the placeholder.
```

GREEN:

```text
node --test tests/authenticated-home.test.js
5 passed

node --test tests/authenticated-home.test.js tests/overview-dashboard.test.js tests/catalog-policy-pref.test.js
20 passed

node --test --test-concurrency=1 'tests/*.test.js'
509 passed

npm run build
passed (existing >500 kB chunk advisory only)
```

`npm test` was also run twice. All product assertions passed, but the two existing
Playwright-backed layout tests intermittently crashed concurrent Chromium launches with
SIGSEGV. Both tests passed when rerun serially, and the complete serial suite passed.

## Visual and accessibility review

- Desktop: measured 1120 px grid, three equal 365 px columns, no policy overflow.
- Mobile at 390 px: one 358 px column, no document, summary, or policy overflow.
- Tablet breakpoint is two columns at 980 px; mobile switches to one at 640 px.
- All six targets are native buttons with accessible names and visible focus rings.
- Keyboard Enter on **My Garage** navigated to `/app/garage`.
- Reduced-motion rules remove card movement; long usernames and card copy can wrap.
- Empty-data artwork remains complete because all six illustrations are local inline SVG.
- No remote images or invented costs, performance results, or coverage claims are shown.

## Concerns

The visual review used the honest empty state because the isolated workspace API was not
running; populated counts are covered by pure model tests. Parallel Chromium startup is
unstable in this environment, while the serial full suite is green.

## Review finding fix — approved feature names

Updated the authenticated Home card titles from **Investment** to
**Investment Planner** and from **Configuration** to **Configuration Center**.
The title assertion now verifies all six approved names: My Garage, Car Compare,
Investment Planner, Configuration Center, Garage Analytics, and Import & Review.

```text
node --test tests/authenticated-home.test.js
5 tests passed, 0 failed
duration_ms 75.837667
```
