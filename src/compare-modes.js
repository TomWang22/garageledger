/**
 * Comparison value resolution. Never substitutes gold-max for missing current observations.
 * Tracker / calculated sides are labeled unverified configuration evidence — not in-game current.
 */
import {actual, metrics} from './model.js';
import {preview} from './quick-config.js';
import {candidateFields} from './display-capture.js';

export const COMPARE_MODES = [
  'current_vs_current',
  'current_vs_stock',
  'current_vs_gold_max',
  'reference_vs_reference',
  'tracker_vs_tracker',
  'calculated_vs_calculated',
  'tracker_vs_calculated',
  'current_vs_tracker',
  'current_vs_calculated',
];

export const COMPARE_MODE_LABELS = {
  current_vs_current: 'Current vs current (verified only)',
  current_vs_stock: 'Current vs stock reference',
  current_vs_gold_max: 'Current vs gold-max reference',
  reference_vs_reference: 'Reference profile vs reference profile',
  tracker_vs_tracker: 'Tracker-displayed vs tracker-displayed',
  calculated_vs_calculated: 'Calculated candidate vs calculated candidate',
  tracker_vs_calculated: 'Tracker-displayed vs calculated candidate',
  current_vs_tracker: 'Current vs tracker-displayed',
  current_vs_calculated: 'Current vs calculated candidate',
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

function trackerStats(car) {
  const fields = candidateFields(car);
  if (!fields) {
    return {
      stats: null,
      basis: car.displayCapture?.error
        ? 'tracker_parse_failed'
        : 'missing_tracker_display',
      complete: false,
    };
  }
  const stats = {
    rank: car.raw.manualRank ?? null, // rank from import/manual only — never invent from card position
    top_speed_mph: fields.top_speed_mph,
    acceleration: fields.acceleration,
    handling: fields.handling,
    nitro: fields.nitro,
  };
  // Manual rank preserved on car; tracker cards do not promote positional rank to current.
  const complete = ['top_speed_mph', 'acceleration', 'handling', 'nitro']
    .every((k) => typeof stats[k] === 'number');
  return {
    stats,
    basis: fields.field_ambiguity ? 'tracker_displayed_field_ambiguous' : 'tracker_displayed_unverified',
    complete,
    provenance: 'website_display_unverified',
    field_ambiguity: fields.field_ambiguity,
    note: 'Not independently verified in-game performance',
  };
}

function calculatedStats(car) {
  const qc = car.quickCandidate;
  if (!qc || qc.revision !== car.revision) {
    return {stats: null, basis: 'missing_calculated_candidate', complete: false};
  }
  const stats = {
    rank: qc.performanceOnly ? null : (qc.stats?.rank ?? null),
    top_speed_mph: qc.stats?.top_speed_mph ?? null,
    acceleration: qc.stats?.acceleration ?? null,
    handling: qc.stats?.handling ?? null,
    nitro: qc.stats?.nitro ?? null,
  };
  const complete = ['top_speed_mph', 'acceleration', 'handling', 'nitro']
    .every((k) => typeof stats[k] === 'number');
  return {
    stats,
    basis: qc.performanceOnly
      ? 'calculated_candidate_performance_only_manual_rank_preserved'
      : 'calculated_candidate_unverified',
    complete,
    provenance: 'GarageLedger_planBatch_preview',
    performanceOnly: !!qc.performanceOnly,
    manualRank: car.raw.manualRank ?? null,
    note: 'Reference-backed candidate — not independently verified in-game',
  };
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
    case 'tracker_vs_tracker':
      return trackerStats(car);
    case 'calculated_vs_calculated':
      return calculatedStats(car);
    case 'tracker_vs_calculated':
      return role === 'baseline' ? calculatedStats(car) : trackerStats(car);
    case 'current_vs_tracker':
      return role === 'baseline' ? trackerStats(car) : currentStats(car);
    case 'current_vs_calculated':
      return role === 'baseline' ? calculatedStats(car) : currentStats(car);
    default: {
      const _exhaustive = mode;
      throw new Error('Unknown compare mode: ' + _exhaustive);
    }
  }
}

export function compareValue(car, catalog, mode, metric, {asBaseline = false} = {}) {
  const side = resolveCompareSide(car, catalog, asBaseline ? 'baseline' : 'subject', mode);
  if (!side.stats) {
    return {value: null, basis: side.basis, substituted: false, note: side.note};
  }
  // Never present non-verified values as the "current" subject in current_vs_* modes.
  if (
    !asBaseline
    && (mode === 'current_vs_stock'
      || mode === 'current_vs_gold_max'
      || mode === 'current_vs_tracker'
      || mode === 'current_vs_calculated')
    && side.basis !== 'verified_current'
  ) {
    return {value: null, basis: 'missing_verified_current', substituted: false};
  }
  return {
    value: side.stats[metric] ?? null,
    basis: side.basis,
    complete: side.complete,
    fieldStatus: side.fieldStatus?.[metric],
    provenance: side.provenance,
    substituted: false,
    note: side.note,
    field_ambiguity: side.field_ambiguity,
    performanceOnly: side.performanceOnly,
    manualRank: side.manualRank,
  };
}

export function compareDelta(subjectValue, baselineValue) {
  if (subjectValue == null || baselineValue == null) return null;
  return subjectValue - baselineValue;
}

/** Modes where baseline uses the opposite evidence side (asBaseline=true). */
export function modeUsesOppositeBaseline(mode) {
  return mode === 'current_vs_stock'
    || mode === 'current_vs_gold_max'
    || mode === 'tracker_vs_calculated'
    || mode === 'current_vs_tracker'
    || mode === 'current_vs_calculated';
}
