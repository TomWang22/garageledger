/**
 * Comparison value resolution. Never substitutes gold-max for missing current observations.
 * Tracker / calculated sides are labeled unverified configuration evidence — not in-game current.
 */
import {metrics} from './model.js';
import {epicCapBlockReason, knownEpicCapsAt} from './owned-star-slot-limits.js';
import {preview} from './quick-config.js';
import {candidateFields} from './display-capture.js';
import {
  calculatedStatFields,
  referenceSide,
  resolveCollectionStats,
  revisionAlignedQuickCandidate,
  verifiedObservationSide,
} from './collection-display.js';
import {EVO_PRODUCT_GATE} from './evo-product-gate.js';
import {evoActiveOnCar} from './saved-build-resolution.js';

export const COMPARE_MODES = [
  'auto_vs_auto',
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
  auto_vs_auto: 'Auto best-available evidence',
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

export const COMPARE_MODE_PREF_KEY = 'garageledger.ui.compareMode.v1';

/** UI preference only. Never written into a workspace snapshot. */
export function readCompareMode(storage) {
  try {
    const value = storage?.getItem?.(COMPARE_MODE_PREF_KEY);
    if (COMPARE_MODES.includes(value)) return value;
  } catch {
    /* preference is optional */
  }
  return 'auto_vs_auto';
}

export function writeCompareMode(mode, storage) {
  const next = COMPARE_MODES.includes(mode) ? mode : 'auto_vs_auto';
  try {
    storage?.setItem?.(COMPARE_MODE_PREF_KEY, next);
  } catch {
    /* preference is optional */
  }
  return next;
}

function autoStats(car, catalog, {
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const resolution = resolveCollectionStats(car, {
    mode: 'Auto',
    catalog,
    estimateEnabled,
    surface: 'compare',
    evoGate,
    workspaceEndpointPref,
  });
  return {
    ...resolution,
    basis: `auto_${resolution.source}`,
    complete: !resolution.incomplete,
  };
}

function stockStats(car, catalog, {workspaceEndpointPref = null} = {}) {
  return referenceSide(car, catalog, 'stock', {workspaceEndpointPref});
}

function goldMaxStats(car, catalog, {workspaceEndpointPref = null} = {}) {
  return referenceSide(car, catalog, 'gold_max', {workspaceEndpointPref});
}

function currentStats(car) {
  return verifiedObservationSide(car);
}

function profileStats(car, catalog) {
  const ref = catalog?.[car.raw.carId];
  const profile = Number.isInteger(car.raw.upgStar) ? car.raw.upgStar : 0;
  if (!ref) return {stats: null, basis: 'missing_reference', complete: false};
  let missing = {};
  if (car.raw.noEip && profile > 0) {
    const caps = knownEpicCapsAt(ref, profile);
    if (!caps) return {stats: null, basis: 'unknown_eip_limits', complete: false, note: epicCapBlockReason(ref, profile)};
    missing = {...caps};
  }
  const p = preview(car, ref, profile, missing);
  const complete = metrics.every(([k]) => typeof p.stats?.[k] === 'number');
  return {stats: p.stats, basis: `reference_profile_${profile}`, complete, fieldStatus: p.fieldStatus};
}

function trackerStats(car, catalog) {
  const fields = candidateFields(car, {catalog});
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
    speed_resolution: fields.speed_resolution ?? null,
    note: 'Not independently verified in-game performance',
  };
}

function calculatedStats(car, catalog, {
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const resolution = resolveCollectionStats(car, {
    mode: 'Calculated',
    catalog,
    estimateEnabled,
    surface: 'compare',
    evoGate,
    workspaceEndpointPref,
  });
  if (resolution?.stats && resolution.source !== 'unavailable') {
    const evo = resolution.source === 'saved_build_evo_calculated';
    return {
      ...resolution,
      basis: evo
        ? 'calculated_saved_build_evo_unverified'
        : resolution.source?.startsWith('saved_build')
          ? 'calculated_saved_build_unverified'
          : (resolution.provenance || 'calculated_candidate_unverified'),
      complete: !resolution.incomplete,
      source: evo ? resolution.source : 'calculated',
      label: resolution.label || 'Calculated',
      note: evo
        ? 'EVO Tuned saved configuration — not independently verified in-game'
        : 'Saved-build / reference candidate — not independently verified in-game',
      manualRank: car.raw?.manualRank ?? null,
    };
  }
  // Active EVO withheld: the Standard quickCandidate describes gold-max, not the tuned car.
  if (evoActiveOnCar(car)) {
    return {
      stats: null,
      basis: 'evo_tuned_withheld',
      complete: false,
      label: resolution?.label || 'EVO Tuned withheld',
      disclosure: resolution?.disclosure ?? null,
      savedBuild: resolution?.savedBuild ?? null,
      manualRank: car.raw?.manualRank ?? null,
    };
  }
  const qc = revisionAlignedQuickCandidate(car);
  if (!qc) {
    return {stats: null, basis: 'missing_calculated_candidate', complete: false};
  }
  const stats = calculatedStatFields(qc);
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
export function resolveCompareSide(car, catalog, role, mode, {
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const options = {estimateEnabled, evoGate, workspaceEndpointPref};
  switch (mode) {
    case 'auto_vs_auto':
      return autoStats(car, catalog, options);
    case 'current_vs_current':
      return currentStats(car);
    case 'current_vs_stock':
      return role === 'baseline' ? stockStats(car, catalog, options) : currentStats(car);
    case 'current_vs_gold_max':
      return role === 'baseline' ? goldMaxStats(car, catalog, options) : currentStats(car);
    case 'reference_vs_reference':
      return profileStats(car, catalog);
    case 'tracker_vs_tracker':
      return trackerStats(car, catalog);
    case 'calculated_vs_calculated':
      return calculatedStats(car, catalog, options);
    case 'tracker_vs_calculated':
      return role === 'baseline'
        ? calculatedStats(car, catalog, options)
        : trackerStats(car, catalog);
    case 'current_vs_tracker':
      return role === 'baseline' ? trackerStats(car, catalog) : currentStats(car);
    case 'current_vs_calculated':
      return role === 'baseline'
        ? calculatedStats(car, catalog, options)
        : currentStats(car);
    default: {
      const _exhaustive = mode;
      throw new Error('Unknown compare mode: ' + _exhaustive);
    }
  }
}

export function compareValue(car, catalog, mode, metric, {
  asBaseline = false,
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const side = resolveCompareSide(
    car,
    catalog,
    asBaseline ? 'baseline' : 'subject',
    mode,
    {estimateEnabled, evoGate, workspaceEndpointPref},
  );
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
    source: side.source,
    label: side.label,
    confirmation: side.confirmation,
    disclosure: side.disclosure,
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
