/**
 * Derive-at-read saved-build performance/rank/cost resolution.
 * Reuses Custom Build engines only — no duplicated calculator arithmetic.
 * Optional in-memory fingerprint cache for reuse across Collection/Compare/sort.
 */
import {draftFromParts} from './configuration-editor.js';
import {limitsAtStar} from './custom-build-presets.js';
import {
  buildPerformanceRows,
  draftRemainingCost,
  regularsCompleteInDraft,
  STAT_KEY_BY_ATTRIBUTE,
} from './custom-build-view.js';
import {partsCompleteness, COMPLETENESS} from './configuration-evidence.js';
import {resolveInstalledBuild} from './installed-build.js';
import {calculateReferenceRank, installedFromParts, packageStarsForRank} from './reference-rank.js';
import {
  EVO_PRODUCT_GATE,
  evoResolveSavedBuildEnabled,
  evoSurfaceEnabled,
} from './evo-product-gate.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {EVO_RELEASE_UNAVAILABLE} from './evo-catalog-release.js';
import {
  equippedForEvaluator,
  isEvoConfigurationIncomplete,
} from './evo-configuration.js';
import {evaluateProductionEvo} from './evo-evaluate.js';
import {isA9OnlySelectionGated} from './evo-editor-eligibility.js';
import {goldMaxExpectedPackage, maxPartsFromReference} from './gold-max-config.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

const METRIC_KEYS = Object.freeze(['top_speed_mph', 'acceleration', 'handling', 'nitro']);

/** @type {Map<string, object>} */
const CACHE = new Map();
const CACHE_LIMIT = 64;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

export function configurationFingerprint(car) {
  const evoConfiguration = car?.evo_configuration ?? null;
  return stableJson({
    carId: car?.raw?.carId ?? null,
    revision: car?.revision ?? null,
    star: car?.raw?.star ?? null,
    upgStar: car?.raw?.upgStar ?? null,
    parts: car?.parts ?? null,
    evo: car?.raw?.evo === true,
    oc: car?.raw?.oc === true,
    evo_active_mode: evoConfiguration?.active_mode ?? null,
    evo_equipped: evoConfiguration?.equipped ?? null,
    evo_reference: evoConfiguration?.reference_selection ?? null,
    endpoint_provider: car?.raw?.compatible_endpoint_provider ?? null,
  });
}

export function catalogFingerprint(reference) {
  if (!reference) return 'null';
  return stableJson({
    release_id: reference.release_id ?? reference.raw?.release_id ?? null,
    provider: reference.provider ?? reference.raw?.provider ?? null,
    calculation_blocked: !!(reference.calculation_blocked || reference.raw?.calculation_blocked),
  });
}

function emptyMetric(basis = 'unavailable') {
  return Object.freeze({
    value: null,
    basis,
    estimated: false,
  });
}

function cacheGet(key) {
  if (!CACHE.has(key)) return null;
  const value = CACHE.get(key);
  // refresh LRU order
  CACHE.delete(key);
  CACHE.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (CACHE.has(key)) CACHE.delete(key);
  CACHE.set(key, value);
  while (CACHE.size > CACHE_LIMIT) {
    const oldest = CACHE.keys().next().value;
    CACHE.delete(oldest);
  }
}

/** Test helper — clears the fingerprint memoization table. */
export function clearSavedBuildResolutionCache() {
  CACHE.clear();
}

/**
 * Resolve supported performance, rank, and remaining cost from a saved configuration.
 *
 * @param {object} car
 * @param {object} catalog
 * @param {{estimateEnabled?: boolean, allowEvoProduction?: boolean, evoReferenceBundle?: object|null, expectedGoldMaxParts?: object|null}} [options]
 */
