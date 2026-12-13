/**
 * Assisted EVO component reconstruction (suggestions only).
 *
 * Enumerates legal equipment combinations against the production evaluator and
 * classifies matches vs operator-entered or compatible imported performance.
 *
 * Never writes personal configuration. Never infers ownership. Candidates are
 * suggestions until the player explicitly accepts equipment into a draft.
 * Providers are searched independently (ASEC vs A9Garage).
 */

import {EVO_SOURCE_CATEGORIES} from './evo-reference.js';
import {evaluateProductionEvo} from './evo-evaluate.js';
import {kmhGroundToDisplayMph} from './evo-gold-max-delta.js';

export const REVERSE_MATCH_CLASS = Object.freeze({
  unique: 'unique',
  multiple: 'multiple',
  approximate: 'approximate',
  none: 'none',
  unsupported: 'unsupported',
});

const METRIC_KEYS = Object.freeze([
  'rank',
  'top_speed_mph',
  'acceleration',
  'handling',
  'nitro',
]);

/** Exact display-precision tolerances (compare rounded observations, not as full precision). */
const EXACT_TOL = Object.freeze({
  rank: 0,
  top_speed_mph: 0.05,
  acceleration: 0.005,
  handling: 0.005,
  nitro: 0.005,
});

const APPROX_TOL = Object.freeze({
  rank: 2,
  top_speed_mph: 0.15,
  acceleration: 0.05,
  handling: 0.05,
  nitro: 0.05,
});

const cache = new Map();
const CACHE_LIMIT = 32;

function knownNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function cartProduct(lists) {
  return lists.reduce((acc, list) => {
    if (!acc.length) return list.map((item) => [item]);
    const next = [];
    for (const prefix of acc) {
      for (const item of list) next.push([...prefix, item]);
    }
    return next;
  }, []);
}

function residual(predicted, observed, key) {
  if (!knownNumber(predicted) || !knownNumber(observed)) return null;
  return Math.round((predicted - observed) * 1000) / 1000;
}

function withinTol(predicted, observed, tol) {
  return METRIC_KEYS.every((key) => {
    if (!knownNumber(observed[key])) return true;
    if (!knownNumber(predicted[key])) return false;
    return Math.abs(residual(predicted[key], observed[key], key)) <= tol[key];
  });
}

function performanceFingerprint(target) {
  return METRIC_KEYS.map((key) => (knownNumber(target?.[key]) ? target[key] : null)).join('|');
}

function goldFingerprint(parts) {
  if (!parts) return 'null';
  return JSON.stringify(parts);
}

function cacheKey({provider, releaseId, carId, goldParts, target}) {
  return [
    provider,
    String(releaseId ?? ''),
    carId,
    goldFingerprint(goldParts),
    performanceFingerprint(target),
  ].join('::');
}

function remember(key, value) {
  if (cache.size >= CACHE_LIMIT) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(key, value);
  return value;
}

/** Test/ops helper — clears reverse-match memoization. */
export function clearEvoReverseMatchCache() {
  cache.clear();
}

/**
 * Normalize observed performance for matching (display mph / rank / bars).
 */
export function normalizeObservedPerformance(stats = {}) {
  return {
    rank: knownNumber(stats.rank) ? stats.rank : null,
    top_speed_mph: knownNumber(stats.top_speed_mph) ? stats.top_speed_mph : null,
    acceleration: knownNumber(stats.acceleration) ? stats.acceleration : null,
    handling: knownNumber(stats.handling) ? stats.handling : null,
    nitro: knownNumber(stats.nitro) ? stats.nitro : null,
  };
}

function predictedFromEvaluation(result) {
  const tuned = result?.tuned;
  if (!tuned) return null;
  return {
    rank: tuned.rank ?? null,
    top_speed_mph: kmhGroundToDisplayMph(tuned.topSpeed),
    acceleration: tuned.acceleration ?? null,
    handling: tuned.handling ?? null,
    nitro: tuned.nitro ?? null,
    archetype: tuned.archetype?.id ?? null,
    weight: tuned.weight ?? null,
  };
}

