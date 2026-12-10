import {metrics} from './model.js';
import {compareValue, modeUsesOppositeBaseline, resolveCompareSide} from './compare-modes.js';
import {deltaPlan, formatDelta, statRows} from './stat-display.js';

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

function unavailable(manualRank, basis) {
  return {
    source: 'unavailable',
    stats: null,
    label: 'Unavailable',
    manualRank,
    provenance: basis ?? null,
    basis: basis ?? null,
    note: null,
  };
}

function heatClass(tone) {
  switch (tone) {
    case 'positive':
      return 'heatplus';
    case 'negative':
      return 'heatminus';
    case 'neutral':
      return '';
    default: {
      const unexpected = tone;
      throw new Error(`Unexpected delta tone: ${String(unexpected)}`);
    }
  }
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
    basis: side.basis ?? null,
    note: side.note ?? null,
  };
}

/**
 * One table or heatmap row. Cells use compareCardResolution and deltaPlan,
 * the same evidence the cards render, so imported tracker rank is not a signed delta.
 */
export function compareLayoutRow(car, baseline, catalog, mode) {
  const opposite = modeUsesOppositeBaseline(mode);
  const isBaseline = !!(baseline && car?.raw?.carId && car.raw.carId === baseline.raw?.carId);
  const subject = compareCardResolution(car, catalog, mode, {asBaseline: isBaseline && opposite});
  const baseResolution = !baseline || isBaseline
    ? null
    : compareCardResolution(baseline, catalog, mode, {asBaseline: opposite});
  const plan = deltaPlan(subject, baseResolution);
  const rows = statRows(subject);
  const cells = {};
  for (const [key] of metrics) {
    const row = rows.find((item) => item.key === key);
    const delta = Object.hasOwn(plan.deltas, key) ? plan.deltas[key] : null;
    const formatted = formatDelta(delta);
    cells[key] = {
      value: row?.value ?? null,
      display: row?.display ?? '—',
      delta,
      formatted,
      heat: formatted ? heatClass(formatted.tone) : '',
    };
  }
  return {
    warning: plan.warning,
    basis: subject.basis ?? null,
    note: subject.note ?? null,
    cells,
  };
}