export function resolveSavedBuild(car, catalog = {}, {
  estimateEnabled = false,
  allowEvoProduction = false,
  evoReferenceBundle = null,
  evoReferenceReason = null,
  expectedGoldMaxParts = null,
  workspaceEndpointPref = null,
} = {}) {
  const carId = car?.raw?.carId;
  const reference = carId ? catalog?.[carId] : null;
  const enabled = estimateEnabled === true;
  const evoConfig = car?.evo_configuration ?? null;
  const evoActive = evoConfig?.active_mode === 'evo';
  const allowEvo = allowEvoProduction === true && evoResolveSavedBuildEnabled();
  const resolvedGoldMaxParts = expectedGoldMaxParts
    ?? goldMaxExpectedPackage(reference)?.parts
    ?? maxPartsFromReference(reference);
  const cacheKey = [
    configurationFingerprint(car),
    catalogFingerprint(reference),
    enabled ? 'est1' : 'est0',
    allowEvo ? 'evo1' : 'evo0',
    evoReferenceBundle?.acquisition?.acquired_at ?? evoReferenceBundle?.provider ?? 'nobundle',
    evoReferenceBundle?.acquisition?.release_id ?? evoReferenceReason ?? '',
    stableJson(resolvedGoldMaxParts),
    workspaceEndpointPref ?? 'pref0',
  ].join('|');
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const unsupportedReasons = [];
  if (!car || !carId) unsupportedReasons.push('car_missing');
  if (!reference) unsupportedReasons.push('reference_missing');
  // Historical raw.evo alone no longer blocks Standard calculated path when
  // active_mode is standard (or unset). OC remains unsupported.
  if (car?.raw?.oc === true) unsupportedReasons.push('modifier_configuration');
  if (evoActive && !allowEvo) unsupportedReasons.push('evo_cross_workspace_gated');

  const completeness = partsCompleteness(car?.parts);
  if (completeness === COMPLETENESS.UNKNOWN) unsupportedReasons.push('installed_configuration_unknown');

  if (unsupportedReasons.includes('modifier_configuration')
    || unsupportedReasons.includes('car_missing')
    || unsupportedReasons.includes('reference_missing')
    || unsupportedReasons.includes('evo_cross_workspace_gated')) {
    const blocked = Object.freeze({
      ok: false,
      unsupportedReasons: Object.freeze([...unsupportedReasons]),
      metrics: Object.freeze(Object.fromEntries(METRIC_KEYS.map((key) => [key, emptyMetric()]))),
      rank: null,
      remaining: null,
      fingerprints: Object.freeze({
        configuration: configurationFingerprint(car),
        catalog: catalogFingerprint(reference),
        estimateEnabled: enabled,
      }),
      rankValidated: false,
      evo: evoActive ? Object.freeze({active: true, available: false, reason: unsupportedReasons[0] ?? null}) : null,
    });
    cacheSet(cacheKey, blocked);
    return blocked;
  }

  // Active EVO Tuned path (editor / Stage D with allowEvoProduction).
  if (evoActive && allowEvo) {
    const evoResult = resolveActiveEvoSavedBuild(car, {
      evoConfig,
      evoReferenceBundle,
      evoReferenceReason,
      expectedGoldMaxParts: resolvedGoldMaxParts,
      enabled,
      reference,
    });
    cacheSet(cacheKey, evoResult);
    return evoResult;
  }

  // Historical raw.evo with no evo_configuration / standard mode: ordinary
  // engines must not see the EVO modifier flag (Standard path).
  const treatAsEvoModifier = false;

  const installedBuild = resolveInstalledBuild(car, reference);
  const ownedStars = installedBuild.owned;
  // Never fall back null upgStar to owned — Stock/unknown stay distinct from owned stars.
  const draftProfile = Number.isInteger(installedBuild.installedProfileForCalc)
    ? installedBuild.installedProfileForCalc
    : (installedBuild.packageProfile ?? 0);
  const limits = limitsAtStar(reference, ownedStars);
  const packageLimits = Number.isInteger(installedBuild.installedProfileForCalc)
    ? limitsAtStar(reference, installedBuild.installedProfileForCalc)
    : limits;
  const draft = draftFromParts(car.parts, draftProfile);
  const regularsComplete = regularsCompleteInDraft(
    installedBuild.kind === 'package_fill' || installedBuild.kind === 'stock' ? packageLimits : limits,
    draft,
  );
  const modifiers = {
    evo: treatAsEvoModifier,
    oc: car.raw?.oc === true,
    regularsComplete,
  };

  const performanceRows = buildPerformanceRows({
    limits: installedBuild.kind === 'package_fill' || installedBuild.kind === 'stock'
      ? packageLimits
      : limits,
    draft,
    car,
    reference,
    estimateEnabled: enabled,
    modifiers,
    installedBuild,
    workspaceEndpointPref,
  });

  const metrics = {};
  for (const row of performanceRows) {
    const key = STAT_KEY_BY_ATTRIBUTE[row.attribute];
    const build = row.build;
    if (build?.state === 'estimate' && typeof build.value === 'number' && Number.isFinite(build.value)) {
      metrics[key] = Object.freeze({
        value: build.value,
        basis: 'saved_build_estimated',
        estimated: true,
      });
    } else if (
      (build?.state === 'endpoint' || build?.state === 'validated')
      && typeof build.value === 'number'
      && Number.isFinite(build.value)
    ) {
      metrics[key] = Object.freeze({
        value: build.value,
        basis: 'saved_build_calculated',
        estimated: false,
      });
    } else {
      metrics[key] = emptyMetric('unavailable');
    }
  }
  for (const key of METRIC_KEYS) {
    if (!metrics[key]) metrics[key] = emptyMetric('unavailable');
  }

  const installed = installedFromParts(car.parts);
  let rank = null;
  let referenceRank = null;
  if (installed && Number.isInteger(ownedStars)) {
    referenceRank = calculateReferenceRank({
      reference,
      ownedStars,
      packageStars: packageStarsForRank(installedBuild),
      installed,
      evo: modifiers.evo,
      oc: modifiers.oc,
      selectedProvider: resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider,
    });
    if (referenceRank?.status === 'calculated' && Number.isInteger(referenceRank.predicted_rank)) {
      rank = Object.freeze({
        value: referenceRank.predicted_rank,
        basis: 'saved_build_calculated',
        rankValidated: false,
        target: referenceRank.target_rank ?? null,
        remainingGain: referenceRank.remaining_rank_gain ?? null,
        disclosure: referenceRank.disclosure ?? null,
      });
    } else if (referenceRank?.status === 'withheld') {
      unsupportedReasons.push(...(referenceRank.reasons || ['rank_withheld']));
    }
  }

  const remaining = Number.isInteger(ownedStars)
    ? draftRemainingCost(car.parts, reference, ownedStars)
    : null;

  const hasMetric = METRIC_KEYS.some((key) => metrics[key].value != null);
  const result = Object.freeze({
    ok: hasMetric || rank != null,
    unsupportedReasons: Object.freeze([...new Set(unsupportedReasons)]),
    metrics: Object.freeze(metrics),
    rank,
    remaining: remaining
      ? Object.freeze({
        complete: remaining.complete === true,
        credits: remaining.credits ?? null,
        parts: remaining.parts ? Object.freeze({...remaining.parts}) : null,
      })
      : null,
    // Slice C/D: Collection bars reuse the same installed-build targets (no parallel calc).
    installedBuild: Object.freeze({
      kind: installedBuild.kind,
      owned: installedBuild.owned,
      packageProfile: installedBuild.packageProfile,
      installedProfileForCalc: installedBuild.installedProfileForCalc,
      targets: installedBuild.targets,
    }),
    fingerprints: Object.freeze({
      configuration: configurationFingerprint(car),
      catalog: catalogFingerprint(reference),
      estimateEnabled: enabled,
    }),
    rankValidated: false,
    providerSelection: referenceRank?.providerSelection ?? null,
    endpointDisagreement: referenceRank?.endpointDisagreement ?? null,
  });
  cacheSet(cacheKey, result);
  return result;
}

