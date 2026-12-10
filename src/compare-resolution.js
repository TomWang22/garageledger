import {metrics} from './model.js';
import {compareValue, resolveCompareSide} from './compare-modes.js';

function subjectMustBeVerified(mode) {
  switch (mode) {
    case 'current_vs_stock':
    case 'current_vs_gold_max':
    case 'current_vs_tracker':
    case 'current_vs_calculated':
      return true;
    case 'current_vs_current':
    case 'reference_vs_reference':
    case 'tracker_vs_tracker':
    case 'calculated_vs_calculated':
    case 'tracker_vs_calculated':
      return false;
    default: {
      const unexpected = mode;
      throw new Error('Unknown compare mode: ' + unexpected);
    }
  }
}

function sourceForBasis(basis) {
  switch (basis) {
    case 'verified_current':
      return 'verified';
    case 'stock_reference':
      return 'reference_stock';
    case 'gold_max_reference':
      return 'reference_gold_max';
    default:
      if (typeof basis === 'string' && basis.startsWith('tracker_')) return 'tracker';
      if (typeof basis === 'string' && basis.startsWith('calculated_')) return 'calculated';
      if (typeof basis === 'string' && basis.startsWith('reference_profile_')) return 'reference';
      return 'unavailable';
  }
}

function labelFor(source) {
  switch (source) {
    case 'verified':
      return 'Verified';
    case 'tracker':
      return 'Tracker';
    case 'calculated':
      return 'Calculated';
    case 'reference_stock':
    case 'reference_gold_max':
    case 'reference':
      return 'Reference';
    case 'unavailable':
      return 'Unavailable';
    default: {
      const unexpected = source;
      throw new Error(`Unexpected evidence source: ${String(unexpected)}`);
    }
  }
}

function unavailable(manualRank, provenance) {
  return {
    source: 'unavailable',
    stats: null,
    label: 'Unavailable',
    manualRank,
    provenance: provenance ?? null,
    note: null,
  };
}

/**
 * StatDisplay resolution for one compare card.
 * Values come from compareValue so calculated and tracker evidence stay on
 * collection-display's revision and reference checks.
 * Tracker rank is the preserved manual rank, so the rank stat stays empty
 * and StatDisplay can label it as imported.
 */
export function compareCardResolution(car, catalog, mode, {asBaseline = false} = {}) {
  const side = resolveCompareSide(car, catalog, asBaseline ? 'baseline' : 'subject', mode);
  const manualRank = side.manualRank ?? car?.raw?.manualRank ?? null;
  const withheld = !asBaseline && subjectMustBeVerified(mode) && side.basis !== 'verified_current';
  if (withheld || !side.stats) return unavailable(manualRank, withheld ? 'missing_verified_current' : side.basis);

  const stats = Object.fromEntries(metrics.map(([key]) => {
    const cell = compareValue(car, catalog, mode, key, {asBaseline});
    return [key, cell.value ?? null];
  }));
  if (typeof side.basis === 'string' && side.basis.startsWith('tracker_')) stats.rank = null;

  const source = sourceForBasis(side.basis);
  return {
    source,
    stats,
    label: labelFor(source),
    manualRank,
    provenance: side.provenance || side.basis || null,
    note: side.note ?? null,
  };
}
