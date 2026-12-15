/**
 * Slice D — shared performance progress for Collection bars.
 * Uses Slice C installed-build targets + saved-build / resolution stats.
 * No parallel bar-only configuration calculation.
 */
import {formatStat, formatStatDelta} from './asphalt-format.js';
import {resolveInstalledBuild} from './installed-build.js';
import {readPublishedEndpointMetrics} from './published-endpoint-metrics.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

export const PROGRESS_METRICS = [
  'top_speed_mph',
  'acceleration',
  'handling',
  'nitro',
  'rank',
];

const METRIC_LABELS = {
  top_speed_mph: 'Top speed',
  acceleration: 'Acceleration',
  handling: 'Handling',
  nitro: 'Nitro',
  rank: 'Rank',
};

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function statsOf(node) {
  if (!node || typeof node !== 'object') return null;
  return node.stats && typeof node.stats === 'object' ? node.stats : node;
}

/**
 * Full-package stats at the owned star count (never the ultimate max-star profile).
 * When reference + selectedProvider are provided, resolve conflicted published
 * star-profile metrics via the selected endpoint — do not require rk/pr tables.
 *
 * @param {object|null|undefined} installedBuild
 * @param {{reference?: object|null, selectedProvider?: string|null}} [options]
 */
export function ownedStarTargetStats(installedBuild, {
  reference = null,
  selectedProvider = null,
} = {}) {
  const owned = installedBuild?.owned;
  if (reference && Number.isInteger(owned) && owned > 0) {
    const read = readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: owned,
      selectedProvider,
    });
    if (read && read.reason !== 'missing_endpoint' && read.reason !== 'missing_star') {
      return read.stats;
    }
  }
  return statsOf(installedBuild?.targets?.currentOwnedStarFull);
}

/**
 * Configuration completion from installed package / parts — not metric equality.
 * @returns {{kind: string, label: string, packageStars: number|null}}
 */
export function resolveConfigurationCompletion(installedBuild, {
  evoActive = false,
  maxStars = null,
  remainingComplete = null,
} = {}) {
  if (evoActive) {
    return {kind: 'evo_tuned', label: 'EVO Tuned', packageStars: null};
  }
  const owned = installedBuild?.owned ?? null;
  const profile = Number.isInteger(installedBuild?.installedProfileForCalc)
    ? installedBuild.installedProfileForCalc
    : null;
  const kind = installedBuild?.kind;

  switch (kind) {
    case 'stock':
    case 'stock_declared':
      return {kind: 'stock', label: 'Stock', packageStars: 0};
    case 'package_fill': {
      if (installedBuild?.packageEndpoint === 'no_eip') {
        return {
          kind: 'regulars_no_eip',
          label: 'Regular upgrades complete · EIPs not installed',
          packageStars: profile,
        };
      }
      if (Number.isInteger(owned) && Number.isInteger(maxStars) && owned === maxStars
        && profile === owned) {
        return {kind: 'gold_max', label: 'Gold-max', packageStars: owned};
      }
      if (Number.isInteger(owned) && profile === owned) {
        return {
          kind: 'fully_upgraded_current',
          label: 'Fully upgraded at current stars',
          packageStars: owned,
        };
      }
      if (Number.isInteger(profile) && profile > 0) {
        return {
          kind: 'upgraded_through',
          label: `Upgraded through ${profile}★`,
          packageStars: profile,
        };
      }
      return {kind: 'package_fill', label: 'Installed package', packageStars: profile};
    }
    case 'regulars_complete_custom_eip':
    case 'arbitrary_custom':
      return {kind: 'custom', label: 'Custom configuration', packageStars: null};
    case 'historical_package_unknown_parts': {
      const historical = installedBuild?.packageProfile;
      return {
        kind: 'historical',
        label: Number.isInteger(historical)
          ? `Historical ${historical}★ (parts unknown)`
          : 'Historical package (parts unknown)',
        packageStars: Number.isInteger(historical) ? historical : null,
      };
    }
    case 'unknown':
      return {kind: 'unknown', label: 'Configuration unknown', packageStars: null};
    default:
      // Do not infer completion from saved.remaining.complete — that flag means
      // the cost schedule priced, not that every component is installed.
      void remainingComplete;
      return {kind: 'unknown', label: 'Configuration unknown', packageStars: null};
  }
}