export function evoActiveOnCar(car) {
  return car?.evo_configuration?.active_mode === 'evo';
}

function releaseKey(value) {
  return value == null || value === '' ? null : String(value);
}

/**
 * Reference bundle for the car's saved provider selection. Never guesses a
 * provider, never merges ASEC / A9Garage bundles, and never substitutes a
 * different catalog release for the one the selection pins (`reason` explains
 * why the bundle is withheld).
 */
export function evoReferenceForCar(car, lookup = getEvoVehicleRow) {
  const selection = car?.evo_configuration?.reference_selection;
  const provider = selection?.provider;
  if (provider !== 'asec' && provider !== 'a9garage') return {bundle: null, reason: null};
  const row = lookup(car?.raw?.carId);
  const withheld = row?.unavailable?.[provider];
  if (withheld) return {bundle: null, reason: withheld.reason ?? EVO_RELEASE_UNAVAILABLE};
  const bundle = row?.bundles?.[provider] ?? null;
  if (!bundle) return {bundle: null, reason: null};
  const pinned = releaseKey(selection.release_id);
  if (pinned && pinned !== releaseKey(bundle.acquisition?.release_id)) {
    return {bundle: null, reason: EVO_RELEASE_UNAVAILABLE};
  }
  return {bundle, reason: null};
}

export function evoReferenceBundleForCar(car, lookup = getEvoVehicleRow) {
  return evoReferenceForCar(car, lookup).bundle;
}

/**
 * Shared cross-workspace entry point (Collection, Compare, Investment, Home).
 * Standard cars resolve exactly as resolveSavedBuild. Active EVO cars resolve
 * through the production path only when the surface gate is on; otherwise the
 * resolver withholds (evo_cross_workspace_gated). Incomplete EVO or a missing
 * reference bundle withholds — never a silent gold-max substitute.
 *
 * @param {object} car
 * @param {object} catalog
 * @param {{surface?: 'collection'|'compare'|'investment'|'homeAnalytics', estimateEnabled?: boolean, gate?: object}} [options]
 */
