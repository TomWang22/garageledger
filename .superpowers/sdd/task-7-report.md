# Task 7 — Collection progression filters and sorting

Status: complete. Commit subject: `feat(collection): filter and sort by blueprint progression`.

- **Owned garage:** maximum stars, unlocked below maximum, ready to star up with BP, and unknown or stale wallet. A recorded zero is known. An unknown next cost is not BP-ready, even if the balance is known.
- **Locked / key-required:** includes current locked records and owned cars with a key unlock in the selected catalog. It reuses the inventory editor without adding locked cars to Compare or the active roster. Unlock readiness uses its own label. Filtering away a draft excludes it from save but preserves it when the row returns.
- **Composition:** class and name search, progression filter, installed EVO toggle, then the selected sort. Garage rank and existing sort preferences still work. New sorts persist, defaulting to fewest BP short or highest fraction of next-star cost held. Unknown and inapplicable values follow all known values in both directions, including with class grouping.
- **Total-to-max:** disabled. Wallet carry-forward is not validated; no summed cost is presented as supported.

## Verification

- TDD red: absent controls, unsupported sort key, incorrect filter membership and missing locked rows. Chromium also reproduced a lost wallet draft when filtering to zero matches or switching views before save.
- `node --test --test-concurrency=1 --test-reporter=spec 'tests/*.test.js'`: 630 passed, 0 failed, 0 skipped.
- Chromium: all 5 existing inventory editor tests passed. A separate synthetic workspace check exercised all five progression filters, both new sorts, class/search/EVO/rank composition, locked and key-ready labels, draft retention and sort persistence. Its stored workspace was unchanged.
- `npm run build` and `git diff --check` passed. Vite retains the existing large-chunk advisory.

No blocker. No live workspace, database or credentials used; populated-stack acceptance remains Task 8.
