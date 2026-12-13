/**
 * Gold-max → displayed performance deltas, decoupled from component calculation.
 *
 * Concerns kept separate:
 * - Effective displayed performance (Manual / Imported / Calculated)
 * - Compatible original gold-max reference (EVO stock)
 * - Signed performance deltas (presentation)
 * - Component-based tuned calculation (saved.evo.available — not required here)
 * - Equipped component completeness (disclosure only)
 *
 * Never labels Manual / Imported as EVO calculated. Never invents a baseline
 * from incompatible historical snapshots. Conflicting provider stocks require
 * explicit selection.
 */

import {metrics} from './model.js';
import {formatDelta} from './stat-display.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {evoReferenceForCar} from './saved-build-resolution.js';
import {isEvoConfigurationIncomplete} from './evo-configuration.js';

const KMH_TO_MPH = 0.621371;
const DISPLAY_SOURCES = new Set([
  'manual',
  'tracker',
  'saved_build_evo_calculated',
  'mixed',
  'verified',
]);

const SOURCE_KIND = Object.freeze({
  evo_calculated: 'evo_calculated',
  manual: 'manual',
  imported: 'imported',
  mixed: 'mixed',
  verified: 'verified',
});

/** Display-round km/h ground speed to MPH tenths (matches Collection EVO change path). */
export function kmhGroundToDisplayMph(kmh) {
  if (typeof kmh !== 'number' || !Number.isFinite(kmh)) return null;
  return Math.round(kmh * KMH_TO_MPH * 10) / 10;
}

function groundTopSpeedKmh(stock) {
  const ts = stock?.topSpeed;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts && typeof ts.ground === 'number' && Number.isFinite(ts.ground)) return ts.ground;
  return null;
}

/**
 * Flatten EVO reference stock into Collection metric keys (mph / display stats).
 * Uses full-precision source fields; MPH is presentation-rounded to tenths.
 */
export function flattenEvoStockPerformance(stock) {
  if (!stock || typeof stock !== 'object') return null;
  const rank = stock.rank;
  const acceleration = typeof stock.accel?.ground === 'number'
    ? stock.accel.ground
    : (typeof stock.acceleration === 'number' ? stock.acceleration : null);
  const handling = typeof stock.handling?.main === 'number'
    ? stock.handling.main
    : (typeof stock.handling === 'number' ? stock.handling : null);
  const nitro = typeof stock.nitro?.basic === 'number'
    ? stock.nitro.basic
    : (typeof stock.nitro === 'number' ? stock.nitro : null);
  const top_speed_mph = kmhGroundToDisplayMph(groundTopSpeedKmh(stock));
  const stats = {
    rank: Number.isInteger(rank) || typeof rank === 'number' ? rank : null,
    top_speed_mph,
    acceleration,
    handling,
    nitro,
  };
  if (Object.values(stats).every((v) => v == null)) return null;
  return stats;
}

function stockFingerprint(stats) {
  if (!stats) return null;
  return JSON.stringify([
    stats.rank ?? null,
    stats.top_speed_mph ?? null,
    stats.acceleration ?? null,
    stats.handling ?? null,
    stats.nitro ?? null,
  ]);
}

export function evoStocksAgree(a, b) {
  const fa = stockFingerprint(flattenEvoStockPerformance(a));
  const fb = stockFingerprint(flattenEvoStockPerformance(b));
  return fa != null && fa === fb;
}

/**
 * Resolve a compatible original gold-max baseline from EVO reference stock.
 * @returns {{ok:true, stats, provider, version, releaseId, bundle}|{ok:false, reason:string, providers?:string[]}}
 */
