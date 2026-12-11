import {inventoryCompatible, isBlueprintCount, ownedStarCount} from './blueprint-inventory.js';

function shortfall(cost, balance) {
  return cost === null || balance === null ? null : Math.max(0, cost - balance);
}

function disputed(schedule, path) {
  return schedule?.conflicts?.some(conflict => conflict.path === path);
}

function unlockRequirement(schedule) {
  const unlock = schedule?.unlock;
  if (!disputed(schedule, 'unlock')) {
    if (unlock?.kind === 'key') return {kind: 'key'};
    if (unlock?.kind === 'bp' && isBlueprintCount(unlock.cost) && unlock.cost > 0) return unlock;
  }
  return {kind: 'unknown'};
}

function starCost(schedule, star) {
  const cost = schedule?.transitions?.[star];
  return isBlueprintCount(cost) && !disputed(schedule, `star${star}`) ? cost : null;
}

function remainingCost(schedule, nextStar, maxStars, locked, unlock, keyUnlockReady) {
  let cost = 0;
  if (locked) {
    if (unlock.kind === 'bp') cost = unlock.cost;
    else if (!keyUnlockReady) return null;
  }
  // The unlock above accounts for slot 1, even if the locked car already has stars.
  for (let star = Math.max(2, nextStar); star <= maxStars; star++) {
    const increment = starCost(schedule, star);
    if (increment === null) return null;
    cost += increment;
  }
  return isBlueprintCount(cost) ? cost : null;
}

/** Project a car with its manual inventory against a policy-selected BlueprintSchedule.
 * The three numeric sort keys (nextShortfall, nextProgress, toMaxShortfall) use null
 * for unknown / not applicable, as expected by Collection's compareNullableNumber.
 */
export function resolveBlueprintProgression(car, schedule, {carryForwardValidated = false} = {}) {
  const ownedStars = ownedStarCount(car);
  const max = car?.maxStars ?? schedule?.maxStars;
  const maxStars = Number.isInteger(max) && max >= 1 && max <= 6 ? max : null;
  const atMax = ownedStars !== null && maxStars !== null && ownedStars >= maxStars;
  const locked = typeof car?.raw?.locked === 'boolean' ? car.raw.locked : null;
  const inventory = car?.blueprintInventory;
  const compatible = inventoryCompatible(car);
  const balance = compatible && isBlueprintCount(inventory.balance) ? inventory.balance : null;
  const inventoryStale = !compatible && isBlueprintCount(inventory?.balance);

  const reference = maxStars !== null && schedule?.maxStars === maxStars ? schedule : null;
  const unlock = unlockRequirement(reference);
  const keyOwned = inventory?.provenance === 'operator_manual' && typeof inventory.keyOwned === 'boolean' ? inventory.keyOwned : null;
  const keyUnlockReady = unlock.kind === 'key' && keyOwned === true;
  const unlockShortfall = locked && unlock.kind === 'bp' ? shortfall(unlock.cost, balance) : null;
  const readyToUnlock = locked === true && (keyUnlockReady || unlockShortfall === 0);

  const nextStar = ownedStars !== null && maxStars !== null && !atMax && (ownedStars > 0 || locked === true)
    ? ownedStars + 1 : null;
  const nextCost = nextStar === 1 ? unlock.cost ?? null : starCost(reference, nextStar);
  const nextShortfall = shortfall(nextCost, balance);
  const bpReady = nextShortfall === 0;
  const nextProgress = nextShortfall === null ? null : bpReady ? 1 : balance / nextCost;
  const toMaxShortfall = carryForwardValidated === true && balance !== null && nextStar !== null && reference
    ? shortfall(remainingCost(reference, nextStar, maxStars, locked, unlock, keyUnlockReady), balance) : null;

  return {
    ownedStars, maxStars, atMax, locked, unlock, keyOwned, balance, inventoryStale,
    nextStar, nextCost, nextShortfall, nextProgress, toMaxShortfall, unlockShortfall,
    bpReady, keyUnlockReady, readyToStarUp: bpReady && locked === false, readyToUnlock,
  };
}
