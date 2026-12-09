/**
 * Comparison value resolution. Never substitutes gold-max for missing current observations.
 */
import {actual, metrics} from './model.js';
import {preview} from './quick-config.js';

export const COMPARE_MODES = [
  'current_vs_current',
  'current_vs_stock',
  'current_vs_gold_max',
  'reference_vs_reference',
];

export const COMPARE_MODE_LABELS = {
  current_vs_current: 'Current vs current',
  current_vs_stock: 'Current vs stock',
  current_vs_gold_max: 'Current vs gold-max reference',
  reference_vs_reference: 'Reference vs reference',
};

function stockStats(car, catalog) {
  const ref = catalog?.[car.raw.carId];
  if (!ref) return {stats: null, basis: 'missing_reference', complete: false};
  const p = preview(car, ref, 0, {});
  const complete = metrics.every(([k]) => typeof p.stats?.[k] === 'number');
  return {stats: p.stats, basis: 'stock_reference', complete, fieldStatus: p.fieldStatus};
}

function goldMaxStats(car, catalog) {
  const ref = catalog?.[car.raw.carId];
  const max = ref?.max_stars ?? car.maxStars;
  if (!ref || !Number.isInteger(max)) {
    return {stats: null, basis: 'missing_gold_max_reference', complete: false};
  }
  const p = preview(car, ref, max, {});
  const complete = metrics.every(([k]) => typeof p.stats?.[k] === 'number');
  return {stats: p.stats, basis: 'gold_max_reference', complete, fieldStatus: p.fieldStatus};
}

function currentStats(car) {
  const cur = actual(car);
  if (!cur) return {stats: null, basis: 'missing_verified_current', complete: false};
  const complete = metrics.every(([k]) => typeof cur[k] === 'number');
  return {
    stats: Object.fromEntries(metrics.map(([k]) => [k, cur[k] ?? null])),
    basis: 'verified_current',
    complete,
    provenance: cur.metricSources || cur.source || 'manual_observation',
  };
}

function profileStats(car, catalog) {
  const ref = catalog?.[car.raw.carId];
  const profile = Number.isInteger(car.raw.upgStar) ? car.raw.upgStar : 0;
  if (!ref) return {stats: null, basis: 'missing_reference', complete: false};
  const missing = car.raw.noEip ? {...(ref.raw?.star_profiles?.[profile]?.epic || {})} : {};
  const p = preview(car, ref, profile, missing);
  const complete = metrics.every(([k]) => typeof p.stats?.[k] === 'number');
  return {stats: p.stats, basis: `reference_profile_${profile}`, complete, fieldStatus: p.fieldStatus};
}

/** Resolve left/right (or row) values for a compare mode. */
export function resolveCompareSide(car, catalog, role, mode) {
  switch (mode) {
    case 'current_vs_current':
      return currentStats(car);
    case 'current_vs_stock':
      return role === 'baseline' ? stockStats(car, catalog) : currentStats(car);
    case 'current_vs_gold_max':
      return role === 'baseline' ? goldMaxStats(car, catalog) : currentStats(car);
    case 'reference_vs_reference':
      return profileStats(car, catalog);
    default: {
      const _exhaustive = mode;
      throw new Error('Unknown compare mode: ' + _exhaustive);
    }
  }
}

export function compareValue(car, catalog, mode, metric, {asBaseline = false} = {}) {
  const side = resolveCompareSide(car, catalog, asBaseline ? 'baseline' : 'subject', mode);
  if (!side.stats) {
    return {value: null, basis: side.basis, substituted: false};
  }
  // Explicit guard: never treat gold-max as current.
  if (mode !== 'reference_vs_reference' && !asBaseline && side.basis !== 'verified_current' && mode.startsWith('current_')) {
    return {value: null, basis: 'missing_verified_current', substituted: false};
  }
  return {
    value: side.stats[metric] ?? null,
    basis: side.basis,
    complete: side.complete,
    fieldStatus: side.fieldStatus?.[metric],
    provenance: side.provenance,
    substituted: false,
  };
}

export function compareDelta(subjectValue, baselineValue) {
  if (subjectValue == null || baselineValue == null) return null;
  return subjectValue - baselineValue;
}
