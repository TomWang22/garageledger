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
import {calculateReferenceRank, installedFromParts} from './reference-rank.js';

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
  return stableJson({
    carId: car?.raw?.carId ?? null,
    revision: car?.revision ?? null,
    star: car?.raw?.star ?? null,
    upgStar: car?.raw?.upgStar ?? null,
    parts: car?.parts ?? null,
    evo: car?.raw?.evo === true,
    oc: car?.raw?.oc === true,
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
 * @param {{estimateEnabled?: boolean}} [options]
 */
export function resolveSavedBuild(car, catalog = {}, {estimateEnabled = false} = {}) {
  const carId = car?.raw?.carId;
  const reference = carId ? catalog?.[carId] : null;
  const enabled = estimateEnabled === true;
  const cacheKey = [
    configurationFingerprint(car),
    catalogFingerprint(reference),
    enabled ? 'est1' : 'est0',
  ].join('|');
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const unsupportedReasons = [];
  if (!car || !carId) unsupportedReasons.push('car_missing');
  if (!reference) unsupportedReasons.push('reference_missing');
  if (car?.raw?.evo === true || car?.raw?.oc === true) unsupportedReasons.push('modifier_configuration');

  const completeness = partsCompleteness(car?.parts);
  if (completeness === COMPLETENESS.UNKNOWN) unsupportedReasons.push('installed_configuration_unknown');

  if (unsupportedReasons.includes('modifier_configuration')
    || unsupportedReasons.includes('car_missing')
    || unsupportedReasons.includes('reference_missing')) {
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
    });
    cacheSet(cacheKey, blocked);
    return blocked;
  }

  const ownedStars = Number.isInteger(car.raw?.star) ? car.raw.star : null;
  const profile = Number.isInteger(car.raw?.upgStar) ? car.raw.upgStar : ownedStars;
  const limits = limitsAtStar(reference, ownedStars);
  const draft = draftFromParts(car.parts, profile ?? 0);
  const regularsComplete = regularsCompleteInDraft(limits, draft);
  const modifiers = {
    evo: car.raw?.evo === true,
    oc: car.raw?.oc === true,
    regularsComplete,
  };

  const performanceRows = buildPerformanceRows({
    limits,
    draft,
    car,
    reference,
    estimateEnabled: enabled,
    modifiers,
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
  if (installed && Number.isInteger(ownedStars)) {
    const referenceRank = calculateReferenceRank({
      reference,
      ownedStars,
      installed,
      evo: modifiers.evo,
      oc: modifiers.oc,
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
    fingerprints: Object.freeze({
      configuration: configurationFingerprint(car),
      catalog: catalogFingerprint(reference),
      estimateEnabled: enabled,
    }),
    rankValidated: false,
  });
  cacheSet(cacheKey, result);
  return result;
}

export {METRIC_KEYS as SAVED_BUILD_METRIC_KEYS};