function provenanceForMetric(key, {
  metricBases = null,
  estimatedMetrics = null,
  resolutionSource = null,
  garageRank = null,
} = {}) {
  if (key === 'rank' && garageRank?.label) return garageRank.label;
  if (estimatedMetrics?.[key] === true) return 'Estimated';
  const basis = metricBases?.[key];
  switch (basis) {
    case 'manual_performance':
      return 'Manual';
    case 'tracker':
      return 'Imported';
    case 'saved_build_estimated':
      return 'Estimated';
    case 'saved_build_calculated':
    case 'installed_calculation':
      return 'Calculated';
    case 'compatible_stock_stats':
    case 'stock':
      return 'Stock';
    default:
      break;
  }
  if (resolutionSource === 'manual' || resolutionSource === 'manual_performance') return 'Manual';
  if (resolutionSource === 'tracker' || resolutionSource === 'imported') return 'Imported';
  if (resolutionSource === 'saved_build_estimated' || resolutionSource === 'reference_estimate') {
    return 'Estimated';
  }
  if (resolutionSource === 'saved_build_calculated') return 'Calculated';
  return null;
}

/**
 * Per-metric progress vs current-owned-star full target.
 * Does not invent progress when current or target is unavailable/incompatible.
 * When allowProgress is false (historical / unknown / EVO), keep published
 * current and target values but withhold remaining and bar fill.
 */
export function resolveMetricProgress(key, {
  current,
  target,
  provenance = null,
  allowProgress = true,
} = {}) {
  const currentKnown = finite(current);
  const targetKnown = finite(target);
  const currentDisplay = currentKnown ? (formatStat(key, current, {unit: true}) ?? '—') : '—';
  const targetDisplay = targetKnown ? (formatStat(key, target, {unit: true}) ?? '—') : '—';

  if (!currentKnown || !targetKnown) {
    return Object.freeze({
      key,
      label: METRIC_LABELS[key] || key,
      state: !currentKnown && !targetKnown ? 'unavailable'
        : (!targetKnown ? 'target_unavailable' : 'current_unavailable'),
      current: currentKnown ? current : null,
      target: targetKnown ? target : null,
      remaining: null,
      remainingDisplay: null,
      currentDisplay,
      targetDisplay,
      fillRatio: null,
      remainingRatio: null,
      metricEqual: false,
      overTarget: false,
      provenance,
    });
  }

  if (!allowProgress) {
    return Object.freeze({
      key,
      label: METRIC_LABELS[key] || key,
      state: 'progress_withheld',
      current,
      target,
      remaining: null,
      remainingDisplay: null,
      currentDisplay,
      targetDisplay,
      fillRatio: null,
      remainingRatio: null,
      metricEqual: false,
      overTarget: false,
      provenance,
    });
  }

  const remaining = target - current;
  const remainingFormatted = formatStatDelta(key, remaining);
  // Visual fill only — never fabricate a percentage for display copy.
  let fillRatio = 0;
  let remainingRatio = 0;
  if (target > 0) {
    fillRatio = Math.min(1, Math.max(0, current / target));
    remainingRatio = current >= target ? 0 : Math.max(0, 1 - fillRatio);
  } else if (target === 0) {
    fillRatio = current === 0 ? 1 : 0;
    remainingRatio = 0;
  }
  const overTarget = current > target;
  const metricEqual = remainingFormatted?.tone === 'neutral' || remaining === 0;
  // Visual fill stays capped; overshoot is disclosed via state + signed remaining (never invent positive remaining).
  if (overTarget) {
    fillRatio = 1;
    remainingRatio = 0;
  }

  return Object.freeze({
    key,
    label: METRIC_LABELS[key] || key,
    state: overTarget ? 'over_target' : (metricEqual ? 'at_target' : 'progress'),
    current,
    target,
    remaining,
    remainingDisplay: remainingFormatted,
    currentDisplay,
    targetDisplay,
    fillRatio,
    remainingRatio,
    metricEqual,
    overTarget,
    provenance,
  });
}

