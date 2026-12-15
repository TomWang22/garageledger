import {
  manualPerformanceCompatible,
  referenceSide,
  resolveCollectionStats,
  verifiedObservationSide,
} from './collection-display.js';
import {resolveSavedBuildForWorkspace} from './saved-build-resolution.js';
import {readManualPerformance} from './performance-source.js';
import {EVO_PRODUCT_GATE} from './evo-product-gate.js';

export const GARAGE_RANK_SOURCE_LABELS = Object.freeze({
  verified_current: 'Verified',
  manual_performance: 'Manual',
  saved_build_calculated: 'Calculated',
  saved_build_estimated: 'Calculated',
  saved_build_evo_calculated: 'EVO calculated',
  installed_calculation: 'Installed calc',
  exact_reference_endpoint: 'Exact reference',
  reference_estimate: 'Estimate',
  imported_manual_rank: 'Imported',
  stock_reference: 'Stock reference',
  gold_max_reference: 'Gold-max reference',
  unknown: 'Unknown',
});

function result(rank, source, extras = {}) {
  return {
    rank,
    source,
    label: GARAGE_RANK_SOURCE_LABELS[source] || GARAGE_RANK_SOURCE_LABELS.unknown,
    ...extras,
  };
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function currentVerifiedRank(car) {
  const verified = verifiedObservationSide(car);
  if (!verified.complete || !finite(verified.stats?.rank)) return null;
  return verified.stats.rank;
}

/** Saved-build rank basis → garage-rank source (Standard vs EVO Tuned). */
function savedRankSource(basis) {
  switch (basis) {
    case 'saved_build_evo_calculated':
      return 'saved_build_evo_calculated';
    case 'saved_build_estimated':
      return 'saved_build_estimated';
    case 'saved_build_calculated':
      return 'saved_build_calculated';
    default:
      return 'saved_build_calculated';
  }
}

function sourceFromResolution(resolution) {
  const rankBasis = resolution?.metricBases?.rank;
  if (rankBasis === 'saved_build_evo_calculated') return 'saved_build_evo_calculated';
  switch (resolution?.source) {
    case 'saved_build_estimated':
      return 'saved_build_estimated';
    case 'saved_build_calculated':
      return 'saved_build_calculated';
    case 'saved_build_evo_calculated':
      return 'saved_build_evo_calculated';
    case 'manual':
      return 'manual_performance';
    case 'reference_endpoint':
      return 'exact_reference_endpoint';
    case 'reference_estimate':
      return 'reference_estimate';
    case 'installed_calculation':
      return 'installed_calculation';
    case 'verified':
      return 'verified_current';
    default:
      return 'saved_build_calculated';
  }
}

/**
 * One effective rank under the active display policy.
 * Visible rank, sorting rank, and disclosure must use this same result.
 * Historical manualRank is preserved on the car but demoted when a compatible
 * saved-build / installed-calc rank exists under Auto or Calculated.
 */
export function resolveGarageRank(car, {
  catalog,
  displayMode = 'Auto',
  estimateEnabled = false,
  resolution = null,
  surface = 'collection',
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const mode = displayMode || 'Auto';
  const savedFor = (shown) => shown?.savedBuild || resolveSavedBuildForWorkspace(car, catalog, {
    surface,
    estimateEnabled: estimateEnabled === true,
    gate: evoGate,
    workspaceEndpointPref,
  });

  const verifiedRank = currentVerifiedRank(car);
  if (verifiedRank !== null) return result(verifiedRank, 'verified_current');

  if (mode === 'Tracker') {
    const imported = car?.raw?.manualRank;
    return finite(imported)
      ? result(imported, 'imported_manual_rank')
      : result(null, 'unknown');
  }

  if (mode === 'Verified') {
    return result(null, 'unknown');
  }

  if (mode === 'Stock') {
    const stockRank = referenceSide(car, catalog, 'stock', {workspaceEndpointPref}).stats?.rank;
    return finite(stockRank)
      ? result(stockRank, 'stock_reference')
      : result(null, 'unknown');
  }

  if (mode === 'Gold-max') {
    return resolveGoldMaxReferenceRank(car, {catalog, workspaceEndpointPref});
  }

  const shown = resolution || resolveCollectionStats(car, {
    catalog,
    mode,
    estimateEnabled,
    surface,
    evoGate,
    workspaceEndpointPref,
  });

  if (mode === 'Calculated') {
    if (finite(shown?.stats?.rank)) {
      return result(shown.stats.rank, sourceFromResolution(shown), {fromResolution: true});
    }
    const saved = savedFor(shown);
    if (finite(saved?.rank?.value)) {
      return result(saved.rank.value, savedRankSource(saved.rank.basis));
    }
    return result(null, 'unknown', {importedManualRank: car?.raw?.manualRank ?? null});
  }

  // Auto: prefer shown resolution rank (same result as visible Collection cells).
  if (finite(shown?.stats?.rank)) {
    return result(shown.stats.rank, sourceFromResolution(shown), {fromResolution: true});
  }

  if (manualPerformanceCompatible(car)) {
    const manual = readManualPerformance(car);
    if (finite(manual.rank)) return result(manual.rank, 'manual_performance');
  }

  const saved = savedFor(shown);
  if (finite(saved?.rank?.value)) {
    return result(saved.rank.value, savedRankSource(saved.rank.basis));
  }

  const imported = car?.raw?.manualRank;
  if (finite(imported)) return result(imported, 'imported_manual_rank');

  return result(null, 'unknown');
}

export function resolveGoldMaxReferenceRank(car, {catalog, workspaceEndpointPref = null} = {}) {
  const rank = referenceSide(car, catalog, 'gold_max', {workspaceEndpointPref}).stats?.rank;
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
