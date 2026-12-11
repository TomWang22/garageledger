import {
  referenceSide,
  resolveCollectionStats,
  verifiedObservationSide,
} from './collection-display.js';

export const GARAGE_RANK_SOURCE_LABELS = Object.freeze({
  verified_current: 'Verified',
  imported_manual_rank: 'Imported',
  installed_calculation: 'Installed calc',
  exact_reference_endpoint: 'Exact reference',
  reference_estimate: 'Estimate',
  gold_max_reference: 'Gold-max reference',
  unknown: 'Unknown',
});

function result(rank, source) {
  return {rank, source, label: GARAGE_RANK_SOURCE_LABELS[source]};
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function currentVerifiedRank(car) {
  const verified = verifiedObservationSide(car);
  if (!verified.complete || !finite(verified.stats?.rank)) return null;
  return verified.stats.rank;
}

function calculatedRank(car, catalog, displayMode) {
  const resolution = resolveCollectionStats(car, {catalog, mode: 'Calculated'});
  const rank = resolution?.stats?.rank;
  if (!finite(rank)) return null;
  switch (resolution.source) {
    case 'installed_calculation':
      return result(rank, 'installed_calculation');
    case 'reference_endpoint':
      return result(rank, 'exact_reference_endpoint');
    case 'reference_estimate': {
      const estimateVisible = displayMode === 'Calculated'
        || (displayMode === 'Auto'
          && resolveCollectionStats(car, {catalog, mode: 'Auto'}).source === 'reference_estimate');
      return estimateVisible ? result(rank, 'reference_estimate') : null;
    }
    case 'verified':
    case 'tracker':
    case 'reference_stock':
    case 'reference_gold_max':
    case 'unavailable':
      return null;
    default: {
      const unknown = resolution.source;
      throw new Error('Unknown Collection rank source: ' + unknown);
    }
  }
}

export function resolveGarageRank(car, {catalog, displayMode = 'Auto'} = {}) {
  const verifiedRank = currentVerifiedRank(car);
  if (verifiedRank !== null) return result(verifiedRank, 'verified_current');

  const manualRank = car?.raw?.manualRank;
  if (finite(manualRank)) return result(manualRank, 'imported_manual_rank');

  return calculatedRank(car, catalog, displayMode) || result(null, 'unknown');
}

export function resolveGoldMaxReferenceRank(car, {catalog} = {}) {
  const rank = referenceSide(car, catalog, 'gold_max').stats?.rank;
  return finite(rank) ? result(rank, 'gold_max_reference') : result(null, 'unknown');
}

export function compareNullableNumber(a, b, direction) {
  const aKnown = finite(a);
  const bKnown = finite(b);
  if (!aKnown || !bKnown) {
    if (aKnown) return -1;
    if (bKnown) return 1;
    return 0;
  }
  switch (direction) {
    case 'asc':
      return a - b;
    case 'desc':
      return b - a;
    default: {
      const unknown = direction;
      throw new Error('Unknown sort direction: ' + unknown);
    }
  }
}
