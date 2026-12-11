# Task 5 — Collection card UI

Status: complete. Commit subject: `feat(collection): show star and blueprint progression on cards`.

- Collection now shows a star strip with a screen-reader label, an owned/max count, and the next star's incremental BP cost and shortfall. “Maximum stars reached” describes stars only. The secondary upgrade reference shows **Stock** for profile 0.
- `CollectionPage` passes the existing selected catalog's `raw.blueprint_schedule` to `VehicleCard`; the card uses `resolveBlueprintProgression`. A missing/disputed cost, missing balance, stale observation, and recorded zero have different presentations. Only the resolver's ready flags produce badges. Key/BP unlock is distinct from star-up, even for locked vehicles with stars.
- Class colors, rank sources, EVO, confirmation badges, card actions, and Compare's existing identity layout are preserved. No filter, editor, persistence, or password-reveal changes.

## Verification

- Red: seven real rendering cases failed against the original Owned/Profile/Max strip. Green: all seven passed. The tests render the actual Collection page for schedule wiring and the card directly for individual states.
- `node --test --test-concurrency=1 --test-reporter=spec 'tests/*.test.js'`: 624 passed, 0 failed, 0 skipped.
- Chromium smoke check on a synthetic 2/4 car: the star group was accessible as “2 of 4 stars owned” and the 23/60 BP balance showed a shortfall of 37. Progression content fit comfortable and compact layouts, including a 172 px content width, without horizontal overflow.
- Production build and `git diff --check` passed. Vite emitted its existing chunk-size advisory.

No blockers. No live-account or database acceptance tests were run for this display-only task.
