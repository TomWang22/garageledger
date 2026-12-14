/**
 * Extended EVO effect presentation helpers.
 * Only surfaces metrics with established reference / evaluator semantics.
 * Nested nitro annotations stay reference-only (not treated as additive deltas).
 */

import {classifyEffectKey} from './evo-reference.js';

/** Calculable core leaves with documented evaluator support. */
export const EVO_EXTENDED_CALCULATED_KEYS = Object.freeze([
  'topSpeed',       // topSpeed.ground
  'topSpeedAir',    // topSpeed.air leaf sum (catalog auxiliary leaf)
  'realAir',        // ASEC correctedRealAirKmH viewer formula
  'acceleration',   // accel.ground
  'handling',       // handling.main
  'nitro',          // nitro.basic
  'weight',
  'rank',
]);

const NITRO_MODES = Object.freeze(['nitro', 'explosive', 'perfect', 'shock']);

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function sub(a, b) {
  return finite(a) && finite(b) ? a - b : null;
}

/**
 * Snapshot of evaluator-core numeric outputs used for baseline/tuned rows.
 */
export function corePerformanceSnapshot(core) {
  if (!core || core.status !== 'ok') return null;
  return Object.freeze({
    rank: core.rank ?? null,
    handling: core.handling ?? null,
    handlingSteer: core.handlingSteer ?? null,
    acceleration: core.acceleration ?? null,
    topSpeed: core.topSpeed ?? null,
    topSpeedAir: core.topSpeedAir ?? null,
    topSpeedTime: core.topSpeedTime ?? null,
    nitro: core.nitro ?? null,
    weight: core.weight ?? null,
    archetype: core.archetype ?? null,
    realAir: core.realAir ?? null,
    realAirBuff: core.realAirBuff ?? null,
  });
}

export function extendedDeltas(baseline, tuned) {
  if (!baseline || !tuned) {
    return Object.freeze({
      rank: null,
      handling: null,
      handlingSteer: null,
      acceleration: null,
      topSpeed: null,
      topSpeedAir: null,
      nitro: null,
      weight: null,
      realAir: null,
    });
  }
  return Object.freeze({
    rank: sub(tuned.rank, baseline.rank),
    handling: sub(tuned.handling, baseline.handling),
    handlingSteer: sub(tuned.handlingSteer, baseline.handlingSteer),
    acceleration: sub(tuned.acceleration, baseline.acceleration),
    topSpeed: sub(tuned.topSpeed, baseline.topSpeed),
    topSpeedAir: sub(tuned.topSpeedAir, baseline.topSpeedAir),
    nitro: sub(tuned.nitro, baseline.nitro),
    weight: sub(tuned.weight, baseline.weight),
    realAir: sub(tuned.realAir, baseline.realAir),
  });
}

/**
 * Absolute nested nitro mode parameters from the combined stats tree.
 * Reference-only: not presented as signed additive gameplay deltas.
 */
export function nestedNitroReference(statsNitro) {
  if (!statsNitro || typeof statsNitro !== 'object') return Object.freeze([]);
  const rows = [];
  for (const mode of NITRO_MODES) {
    const node = statsNitro[mode];
    if (!node || typeof node !== 'object') continue;
    rows.push(Object.freeze({
      mode,
      topSpeedBoost: finite(node.topSpeedBoost) ? node.topSpeedBoost : null,
      accelBoost: finite(node.accelBoost) ? node.accelBoost : null,
      time: finite(node.time) ? node.time : null,
      semantics: 'reference_only_nested_nitro',
      note: 'Nested nitro mode fields retained from catalog; may be absolute on A9 — not treated as additive deltas',
    }));
  }
  return Object.freeze(rows);
}

/**
 * Build extended metrics disclosure for production evaluation results.
 */
export function buildExtendedEffectsDisclosure({
  baseline,
  tuned,
  deltas,
  baselineStats = null,
  tunedStats = null,
  metricsUnsupported = [],
} = {}) {
  const calculated = [];
  for (const key of EVO_EXTENDED_CALCULATED_KEYS) {
    const base = baseline?.[key] ?? null;
    const next = tuned?.[key] ?? null;
    const delta = deltas?.[key] ?? null;
    if (!finite(base) && !finite(next)) continue;
    calculated.push(Object.freeze({
      key,
      baseline: finite(base) ? base : null,
      tuned: finite(next) ? next : null,
      delta: finite(delta) ? delta : null,
      status: finite(next) || finite(base) ? 'calculated' : 'unavailable',
    }));
  }

  // handling.steer only when both sides numeric
  if (finite(baseline?.handlingSteer) || finite(tuned?.handlingSteer)) {
    calculated.push(Object.freeze({
      key: 'handlingSteer',
      baseline: finite(baseline?.handlingSteer) ? baseline.handlingSteer : null,
      tuned: finite(tuned?.handlingSteer) ? tuned.handlingSteer : null,
      delta: deltas?.handlingSteer ?? null,
      status: 'calculated',
      note: 'Catalog handling.steer leaf when numeric',
    }));
  }

  const referenceOnly = [
    ...nestedNitroReference(tunedStats?.nitro ?? baselineStats?.nitro),
  ];

  const unavailable = [];
  const seen = new Set();
  for (const row of metricsUnsupported || []) {
    const key = row?.key;
    if (typeof key !== 'string' || seen.has(key)) continue;
    seen.add(key);
    const kind = row.kind || classifyEffectKey(key);
    unavailable.push(Object.freeze({
      key,
      kind,
      note: row.note || (
        kind === 'unsupported_fold'
          ? 'accel.air fold coefficient not published'
          : kind === 'nested_nitro'
            ? 'nested nitro retained; not additive'
            : 'unsupported or skipped effect'
      ),
      status: kind === 'nested_nitro' ? 'reference_only' : 'unavailable',
    }));
  }

  // Explicit: accel.air never invented even if absent from unsupported list
  if (![...seen].some((key) => key === 'accel.air')) {
    unavailable.push(Object.freeze({
      key: 'accel.air',
      kind: 'unsupported_fold',
      note: 'accel.air fold coefficient not published; do not invent',
      status: 'unavailable',
    }));
  }

  return Object.freeze({
    calculated: Object.freeze(calculated),
    referenceOnly: Object.freeze(referenceOnly),
    unavailable: Object.freeze(unavailable),
  });
}
