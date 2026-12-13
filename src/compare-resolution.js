import {metrics} from './model.js';
import {compareValue, modeUsesOppositeBaseline, resolveCompareSide} from './compare-modes.js';
import {confirmationStatus} from './confirmation-provenance.js';
import {deltaPlan, formatDelta, statRows} from './stat-display.js';
import {EVO_PRODUCT_GATE} from './evo-product-gate.js';

const EVO_SOURCE = 'saved_build_evo_calculated';
const KMH_PER_MPH = 1.609344;

/**
 * Coarse provenance for Compare cards/rows: calculated EVO vs Standard calculated
 * vs estimates vs imports vs references. Unknown sources stay unavailable.
 */
export function compareProvenanceKind(resolution) {
  const source = resolution?.source;
  switch (source) {
    case EVO_SOURCE:
      return 'evo_calculated';
    case 'calculated':
    case 'saved_build_calculated':
    case 'installed_calculation':
    case 'reference_endpoint':
      return 'calculated';
    case 'saved_build_estimated':
    case 'reference_estimate':
      return 'estimated';
    case 'tracker':
      return 'imported';
    case 'manual':
      return 'manual';
    case 'verified':
      return 'verified';
    case 'reference_stock':
    case 'reference_gold_max':
    case 'reference':
      return 'reference';
    case 'mixed':
      return 'mixed';
    default:
      return 'unavailable';
  }
}

export const COMPARE_PROVENANCE_LABELS = Object.freeze({
  evo_calculated: 'EVO Tuned calculated (unverified)',
  calculated: 'Standard calculated (unverified)',
  estimated: 'Estimate (unverified)',
  imported: 'Imported tracker display',
  manual: 'Manual entry',
  verified: 'Verified in-game',
  reference: 'Catalog reference',
  mixed: 'Mixed evidence',
  unavailable: 'Unavailable',
});

function kmhToMph(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round((value / KMH_PER_MPH) * 100) / 100
    : null;
}

/**
 * Original gold-max (EVO reference stock) vs saved EVO Tuned, with signed deltas.
 * Null unless the shared resolver produced a calculable EVO result.
 */
export function evoTunedComparison(savedBuild) {
  const evo = savedBuild?.evo;
  if (evo?.available !== true || !evo.baseline || !evo.tuned) return null;
  const pairs = [
    ['rank', evo.baseline.rank, evo.tuned.rank],
    ['top_speed_mph', kmhToMph(evo.baseline.topSpeed), kmhToMph(evo.tuned.topSpeed)],
    ['acceleration', evo.baseline.acceleration, evo.tuned.acceleration],
    ['handling', evo.baseline.handling, evo.tuned.handling],
    ['nitro', evo.baseline.nitro, evo.tuned.nitro],
  ];
  const label = Object.fromEntries(metrics.map(([key, text]) => [key, text]));
  return {
    provider: evo.provenance?.provider ?? null,
    version: evo.provenance?.version ?? null,
    archetype: evo.tuned.archetype?.id ?? null,
    rows: pairs.map(([key, goldMax, tuned]) => {
      const delta = typeof goldMax === 'number' && typeof tuned === 'number'
        ? Math.round((tuned - goldMax) * 100) / 100
        : null;
      return {key, label: label[key] ?? key, goldMax, tuned, delta, formatted: formatDelta(delta, key)};
    }),
  };
}

export const EVO_DELTA_DISCLOSURE =
  'Deltas compare an EVO Tuned calculation with a non-EVO source — not a like-for-like configuration.';

export function evoDeltaDisclosure(subject, baseline) {
  if (!subject?.stats || !baseline?.stats) return null;
  const subjectEvo = subject.source === EVO_SOURCE;
  const baselineEvo = baseline.source === EVO_SOURCE;
  return subjectEvo !== baselineEvo ? EVO_DELTA_DISCLOSURE : null;
}