export function resolveCompatibleGoldMaxBaseline(car, lookup = getEvoVehicleRow) {
  const selection = car?.evo_configuration?.reference_selection;
  const selectedProvider = selection?.provider;
  const hasExplicitProvider = selectedProvider === 'asec' || selectedProvider === 'a9garage';

  // Explicit provider selection: never fall through to the other provider's stock.
  if (hasExplicitProvider) {
    const selected = evoReferenceForCar(car, lookup);
    if (selected.bundle?.stock) {
      const stats = flattenEvoStockPerformance(selected.bundle.stock);
      if (!stats) return {ok: false, reason: 'gold_max_stock_unavailable'};
      return {
        ok: true,
        stats,
        provider: selected.bundle.provider ?? selectedProvider,
        version: selected.bundle.acquisition?.acquired_at ?? null,
        releaseId: selected.bundle.acquisition?.release_id ?? null,
        bundle: selected.bundle,
      };
    }
    return {
      ok: false,
      reason: selected.reason ?? 'gold_max_reference_missing',
    };
  }

  const row = lookup(car?.raw?.carId);
  const asec = row?.bundles?.asec ?? null;
  const a9 = row?.bundles?.a9garage ?? null;
  if (asec?.stock && a9?.stock) {
    if (!evoStocksAgree(asec.stock, a9.stock)) {
      return {
        ok: false,
        reason: 'gold_max_baseline_conflict',
        providers: ['asec', 'a9garage'],
      };
    }
    const stats = flattenEvoStockPerformance(asec.stock);
    if (!stats) return {ok: false, reason: 'gold_max_stock_unavailable'};
    return {
      ok: true,
      stats,
      provider: null,
      version: null,
      releaseId: null,
      bundle: asec,
      agreedProviders: ['asec', 'a9garage'],
    };
  }
  const only = asec || a9;
  if (only?.stock) {
    const stats = flattenEvoStockPerformance(only.stock);
    if (!stats) return {ok: false, reason: 'gold_max_stock_unavailable'};
    return {
      ok: true,
      stats,
      provider: only.provider ?? null,
      version: only.acquisition?.acquired_at ?? null,
      releaseId: only.acquisition?.release_id ?? null,
      bundle: only,
    };
  }
  return {ok: false, reason: 'gold_max_reference_missing'};
}

function sourceKindFromResolution(resolution) {
  const source = resolution?.source;
  switch (source) {
    case 'saved_build_evo_calculated':
      return SOURCE_KIND.evo_calculated;
    case 'manual':
      return SOURCE_KIND.manual;
    case 'tracker':
      return SOURCE_KIND.imported;
    case 'mixed':
      return SOURCE_KIND.mixed;
    case 'verified':
      return SOURCE_KIND.verified;
    default:
      return null;
  }
}

function comparisonTitle(kind) {
  switch (kind) {
    case SOURCE_KIND.evo_calculated:
      return 'EVO Tuned';
    case SOURCE_KIND.manual:
      return 'Manual performance';
    case SOURCE_KIND.imported:
      return 'Imported performance';
    case SOURCE_KIND.mixed:
      return 'Mixed performance';
    case SOURCE_KIND.verified:
      return 'Verified performance';
    default: {
      const _exhaustive = /** @type {never} */ (kind);
      return _exhaustive;
    }
  }
}

/**
 * Build signed gold-max → displayed rows. Arithmetic is display − gold-max.
 */
export function buildGoldMaxDeltaComparison({
  displayed,
  baseline,
  sourceKind,
  provider = null,
  version = null,
  archetype = null,
  componentsRecorded = true,
} = {}) {
  if (!displayed || !baseline || !sourceKind) return null;
  const label = Object.fromEntries(metrics.map(([key, text]) => [key, text]));
  const pairs = [
    ['rank', baseline.rank, displayed.rank],
    ['top_speed_mph', baseline.top_speed_mph, displayed.top_speed_mph],
    ['acceleration', baseline.acceleration, displayed.acceleration],
    ['handling', baseline.handling, displayed.handling],
    ['nitro', baseline.nitro, displayed.nitro],
  ];
  let any = false;
  const rows = pairs.map(([key, goldMax, tuned]) => {
    const delta = typeof goldMax === 'number' && typeof tuned === 'number'
      ? Math.round((tuned - goldMax) * 100) / 100
      : null;
    if (delta != null) any = true;
    return {
      key,
      label: label[key] ?? key,
      goldMax,
      tuned,
      delta,
      formatted: formatDelta(delta, key),
    };
  });
  if (!any) return null;
  return {
    sourceKind,
    title: comparisonTitle(sourceKind),
    provider,
    version,
    archetype,
    componentsRecorded: componentsRecorded === true,
    rows,
  };
}