/**
 * Shared Collection / Compare progress plan.
 * @param {object} args
 * @param {object|null} args.resolution — Collection resolution (stats + savedBuild)
 * @param {object|null} args.car
 * @param {object|null} args.reference — catalog reference
 * @param {object|null} args.garageRank
 * @param {boolean} args.evoActive
 */
export function resolvePerformanceProgress({
  resolution = null,
  car = null,
  reference = null,
  garageRank = null,
  evoActive = false,
  workspaceEndpointPref = null,
} = {}) {
  const saved = resolution?.savedBuild || null;
  // Prefer live resolve from car+reference so bars stay aligned with Slice C even when
  // an older/partial savedBuild payload lacks installedBuild.
  const installedBuild = (car && reference)
    ? resolveInstalledBuild(car, reference)
    : (saved?.installedBuild || null);
  const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
  const owned = installedBuild?.owned;
  const targetRead = (reference && Number.isInteger(owned) && owned > 0)
    ? readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: owned,
      selectedProvider,
    })
    : null;
  const targetNode = (targetRead && targetRead.reason !== 'missing_endpoint' && targetRead.reason !== 'missing_star')
    ? targetRead.stats
    : ownedStarTargetStats(installedBuild);
  const currentStats = resolution?.stats || null;
  const maxStars = reference?.max_stars
    ?? reference?.raw?.max_stars
    ?? car?.maxStars
    ?? null;

  const completion = resolveConfigurationCompletion(installedBuild, {
    evoActive,
    maxStars: Number.isInteger(maxStars) ? maxStars : null,
    remainingComplete: saved?.remaining?.complete === true,
  });

  const historicalOrUnknown = completion.kind === 'historical' || completion.kind === 'unknown';
  // Historical / unknown / EVO: keep published targets for display, but never
  // fabricate remaining text or bar-fill percentages from them.
  const allowProgress = !historicalOrUnknown && !evoActive;

  const metrics = {};
  for (const key of PROGRESS_METRICS) {
    const current = key === 'rank' && finite(garageRank?.rank)
      ? garageRank.rank
      : currentStats?.[key];
    const target = targetNode?.[key] ?? null;
    const provenance = provenanceForMetric(key, {
      metricBases: resolution?.metricBases || null,
      estimatedMetrics: resolution?.estimatedMetrics || null,
      resolutionSource: resolution?.source || null,
      garageRank,
    });
    metrics[key] = resolveMetricProgress(key, {
      current,
      target,
      provenance,
      allowProgress,
    });
  }

  const provenances = [...new Set(
    Object.values(metrics).map((row) => row.provenance).filter(Boolean),
  )];
  const sharedProvenance = provenances.length === 1 ? provenances[0] : null;

  const currentSelection = resolution?.providerSelection?.required
    ? resolution.providerSelection
    : (saved?.providerSelection?.required ? saved.providerSelection : null);
  const targetSelection = targetRead?.providerSelection?.required ? targetRead.providerSelection : null;
  const providerSelection = currentSelection || targetSelection || targetRead?.providerSelection || resolution?.providerSelection || null;

  return Object.freeze({
    installedBuild,
    completion,
    metrics: Object.freeze(metrics),
    rows: Object.freeze(PROGRESS_METRICS.map((key) => metrics[key])),
    sharedProvenance,
    targetOwnedStars: installedBuild?.owned ?? null,
    maxStars: Number.isInteger(maxStars) ? maxStars : null,
    // ultimateMax available for explicit disclosure only — not default card target
    ultimateMaxAvailable: statsOf(installedBuild?.targets?.ultimateMax) != null,
    providerSelection,
    selectedProvider,
  });
}