function subjectMustBeVerified(mode) {
  switch (mode) {
    case 'current_vs_stock':
    case 'current_vs_gold_max':
    case 'current_vs_tracker':
    case 'current_vs_calculated':
      return true;
    case 'auto_vs_auto':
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

function verificationStatus(source) {
  if (source === 'verified') return {status: 'verified', label: 'Verified in-game'};
  if (source === 'unavailable') return {status: 'unavailable', label: 'Verification unavailable'};
  return {status: 'unverified', label: 'Not independently verified in-game'};
}

function configurationStatus(car, side) {
  return side?.confirmation || confirmationStatus(car?.configurationConfirmation?.kind);
}

function unavailable(car, side, manualRank, basis) {
  const source = side?.source || 'unavailable';
  const resolution = {
    source,
    stats: null,
    label: side?.label || 'Unavailable',
    manualRank,
    provenance: basis ?? null,
    basis: basis ?? null,
    note: side?.note ?? null,
    disclosure: side?.disclosure ?? null,
    confirmation: configurationStatus(car, side),
    verification: verificationStatus(source),
    provenanceKind: 'unavailable',
    evoComparison: null,
  };
  resolution.garageRank = compareGarageRank(car, resolution);
  return resolution;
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

function finiteRank(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Align Compare Rank with resolveGarageRank policy: Auto/Tracker imports fill
 * the canonical Rank field (Imported provenance). Explicit calculated withhold
 * stays blank — never a separate Imported rank attribute.
 */
export function compareGarageRank(car, subject) {
  if (finiteRank(subject?.stats?.rank)) {
    return {rank: subject.stats.rank, source: subject.source, label: subject.label};
  }
  const imported = subject?.manualRank ?? car?.raw?.manualRank ?? null;
  const basis = typeof subject?.basis === 'string' ? subject.basis : '';
  // Explicit Calculated channel only — Auto bases like auto_saved_build_calculated
  // must not blank Rank; Collection may still promote a compatible import.
  const calculatedWithhold = !basis.startsWith('auto_')
    && (basis.includes('calculated') || basis.includes('missing_calculated'));
  if (calculatedWithhold) {
    return {
      rank: null,
      source: 'unknown',
      label: 'Unknown',
      importedManualRank: finiteRank(imported) ? imported : null,
    };
  }
  const autoOrTrackerImport = subject?.source === 'tracker'
    || basis.includes('tracker')
    || basis.startsWith('auto_')
    || basis === 'auto_unavailable';
  if (autoOrTrackerImport && finiteRank(imported)) {
    return {rank: imported, source: 'imported_manual_rank', label: 'Imported'};
  }
  return {
    rank: null,
    source: 'unknown',
    label: 'Unknown',
    importedManualRank: finiteRank(imported) ? imported : null,
  };
}

/**
 * StatDisplay resolution for one compare card.
 * Values come from compareValue so calculated and tracker evidence stay on
 * collection-display's revision and reference checks.
 */
export function compareCardResolution(car, catalog, mode, {
  asBaseline = false,
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
} = {}) {
  const side = resolveCompareSide(
    car,
    catalog,
    asBaseline ? 'baseline' : 'subject',
    mode,
    {estimateEnabled, evoGate},
  );
  const manualRank = side.manualRank ?? car?.raw?.manualRank ?? null;
  const withheld = !asBaseline && subjectMustBeVerified(mode) && side.basis !== 'verified_current';
  if (withheld || !side.stats) {
    return unavailable(car, side, manualRank, withheld ? 'missing_verified_current' : side.basis);
  }

  const stats = Object.fromEntries(metrics.map(([key]) => {
    const cell = compareValue(car, catalog, mode, key, {asBaseline, estimateEnabled, evoGate});
    return [key, cell.value ?? null];
  }));
  if (typeof side.basis === 'string' && side.basis.startsWith('tracker_')) stats.rank = null;

  const source = side.source || sourceForBasis(side.basis);
  const resolution = {
    source,
    stats,
    label: side.label || labelFor(source),
    manualRank,
    provenance: side.provenance || side.basis || null,
    basis: side.basis ?? null,
    note: side.note ?? null,
    disclosure: side.disclosure ?? null,
    estimatedMetrics: side.estimatedMetrics ?? null,
    confirmation: configurationStatus(car, side),
    verification: verificationStatus(source),
    provenanceKind: compareProvenanceKind({source}),
    evoComparison: source === EVO_SOURCE ? evoTunedComparison(side.savedBuild) : null,
    savedBuild: side.savedBuild ?? null,
  };
  resolution.garageRank = compareGarageRank(car, resolution);
  return resolution;
}

export const MIXED_SOURCE_DELTA_DISCLOSURE =
  'Mixed-source deltas are numeric comparisons only — not independently verified in-game differences.';

export function mixedSourceDeltaDisclosure(subject, baseline) {
  if (!subject || !baseline || subject.source === baseline.source) return null;
  const hasComparableMetric = metrics.some(([key]) => (
    Number.isFinite(subject.stats?.[key]) && Number.isFinite(baseline.stats?.[key])
  ));
  return hasComparableMetric ? MIXED_SOURCE_DELTA_DISCLOSURE : null;
}

/**
 * One table or heatmap row. Cells use compareCardResolution and deltaPlan,
 * the same evidence the cards render, so imported tracker rank is not a signed delta.
 */
export function compareLayoutRow(car, baseline, catalog, mode, {
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
} = {}) {
  const opposite = modeUsesOppositeBaseline(mode);
  const isBaseline = !!(baseline && car?.raw?.carId && car.raw.carId === baseline.raw?.carId);
  const subject = compareCardResolution(car, catalog, mode, {
    asBaseline: isBaseline && opposite,
    estimateEnabled,
    evoGate,
  });
  const baseResolution = !baseline || isBaseline
    ? null
    : compareCardResolution(baseline, catalog, mode, {
      asBaseline: opposite,
      estimateEnabled,
      evoGate,
    });
  const garageRank = compareGarageRank(car, subject);
  const baseGarageRank = baseResolution ? compareGarageRank(baseline, baseResolution) : null;
  const plan = deltaPlan(subject, baseResolution, {
    garageRank,
    baselineGarageRank: baseGarageRank,
  });
  const estimatedInputs = Boolean(
    subject?.source === 'saved_build_estimated'
    || subject?.source === 'reference_estimate'
    || Object.values(subject?.estimatedMetrics || {}).some(Boolean)
    || baseResolution?.source === 'saved_build_estimated'
    || baseResolution?.source === 'reference_estimate'
    || Object.values(baseResolution?.estimatedMetrics || {}).some(Boolean),
  );
  const mixedDisclosure = mode === 'auto_vs_auto'
    ? mixedSourceDeltaDisclosure(subject, baseResolution)
    : null;
  const estimateDisclosure = estimatedInputs
    ? 'Deltas include estimated inputs — not independently exact.'
    : null;
  const deltaDisclosure = [
    mixedDisclosure,
    evoDeltaDisclosure(subject, baseResolution),
    estimateDisclosure,
  ].filter(Boolean).join(' ') || null;
  const rows = statRows(subject, {garageRank});
  const cells = {};
  for (const [key] of metrics) {
    const row = rows.find((item) => item.key === key);
    // Rank deltas use garage-aligned values only when both sides share import-or-not provenance.
    let delta = Object.hasOwn(plan.deltas, key) ? plan.deltas[key] : null;
    if (key === 'rank') {
      if (baseGarageRank && finiteRank(garageRank.rank) && finiteRank(baseGarageRank.rank)) {
        const subjectImported = garageRank.source === 'imported_manual_rank';
        const baselineImported = baseGarageRank.source === 'imported_manual_rank';
        delta = subjectImported === baselineImported
          ? garageRank.rank - baseGarageRank.rank
          : null;
      } else if (garageRank.source === 'imported_manual_rank' || baseGarageRank?.source === 'imported_manual_rank') {
        delta = null;
      }
    }
    const formatted = formatDelta(delta, key);
    const estimated = subject?.estimatedMetrics?.[key] === true
      || (subject?.source === 'saved_build_estimated' && key !== 'rank')
      || (subject?.source === 'reference_estimate' && key !== 'rank');
    cells[key] = {
      value: row?.value ?? null,
      display: row?.display ?? '—',
      delta,
      formatted,
      estimated,
      heat: formatted ? heatClass(formatted.tone) : '',
      provenance: key === 'rank' ? (row?.provenance || garageRank.label) : null,
    };
  }
  return {
    isBaseline,
    garageRank,
    importedRank: null,
    warning: plan.warning,
    deltaDisclosure,
    estimatedInputs,
    estimatedMetrics: subject.estimatedMetrics ?? null,
    source: subject.source,
    label: subject.label,
    provenanceKind: subject.provenanceKind,
    evoComparison: subject.evoComparison,
    confirmation: subject.confirmation,
    verification: subject.verification,
    basis: subject.basis ?? null,
    note: subject.note ?? null,
    disclosure: subject.disclosure ?? null,
    cells,
  };
}
