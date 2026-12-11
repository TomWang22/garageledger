export function isBlueprintCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function ownedStarCount(car) {
  const stars = car?.raw?.star;
  return Number.isInteger(stars) && stars >= 0 && stars <= 6 ? stars : null;
}

function isoTimestamp(value) {
  return value === null ? null : new Date(value).toISOString();
}

/** Whether the wallet's observation context is current, independent of its balance. */
export function inventoryCompatible(car) {
  const inventory = car?.blueprintInventory;
  const stars = ownedStarCount(car);
  return inventory?.provenance === 'operator_manual'
    && stars !== null && stars === inventory.observedStars
    && typeof car.raw.locked === 'boolean' && car.raw.locked === car.blueprintInventoryObservedLocked;
}

/** Replace raw on a writable car draft. A null lock snapshot keeps the wallet
 * stale across later ownership changes without discarding the operator's entry.
 */
export function replaceOwnershipRaw(car, nextRaw) {
  if (car.blueprintInventory && (car.raw.star !== nextRaw.star || car.raw.locked !== nextRaw.locked)) {
    car.blueprintInventoryObservedLocked = null;
  }
  car.raw = nextRaw;
}

/** Return a new car. Supplying balance explicitly records/reaffirms it; editing only
 * the key never refreshes the wallet. Keep the lock snapshot beside the five-field
 * record: a locked car can already own several stars, so stars alone cannot encode it.
 */
export function recordBlueprintInventory(car, edits, recordedAt = new Date().toISOString()) {
  const previous = car.blueprintInventory?.provenance === 'operator_manual' ? car.blueprintInventory : null;
  const recordBalance = Object.hasOwn(edits, 'balance');
  const balance = recordBalance ? edits.balance : previous?.balance ?? null;
  const keyOwned = Object.hasOwn(edits, 'keyOwned') ? edits.keyOwned : previous?.keyOwned ?? null;
  const observedLocked = recordBalance || inventoryCompatible(car) ? car.raw?.locked : null;
  if (balance !== null && !isBlueprintCount(balance)) throw new TypeError('Expected a non-negative integer balance or null');
  if (keyOwned !== null && typeof keyOwned !== 'boolean') throw new TypeError('Expected boolean key ownership or null');
  return {
    ...car,
    blueprintInventory: {
      balance,
      observedStars: recordBalance ? ownedStarCount(car) : previous?.observedStars ?? null,
      recordedAt: recordBalance ? isoTimestamp(recordedAt) : previous?.recordedAt ?? null,
      provenance: 'operator_manual',
      keyOwned,
    },
    blueprintInventoryObservedLocked: typeof observedLocked === 'boolean' ? observedLocked : null,
  };
}