function partLists(bundle) {
  return EVO_SOURCE_CATEGORIES.map((category) => {
    const list = bundle?.parts?.[category];
    return Array.isArray(list) ? list : [];
  });
}

/**
 * Reverse-match one provider bundle against observed performance.
 *
 * @returns {{
 *   provider: string,
 *   classification: string,
 *   reason: string|null,
 *   combos: number,
 *   evaluated: number,
 *   unavailable: number,
 *   elapsedMs: number,
 *   candidates: Array,
 *   cached: boolean,
 * }}
 */
export function reverseMatchEvoEquipment({
  provider,
  bundle,
  target,
  standardParts,
  expectedGoldMaxParts,
  referenceSelection = null,
  options = {},
} = {}) {
  const observed = normalizeObservedPerformance(target);
  const observedCount = METRIC_KEYS.filter((key) => knownNumber(observed[key])).length;
  if (observedCount < 2) {
    return {
      provider: provider ?? bundle?.provider ?? null,
      classification: REVERSE_MATCH_CLASS.unsupported,
      reason: 'insufficient_observed_metrics',
      combos: 0,
      evaluated: 0,
      unavailable: 0,
      elapsedMs: 0,
      candidates: [],
      cached: false,
    };
  }
  if (!bundle?.parts) {
    return {
      provider: provider ?? null,
      classification: REVERSE_MATCH_CLASS.unsupported,
      reason: 'missing_reference_bundle',
      combos: 0,
      evaluated: 0,
      unavailable: 0,
      elapsedMs: 0,
      candidates: [],
      cached: false,
    };
  }
  if (!expectedGoldMaxParts || !standardParts) {
    return {
      provider: provider ?? bundle.provider ?? null,
      classification: REVERSE_MATCH_CLASS.unsupported,
      reason: 'missing_gold_max_package',
      combos: 0,
      evaluated: 0,
      unavailable: 0,
      elapsedMs: 0,
      candidates: [],
      cached: false,
    };
  }

  const providerId = provider ?? bundle.provider ?? null;
  const releaseId = referenceSelection?.release_id
    ?? bundle.acquisition?.release_id
    ?? null;
  const key = cacheKey({
    provider: providerId,
    releaseId,
    carId: bundle.car_id ?? referenceSelection?.car_id ?? '',
    goldParts: expectedGoldMaxParts,
    target: observed,
  });
  if (options.useCache !== false && cache.has(key)) {
    return {...cache.get(key), cached: true};
  }

  const lists = partLists(bundle);
  if (lists.some((list) => list.length === 0)) {
    return {
      provider: providerId,
      classification: REVERSE_MATCH_CLASS.unsupported,
      reason: 'incomplete_component_catalog',
      combos: 0,
      evaluated: 0,
      unavailable: 0,
      elapsedMs: 0,
      candidates: [],
      cached: false,
    };
  }

  const combos = cartProduct(lists);
  const exact = [];
  const approximate = [];
  let evaluated = 0;
  let unavailable = 0;
  const t0 = typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();

  const selection = {
    provider: providerId,
    mode: providerId === 'a9garage' ? 'a9_only' : 'asec_only',
    car_id: bundle.car_id ?? referenceSelection?.car_id ?? null,
    version: referenceSelection?.version ?? bundle.acquisition?.acquired_at ?? null,
    release_id: releaseId != null ? String(releaseId) : undefined,
    ...(referenceSelection?.allow_version_drift === true ? {allow_version_drift: true} : {}),
  };

  for (const parts of combos) {
    const equipped = Object.fromEntries(
      EVO_SOURCE_CATEGORIES.map((category, index) => [category, parts[index].id]),
    );
    const result = evaluateProductionEvo({
      referenceBundle: bundle,
      referenceSelection: selection,
      standardParts,
      expectedGoldMaxParts,
      equipped,
      options: options.evaluatorOptions,
    });
    if (result.available !== true) {
      unavailable += 1;
      continue;
    }
    evaluated += 1;
    const predicted = predictedFromEvaluation(result);
    const residuals = Object.fromEntries(
      METRIC_KEYS.map((metric) => [metric, residual(predicted[metric], observed[metric], metric)]),
    );
    const row = {
      equipped,
      names: Object.fromEntries(
        EVO_SOURCE_CATEGORIES.map((category, index) => [category, parts[index].name ?? parts[index].id]),
      ),
      predicted,
      residuals,
      baselineRank: result.baseline?.rank ?? null,
    };
    if (withinTol(predicted, observed, EXACT_TOL)) exact.push(row);
    else if (withinTol(predicted, observed, APPROX_TOL)) approximate.push(row);
  }

  const elapsedMs = Math.round(
    (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0,
  );

  let classification;
  let reason = null;
  let candidates;
  const exhaustive = evaluated + unavailable === combos.length;
  if (!exhaustive || (evaluated === 0 && unavailable > 0 && exact.length === 0 && approximate.length === 0)) {
    // No successful evaluations — do not present as exhaustive "no match".
    classification = REVERSE_MATCH_CLASS.unsupported;
    candidates = [];
    reason = evaluated === 0
      ? 'search_unavailable_or_incomplete'
      : 'search_truncated';
  } else if (exact.length === 1) {
    classification = REVERSE_MATCH_CLASS.unique;
    candidates = exact;
  } else if (exact.length > 1) {
    classification = REVERSE_MATCH_CLASS.multiple;
    candidates = exact;
  } else if (approximate.length > 0) {
    classification = REVERSE_MATCH_CLASS.approximate;
    candidates = approximate;
    reason = 'approximate_only';
  } else {
    classification = REVERSE_MATCH_CLASS.none;
    candidates = [];
    reason = 'no_compatible_match';
  }

  const payload = {
    provider: providerId,
    releaseId,
    classification,
    reason,
    combos: combos.length,
    evaluated,
    unavailable,
    exhaustive: exhaustive && evaluated > 0,
    elapsedMs,
    candidates,
    observed,
  };
  if (options.useCache !== false) remember(key, payload);
  return {...payload, cached: false};
}

/**
 * Run ASEC and A9Garage reverse matches independently (never merged).
 */
export function reverseMatchEvoEquipmentByProvider({
  bundles = {},
  target,
  standardParts,
  expectedGoldMaxParts,
  referenceSelectionByProvider = {},
  options = {},
} = {}) {
  const results = {};
  for (const provider of ['asec', 'a9garage']) {
    const bundle = bundles?.[provider] ?? null;
    if (!bundle) {
      results[provider] = {
        provider,
        classification: REVERSE_MATCH_CLASS.unsupported,
        reason: 'provider_bundle_unavailable',
        combos: 0,
        evaluated: 0,
        unavailable: 0,
        elapsedMs: 0,
        candidates: [],
        cached: false,
      };
      continue;
    }
    results[provider] = reverseMatchEvoEquipment({
      provider,
      bundle,
      target,
      standardParts,
      expectedGoldMaxParts,
      referenceSelection: referenceSelectionByProvider[provider] ?? null,
      options,
    });
  }
  return results;
}

/**
 * Apply one candidate's equipped ids into an EVO draft.
 * Ownership unchanged. Active mode / unlock / performance source unchanged.
 */
export function applyReverseMatchCandidateToDraft(draft, candidate, {setEquipped}) {
  if (!draft || !candidate?.equipped || typeof setEquipped !== 'function') {
    return {ok: false, reason: 'invalid_candidate_or_draft', draft};
  }
  let next = draft;
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = candidate.equipped[category];
    if (typeof id !== 'string' || !id) {
      return {ok: false, reason: 'incomplete_candidate_equipment', draft, category};
    }
    next = setEquipped(next, category, id);
  }
  return {
    ok: true,
    draft: next,
    note: 'Equipped selections applied to draft only. Ownership and Manual performance unchanged. Calculated remains an explicit source choice.',
  };
}
