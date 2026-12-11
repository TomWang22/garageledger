# Task 3 — Inventory record and progression engine

Status: complete. Commit: `0f758f1` (`feat(blueprints): record manual inventory and resolve progression`).

## Handoff

- `recordBlueprintInventory(car, edits, recordedAt?)` returns a new car. `edits.balance` must be a nonnegative safe integer or `null`; `edits.keyOwned` must be a boolean or `null`. Omit a field to retain it. Supplying a balance explicitly records or reaffirms it. A key-only edit never refreshes a stale wallet. There is no ownership, revision, or performance-evidence mutation.
- `car.blueprintInventory` has exactly the five requested fields. **Task 4 must preserve its companion `car.blueprintInventoryObservedLocked` with it.** Locked cars can already own several stars, so the five fields alone cannot detect an unlock change. `inventoryCompatible(car)` compares observed stars and this snapshot with the current raw ownership. A wallet lacking that context is unusable until explicitly recorded again.
- `resolveBlueprintProgression(car, schedule, {carryForwardValidated = false} = {})` takes the selected normalized schedule (`ref.raw.blueprint_schedule`). It returns owned/max/next stars, lock/key status, the compatible balance or `null`, `inventoryStale`, next BP cost, and four separate flags: `bpReady`, `keyUnlockReady`, `readyToStarUp`, `readyToUnlock`. A locked car can meet a numeric next-star cost without being ready to star up or unlock.
- Nullable sort keys: `nextShortfall` / `toMaxShortfall` ascending, `nextProgress` (0–1) descending; use the existing `compareNullableNumber` for unknown-last in either direction. A maximum-star car has no fake next target or zero shortfall.
- Only literal `carryForwardValidated: true` enables total-to-max math. It applies the wallet once to outstanding increments; a disputed/missing future transition or unresolved required unlock withholds the result. Past unlock disputes do not poison agreed later costs for an already unlocked car. No balance is inferred, consumed, or automatically carried into a different ownership context.

## Verification

TDD: observed failing inventory and progression assertions, then made them pass. An additional red/green test caught JavaScript converting an explicitly null timestamp to 1970. All **20 Task 3 tests** and **593 total unit tests** passed, with no failures or skips. Two existing layout tests initially failed at Chromium launch in the sandbox; the full suite passed with browser-launch access. Production build and staged whitespace check passed (existing Vite chunk-size advisory).

## Concerns

No Task 3 blocker. Carry-forward remains unverified in-game and disabled by default. UI, persistence wiring, database integration, DDL, and password files were untouched.

## Important finding fixed — ownership round trips

The first change to owned stars or lock state now clears `blueprintInventoryObservedLocked` to `null` on the car being written. The recorded balance, observed stars, timestamp and key remain available for review. Changing ownership back, reloading JSON, or editing only the key does not restore BP readiness. Explicitly recording the balance again restores the observation for the current ownership. Profile-only writes leave a current wallet intact.

Task 4: use the exported `replaceOwnershipRaw(carDraft, nextRaw)` from `src/blueprint-inventory.js` when writing ownership. Pass a writable draft with its **previous** raw data intact and a separate replacement raw object. The helper replaces `draft.raw` in place. Persist the companion snapshot as-is, including `null`; do not derive it from `raw.locked` on reload. Manual save, ownership import, catalog selection, acquisition review and acquisition reconciliation use the helper.

TDD: before the fix, all eight applicable star/lock round trips restored readiness incorrectly; a legacy divergence and a key-only edit also revived the old balance. After the fix, all 30 focused tests and all 603 unit tests passed (no skips). Production build passed with the existing chunk-size advisory.
