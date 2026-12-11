# Task 6 — Manual blueprint entry and locked progression

Status: complete. Commit subject: `feat(blueprints): edit manual inventory for owned and locked cars`.

- **One vehicle:** My Garage → Collection → Edit → Blueprint progression. Record a wallet balance, clear it to unknown, or explicitly reaffirm a stale balance. For key or unknown unlock requirements, key ownership is independently Yes / No / Unknown.
- **Bulk entry:** My Garage → Collection → Blueprint inventory → Below maximum stars or Locked cars. Class and search filters apply to both groups. Save processes only changed, visible entries; hidden drafts survive changes of filter, and a bad row prevents the entire save. Locked vehicles are read from the full workspace, not added to the active garage.
- Both paths use `updateBlueprintInventory` → `recordBlueprintInventory`. Recording the balance captures current owned stars, lock status, timestamp and `operator_manual` provenance. A key-only edit never reaffirms the wallet. Neither path writes performance evidence, configuration or ownership.
- Read-only progression uses the selected catalog and saved wallet; the expandable reference schedule distinguishes unlock, incremental costs, missing entries, sources and conflicts. To-max BP projections are withheld. Owned stars above maximum now show “Check maximum stars.”

## Verification

- **Red:** the rendered 5/4-star card incorrectly said “Maximum stars reached”; three browser tests failed on the missing vehicle-editor and bulk inventory controls.
- **Green:** `node --test --test-concurrency=1 --test-reporter=spec 'tests/*.test.js'` — 625 passed, none skipped.
- Chromium on an isolated Vite server: 4 inventory workflows and 16 primary-workspace regressions passed. The full-sized synthetic fixture exposed exactly 50 below-max and 24 locked entries even without blueprint schedules. Saving its last locked entry preserved the other 299 records and the car's locked/inactive state.
- `npm run build` and `git diff --check` passed. Vite reported the existing bundle-size advisory.

No blocker. No live account or database was changed or tested. No password Show/Hide changes; no PR.
