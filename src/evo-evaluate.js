/**
 * Production EVO evaluator façade (Stage B).
 *
 * Wraps evo-evaluate-core with gold-max gating, reference provenance,
 * metric support disclosure, and reason codes. Standard EIP/rank engines
 * remain independent. Not wired into Collection/editor/resolveSavedBuild.
 */

import {
  EVO_SOURCE_CATEGORIES,
  EVO_PRIMARY_EFFECT_KEYS,
  classifyEffectKey,
} from './evo-reference.js';
import {STOCK_PART_METRICS, STOCK_PART_KINDS} from './stock-config.js';
import {hasOperatorConfirmedA9Only} from './evo-a9-only-confirmation.js';
import {
  EVO_CATEGORIES,
  evaluateEvo,
  selectArchetype,
  correctedRealAirKmH,
} from './evo-evaluate-core.js';

export {
  EVO_CATEGORIES,
  evaluateEvo,
  selectArchetype,
  correctedRealAirKmH,
} from './evo-evaluate-core.js';

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function equalParts(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Structural gold-max check: installed standard parts must exactly match the
 * expected max package. Missing expected package → not compatible (fail closed).
 * Never auto-installs parts.
 */
export function isCompatibleGoldMaxStandard(parts, expectedMaxParts) {
  if (!expectedMaxParts || typeof expectedMaxParts !== 'object') {
    return {ok: false, reason: 'missing_gold_max_baseline'};
  }
  if (!parts || typeof parts !== 'object') {
    return {ok: false, reason: 'missing_standard_parts'};
  }
  for (const metric of STOCK_PART_METRICS) {
    const want = expectedMaxParts[metric];
    const have = parts[metric];
    if (!want || !have) return {ok: false, reason: 'incomplete_standard_parts'};
    for (const kind of STOCK_PART_KINDS) {
      if (!Number.isInteger(want[kind]) || !Number.isInteger(have[kind])) {
        return {ok: false, reason: 'incomplete_standard_parts'};
      }
      if (have[kind] !== want[kind]) {
        return {ok: false, reason: 'standard_parts_not_gold_max'};
      }
    }
  }
  if (!equalParts(
    Object.fromEntries(STOCK_PART_METRICS.map((m) => [m, expectedMaxParts[m]])),
    Object.fromEntries(STOCK_PART_METRICS.map((m) => [m, {
      stage: parts[m].stage,
      common: parts[m].common,
      rare: parts[m].rare,
      epic: parts[m].epic,
    }])),
  )) {
    return {ok: false, reason: 'standard_parts_not_gold_max'};
  }
  return {ok: true, reason: null};
}

function catalogFromBundle(bundle) {
  if (!bundle) return null;
  const parts = {};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = bundle.parts?.[category];
    if (!Array.isArray(list)) return null;
    parts[category] = list.map((part) => ({
      id: part.id,
      type: part.type,
      name: part.name,
      effects: part.effects ?? part.raw_part?.effects ?? {},
    }));
  }
  return {
    stock: clone(bundle.stock),
    archetypes: (bundle.archetypes ?? []).map((band) => ({
      id: band.id,
      minWeight: band.minWeight,
      maxWeight: band.maxWeight,
      handling: band.handling,
      rank: band.rank,
    })),
    parts,
  };
}

function metricStatusFromBundle(bundle, coreResult) {
  const supported = [...EVO_PRIMARY_EFFECT_KEYS];
  const unsupported = [];
  if (!bundle?.parts) {
    return {supported, unsupported};
  }
  for (const category of EVO_SOURCE_CATEGORIES) {
    for (const part of bundle.parts[category] ?? []) {
      for (const [key, kind] of Object.entries(part.effect_classification ?? {})) {
        if (kind === 'unsupported_fold' || kind === 'nested_nitro' || kind === 'unknown') {
          unsupported.push({
            partId: part.id,
            key,
            kind,
            note: kind === 'unsupported_fold'
              ? 'accel.air fold not invented'
              : kind === 'nested_nitro'
                ? 'nested nitro retained; may be absolute on A9'
                : 'unknown effect retained',
          });
        }
      }
    }
  }
  for (const skip of coreResult?.skipped ?? []) {
    unsupported.push({...skip, kind: 'skipped_no_numeric_base'});
  }
  return {supported, unsupported};
}