export function resolveSavedBuildForWorkspace(car, catalog = {}, {
  surface = 'collection',
  estimateEnabled = false,
  gate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const enabled = estimateEnabled === true;
  if (!evoActiveOnCar(car) || !evoSurfaceEnabled(surface, gate)) {
    return resolveSavedBuild(car, catalog, {estimateEnabled: enabled, workspaceEndpointPref});
  }
  const evoReference = evoReferenceForCar(car);
  return resolveSavedBuild(car, catalog, {
    estimateEnabled: enabled,
    allowEvoProduction: true,
    evoReferenceBundle: evoReference.bundle,
    evoReferenceReason: evoReference.reason,
    workspaceEndpointPref,
  });
}

function resolveActiveEvoSavedBuild(car, {
  evoConfig,
  evoReferenceBundle,
  evoReferenceReason,
  expectedGoldMaxParts,
  enabled,
  reference,
}) {
  const unsupportedReasons = [];
  if (isEvoConfigurationIncomplete(evoConfig)) {
    unsupportedReasons.push('evo_configuration_incomplete');
  }
  if (!evoReferenceBundle) {
    unsupportedReasons.push(evoReferenceReason ?? 'evo_reference_missing');
  }

  const production = unsupportedReasons.length
    ? null
    : evaluateProductionEvo({
      referenceBundle: evoReferenceBundle,
      referenceSelection: evoConfig.reference_selection,
      standardParts: car.parts,
      expectedGoldMaxParts,
      equipped: equippedForEvaluator(evoConfig),
      options: {
        a9OnlyPolicyAllowed: !isA9OnlySelectionGated(evoConfig?.car_id ?? car?.raw?.carId, evoConfig),
        eligibility: evoConfig?.eligibility ?? null,
      },
    });

  if (production && production.available !== true) {
    unsupportedReasons.push(production.reason ?? 'evo_unavailable');
  }

  if (unsupportedReasons.length || !production?.available) {
    return Object.freeze({
      ok: false,
      unsupportedReasons: Object.freeze([...new Set(unsupportedReasons)]),
      metrics: Object.freeze(Object.fromEntries(METRIC_KEYS.map((key) => [key, emptyMetric()]))),
      rank: null,
      remaining: null,
      fingerprints: Object.freeze({
        configuration: configurationFingerprint(car),
        catalog: catalogFingerprint(reference),
        estimateEnabled: enabled,
      }),
      rankValidated: false,
      evo: Object.freeze({
        active: true,
        available: false,
        reason: unsupportedReasons[0] ?? production?.reason ?? null,
        provenance: production?.provenance ?? null,
      }),
    });
  }

  const tuned = production.tuned;
  // Evaluator ground top speed is catalog km/h; Collection metric key is mph.
  const topSpeedMph = typeof tuned.topSpeed === 'number'
    ? Math.round((tuned.topSpeed / 1.609344) * 100) / 100
    : null;
  const metrics = Object.freeze({
    top_speed_mph: Object.freeze({
      value: topSpeedMph,
      basis: 'saved_build_evo_calculated',
      estimated: false,
    }),
    acceleration: Object.freeze({
      value: typeof tuned.acceleration === 'number' ? tuned.acceleration : null,
      basis: 'saved_build_evo_calculated',
      estimated: false,
    }),
    handling: Object.freeze({
      value: typeof tuned.handling === 'number' ? tuned.handling : null,
      basis: 'saved_build_evo_calculated',
      estimated: false,
    }),
    nitro: Object.freeze({
      value: typeof tuned.nitro === 'number' ? tuned.nitro : null,
      basis: 'saved_build_evo_calculated',
      estimated: false,
    }),
  });

  const rank = Number.isInteger(tuned.rank) || typeof tuned.rank === 'number'
    ? Object.freeze({
      value: tuned.rank,
      basis: 'saved_build_evo_calculated',
      rankValidated: false,
      target: null,
      remainingGain: null,
      disclosure: {
        mode: 'evo_tuned',
        archetype: tuned.archetype?.id ?? null,
        weight: tuned.weight ?? null,
        baseline_rank: production.baseline?.rank ?? null,
      },
    })
    : null;

  return Object.freeze({
    ok: rank != null || METRIC_KEYS.some((key) => metrics[key].value != null),
    unsupportedReasons: Object.freeze([]),
    metrics,
    rank,
    remaining: null,
    fingerprints: Object.freeze({
      configuration: configurationFingerprint(car),
      catalog: catalogFingerprint(reference),
      estimateEnabled: enabled,
    }),
    rankValidated: false,
    evo: Object.freeze({
      active: true,
      available: true,
      reason: null,
      baseline: production.baseline,
      tuned,
      deltas: production.deltas,
      provenance: production.provenance,
      metrics: production.metrics,
    }),
  });
}

export {METRIC_KEYS as SAVED_BUILD_METRIC_KEYS};