/** Calculated path: reuse evaluator baseline/tuned (km/h top speed → display mph). */
export function comparisonFromCalculatedEvo(savedBuild) {
  const evo = savedBuild?.evo;
  if (evo?.available !== true || !evo.baseline || !evo.tuned) return null;
  const baseline = {
    rank: evo.baseline.rank,
    top_speed_mph: kmhGroundToDisplayMph(evo.baseline.topSpeed),
    acceleration: evo.baseline.acceleration,
    handling: evo.baseline.handling,
    nitro: evo.baseline.nitro,
  };
  const displayed = {
    rank: evo.tuned.rank,
    top_speed_mph: kmhGroundToDisplayMph(evo.tuned.topSpeed),
    acceleration: evo.tuned.acceleration,
    handling: evo.tuned.handling,
    nitro: evo.tuned.nitro,
  };
  return buildGoldMaxDeltaComparison({
    displayed,
    baseline,
    sourceKind: SOURCE_KIND.evo_calculated,
    provider: evo.provenance?.provider ?? null,
    version: evo.provenance?.version ?? null,
    archetype: evo.tuned.archetype?.id ?? null,
    componentsRecorded: true,
  });
}

function evoModeActive(car) {
  return car?.evo_configuration?.active_mode === 'evo';
}

function displayedStatsFromResolution(resolution, garageRank = null) {
  const stats = resolution?.stats;
  if (!stats) return null;
  const rank = (garageRank && typeof garageRank.rank === 'number')
    ? garageRank.rank
    : stats.rank;
  return {
    rank: typeof rank === 'number' ? rank : null,
    top_speed_mph: typeof stats.top_speed_mph === 'number' ? stats.top_speed_mph : null,
    acceleration: typeof stats.acceleration === 'number' ? stats.acceleration : null,
    handling: typeof stats.handling === 'number' ? stats.handling : null,
    nitro: typeof stats.nitro === 'number' ? stats.nitro : null,
  };
}

/**
 * Unified gold-max delta presentation for Collection / Compare / Custom Build.
 * Calculated deltas only when the displayed resolution is EVO calculated.
 * Manual / Imported always use displayed stats vs a compatible gold-max baseline
 * — never re-label Manual as EVO calculated when a calculable saved.evo exists.
 */
export function resolveEvoGoldMaxDeltaPresentation({
  car,
  resolution,
  garageRank = null,
  lookup = getEvoVehicleRow,
} = {}) {
  if (!evoModeActive(car)) return null;

  const kind = sourceKindFromResolution(resolution);
  if (kind === SOURCE_KIND.evo_calculated) {
    return comparisonFromCalculatedEvo(resolution?.savedBuild);
  }
  if (!kind) return null;
  if (!DISPLAY_SOURCES.has(resolution?.source)) return null;

  const displayed = displayedStatsFromResolution(resolution, garageRank);
  if (!displayed || Object.values(displayed).every((v) => v == null)) return null;

  const baseline = resolveCompatibleGoldMaxBaseline(car, lookup);
  if (!baseline.ok) {
    return {
      withheld: true,
      reason: baseline.reason,
      providers: baseline.providers ?? null,
      sourceKind: kind,
      title: comparisonTitle(kind),
      rows: null,
      componentsRecorded: false,
    };
  }

  const incomplete = isEvoConfigurationIncomplete(car?.evo_configuration);
  return buildGoldMaxDeltaComparison({
    displayed,
    baseline: baseline.stats,
    sourceKind: kind,
    provider: baseline.provider,
    version: baseline.version,
    archetype: null,
    componentsRecorded: !incomplete,
  });
}

/**
 * Diff current standard parts vs catalog gold-max package for confirm preview.
 * @returns {{metric:string, kind:string, from:number|null, to:number}[]}
 */
export function previewGoldMaxPartChanges(currentParts, expectedParts) {
  if (!expectedParts) return [];
  const changes = [];
  for (const metric of ['top_speed', 'acceleration', 'handling', 'nitro']) {
    for (const kind of ['stage', 'common', 'rare', 'epic']) {
      const to = expectedParts[metric]?.[kind];
      if (!Number.isInteger(to)) continue;
      const from = currentParts?.[metric]?.[kind];
      const fromVal = Number.isInteger(from) ? from : null;
      if (fromVal === to) continue;
      changes.push({metric, kind, from: fromVal, to});
    }
  }
  return changes;
}

export {SOURCE_KIND as EVO_GOLD_MAX_DELTA_SOURCE_KIND};