function deltasFrom(baseline, tuned) {
  if (!baseline || !tuned || tuned.status !== 'ok') {
    return {
      rank: null,
      handling: null,
      acceleration: null,
      topSpeed: null,
      nitro: null,
      weight: null,
    };
  }
  const sub = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : null);
  return {
    rank: sub(tuned.rank, baseline.rank),
    handling: sub(tuned.handling, baseline.handling),
    acceleration: sub(tuned.acceleration, baseline.acceleration),
    topSpeed: sub(tuned.topSpeed, baseline.topSpeed),
    nitro: sub(tuned.nitro, baseline.nitro),
    weight: sub(tuned.weight, baseline.weight),
  };
}

function unavailable(reason, extra = {}) {
  return {
    status: 'unavailable',
    reason,
    available: false,
    baseline: null,
    tuned: null,
    deltas: null,
    weight: null,
    archetype: null,
    metrics: {supported: [...EVO_PRIMARY_EFFECT_KEYS], unsupported: []},
    provenance: extra.provenance ?? null,
    naive: null,
    missing: extra.missing ?? [],
    skipped: extra.skipped ?? [],
    labFallback: false,
  };
}

/**
 * Production evaluation entry.
 *
 * @param {object} args
 * @param {object} args.referenceBundle normalized single-source bundle
 * @param {object} [args.referenceSelection] persisted selection / version identity
 * @param {object} [args.standardParts] personal standard parts map
 * @param {object} [args.expectedGoldMaxParts] expected max package (required for calculable)
 * @param {object} args.equipped category → component id
 * @param {object} [args.options] core options + a9OnlyPolicyAllowed
 */
export function evaluateProductionEvo({
  referenceBundle,
  referenceSelection = null,
  standardParts = null,
  expectedGoldMaxParts = null,
  equipped,
  options = {},
} = {}) {
  const provenance = {
    provider: referenceBundle?.provider ?? referenceSelection?.provider ?? null,
    car_id: referenceBundle?.car_id ?? referenceSelection?.car_id ?? null,
    asec_id: referenceBundle?.asec_id ?? referenceSelection?.asec_id ?? null,
    release_id: referenceSelection?.release_id ?? referenceBundle?.acquisition?.release_id ?? null,
    version: referenceSelection?.version ?? referenceBundle?.acquisition?.acquired_at ?? null,
    schema: referenceBundle?.schema ?? null,
    source_url: referenceBundle?.acquisition?.source_url ?? null,
  };

  if (!referenceBundle) {
    return unavailable('missing_reference_bundle', {provenance});
  }

  const a9OnlyPolicyAllowed = options.a9OnlyPolicyAllowed === true
    || hasOperatorConfirmedA9Only(options.eligibility)
    || hasOperatorConfirmedA9Only(options.evoConfiguration);
  if (referenceBundle.eligibility?.a9_only === true && !a9OnlyPolicyAllowed) {
    return unavailable('a9_only_eligibility_gated', {provenance});
  }

  if (referenceSelection?.provider && referenceBundle.provider
    && referenceSelection.provider !== referenceBundle.provider) {
    return unavailable('reference_provider_mismatch', {provenance});
  }

  // A pinned catalog release is identity, not drift: no allow_version_drift escape.
  const pinnedRelease = referenceSelection?.release_id;
  if (pinnedRelease != null && pinnedRelease !== ''
    && String(pinnedRelease) !== String(referenceBundle.acquisition?.release_id ?? '')) {
    return unavailable('incompatible_reference_release', {provenance});
  }

  if (referenceSelection?.version && referenceBundle.acquisition?.acquired_at
    && referenceSelection.version !== referenceBundle.acquisition.acquired_at
    && referenceSelection.allow_version_drift !== true) {
    return unavailable('incompatible_reference_version', {provenance});
  }

  const gold = isCompatibleGoldMaxStandard(standardParts, expectedGoldMaxParts);
  if (!gold.ok) {
    return unavailable(gold.reason, {provenance});
  }

  const catalog = catalogFromBundle(referenceBundle);
  if (!catalog) {
    return unavailable('invalid_catalog', {provenance});
  }

  for (const category of EVO_CATEGORIES) {
    const id = equipped?.[category];
    if (typeof id !== 'string' || !id) {
      return unavailable('missing_selection', {
        provenance,
        missing: EVO_CATEGORIES
          .filter((cat) => typeof equipped?.[cat] !== 'string' || !equipped[cat])
          .map((cat) => ({category: cat, id: equipped?.[cat] ?? null, reason: 'missing_selection'})),
      });
    }
  }

  const stockEquipped = Object.fromEntries(
    EVO_CATEGORIES.map((category) => {
      const stock = catalog.parts[category].find((part) => part.type === 'stock' || /_stock$/i.test(part.id));
      return [category, stock?.id ?? null];
    }),
  );
  if (Object.values(stockEquipped).some((id) => !id)) {
    return unavailable('invalid_catalog', {provenance, reason: 'missing_stock_components'});
  }

  const baselineCore = evaluateEvo(catalog, stockEquipped, options);
  const tunedCore = evaluateEvo(catalog, equipped, options);

  if (tunedCore.status !== 'ok') {
    return {
      status: tunedCore.status,
      reason: tunedCore.reason ?? tunedCore.status,
      available: false,
      baseline: baselineCore.status === 'ok' ? {
        rank: baselineCore.rank,
        handling: baselineCore.handling,
        acceleration: baselineCore.acceleration,
        topSpeed: baselineCore.topSpeed,
        nitro: baselineCore.nitro,
        weight: baselineCore.weight,
        archetype: baselineCore.archetype,
      } : null,
      tuned: null,
      deltas: null,
      weight: tunedCore.weight,
      archetype: tunedCore.archetype,
      metrics: metricStatusFromBundle(referenceBundle, tunedCore),
      provenance,
      naive: tunedCore.naive,
      missing: tunedCore.missing,
      skipped: tunedCore.skipped,
      labFallback: tunedCore.labFallback,
    };
  }

  const baseline = {
    rank: baselineCore.rank,
    handling: baselineCore.handling,
    acceleration: baselineCore.acceleration,
    topSpeed: baselineCore.topSpeed,
    nitro: baselineCore.nitro,
    weight: baselineCore.weight,
    archetype: baselineCore.archetype,
  };
  const tuned = {
    rank: tunedCore.rank,
    handling: tunedCore.handling,
    acceleration: tunedCore.acceleration,
    topSpeed: tunedCore.topSpeed,
    topSpeedAir: tunedCore.topSpeedAir,
    nitro: tunedCore.nitro,
    weight: tunedCore.weight,
    archetype: tunedCore.archetype,
    handlingSteer: tunedCore.handlingSteer,
    realAir: tunedCore.realAir,
  };

  return {
    status: 'ok',
    reason: null,
    available: true,
    baseline,
    tuned,
    deltas: deltasFrom(baseline, {...tuned, status: 'ok'}),
    weight: tuned.weight,
    archetype: tuned.archetype,
    metrics: metricStatusFromBundle(referenceBundle, tunedCore),
    provenance,
    naive: tunedCore.naive,
    missing: [],
    skipped: tunedCore.skipped,
    labFallback: tunedCore.labFallback,
    drivetrainCurve: tunedCore.drivetrainCurve,
  };
}

/** Test helper: classify whether a naïve sum was rejected. */
export function rejectsNaiveShelby(result) {
  return result?.available === true
    && result.tuned?.rank === 2698
    && result.tuned?.handling === 51.97
    && result.naive?.rank === 2898
    && result.naive?.handling === 58.97;
}

export {classifyEffectKey};
