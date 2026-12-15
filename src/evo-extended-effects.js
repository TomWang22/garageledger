/**
 * Extended EVO effect presentation helpers.
 * Only surfaces metrics with established reference / evaluator semantics.
 * Nitro mode absolute speeds: Option 1 (additive boost) or Option 2 (absolute)
 * when encoding is established; otherwise reference-only / unavailable.
 */

import {kmhGroundToDisplayMph} from './evo-gold-max-delta.js';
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

/** Nested catalog mode keys → operator labels. */
export const NITRO_MODE_LABELS = Object.freeze({
  nitro: 'Normal',
  explosive: 'Triple-tap',
  perfect: 'Perfect',
  shock: 'Shockwave',
});

const NITRO_MODES = Object.freeze(['nitro', 'explosive', 'perfect', 'shock']);

/** How nested topSpeedBoost is interpreted for absolute mode speeds. */
export const NITRO_BOOST_ENCODINGS = Object.freeze({
  additive_boost: 'additive_boost',
  absolute_speed: 'absolute_speed',
  a9_lab_unproductized: 'a9_lab_unproductized',
  unknown: 'unknown',
});

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function sub(a, b) {
  return finite(a) && finite(b) ? a - b : null;
}

/**
 * Infer boost encoding from EVO reference provider.
 * ASEC: established additive (ground + boost). A9 Lab uses an extra 0.72 factor —
 * withhold absolute mode speeds until that formula is productized.
 */
export function nitroBoostEncodingForProvider(provider) {
  if (provider === 'asec') return NITRO_BOOST_ENCODINGS.additive_boost;
  if (provider === 'a9garage') return NITRO_BOOST_ENCODINGS.a9_lab_unproductized;
  return NITRO_BOOST_ENCODINGS.unknown;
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
 * Always retained for audit; absolute speed derivation is separate.
 */
export function nestedNitroReference(statsNitro) {
  if (!statsNitro || typeof statsNitro !== 'object') return Object.freeze([]);
  const rows = [];
  for (const mode of NITRO_MODES) {
    const node = statsNitro[mode];
    if (!node || typeof node !== 'object') continue;
    rows.push(Object.freeze({
      mode,
      label: NITRO_MODE_LABELS[mode],
      topSpeedBoost: finite(node.topSpeedBoost) ? node.topSpeedBoost : null,
      accelBoost: finite(node.accelBoost) ? node.accelBoost : null,
      time: finite(node.time) ? node.time : null,
      semantics: 'reference_only_nested_nitro',
      note: 'Nested nitro mode fields retained from catalog; encoding decides absolute speed derivation',
    }));
  }
  return Object.freeze(rows);
}

/**
 * Derive absolute nitro-mode speeds from ground + nested boost under locked policy.
 * @param {{groundKmh: number|null, nitroStats: object|null, encoding: string}} input
 * @returns {readonly object[]}
 */
export function deriveNitroModeSpeeds({groundKmh = null, nitroStats = null, encoding = NITRO_BOOST_ENCODINGS.unknown} = {}) {
  const enc = NITRO_BOOST_ENCODINGS[encoding] ? encoding : NITRO_BOOST_ENCODINGS.unknown;
  const rows = [];
  for (const mode of NITRO_MODES) {
    const label = NITRO_MODE_LABELS[mode];
    const node = nitroStats?.[mode];
    const boost = finite(node?.topSpeedBoost) ? node.topSpeedBoost : null;
    const base = {
      mode,
      label,
      encoding: enc,
      topSpeedBoost: boost,
      absoluteKmh: null,
      absoluteMph: null,
      boostOverGroundKmh: null,
      boostOverGroundMph: null,
      availability: 'unavailable',
      note: null,
    };
    if (boost == null) {
      rows.push(Object.freeze({
        ...base,
        availability: 'unavailable',
        note: 'topSpeedBoost unknown — not zero',
      }));
      continue;
    }
    if (enc === NITRO_BOOST_ENCODINGS.a9_lab_unproductized || enc === NITRO_BOOST_ENCODINGS.unknown) {
      rows.push(Object.freeze({
        ...base,
        availability: 'reference_only',
        note: enc === NITRO_BOOST_ENCODINGS.a9_lab_unproductized
          ? 'A9 Lab nitro speed uses an unproductized 0.72×(final−stock) factor — absolute speed withheld'
          : 'Boost encoding not established — absolute speed withheld',
      }));
      continue;
    }
    let absoluteKmh = null;
    let boostOverGroundKmh = null;
    if (enc === NITRO_BOOST_ENCODINGS.additive_boost) {
      if (!finite(groundKmh)) {
        rows.push(Object.freeze({
          ...base,
          availability: 'unavailable',
          note: 'Ground top speed unavailable — cannot apply additive boost',
        }));
        continue;
      }
      absoluteKmh = Math.round((groundKmh + boost) * 1000) / 1000;
      boostOverGroundKmh = boost;
    } else if (enc === NITRO_BOOST_ENCODINGS.absolute_speed) {
      absoluteKmh = boost;
      boostOverGroundKmh = finite(groundKmh)
        ? Math.round((absoluteKmh - groundKmh) * 1000) / 1000
        : null;
    } else {
      rows.push(Object.freeze({
        ...base,
        availability: 'reference_only',
        note: 'Unsupported encoding — absolute speed withheld',
      }));
      continue;
    }
    rows.push(Object.freeze({
      ...base,
      absoluteKmh,
      absoluteMph: kmhGroundToDisplayMph(absoluteKmh),
      boostOverGroundKmh,
      boostOverGroundMph: boostOverGroundKmh == null ? null : kmhGroundToDisplayMph(boostOverGroundKmh),
      availability: 'calculated',
      note: enc === NITRO_BOOST_ENCODINGS.additive_boost
        ? 'V_mode = V_ground + topSpeedBoost (ASEC additive)'
        : 'topSpeedBoost treated as absolute speed (provider-established)',
    }));
  }
  return Object.freeze(rows);
}

function mphRow(kmh) {
  if (!finite(kmh)) return null;
  return Object.freeze({kmh, mph: kmhGroundToDisplayMph(kmh)});
}

/**
 * Gold-max vs tuned nitro mode comparison for one mode key.
 */
function nitroModeComparison(mode, goldModes, tunedModes) {
  const gold = goldModes.find((row) => row.mode === mode) || null;
  const tuned = tunedModes.find((row) => row.mode === mode) || null;
  const goldAbs = gold?.availability === 'calculated' ? gold.absoluteKmh : null;
  const tunedAbs = tuned?.availability === 'calculated' ? tuned.absoluteKmh : null;
  return Object.freeze({
    mode,
    label: NITRO_MODE_LABELS[mode],
    goldMax: gold,
    tuned,
    evoDeltaKmh: sub(tunedAbs, goldAbs),
    evoDeltaMph: (() => {
      const d = sub(tunedAbs, goldAbs);
      return d == null ? null : kmhGroundToDisplayMph(d);
    })(),
  });
}

/**
 * First-class speed & aerodynamics block for Details / Compare / Export.
 */
export function buildSpeedBreakdown({
  baseline = null,
  tuned = null,
  baselineStats = null,
  tunedStats = null,
  encoding = NITRO_BOOST_ENCODINGS.unknown,
} = {}) {
  const groundBase = finite(baseline?.topSpeed) ? baseline.topSpeed : null;
  const groundTuned = finite(tuned?.topSpeed) ? tuned.topSpeed : null;
  const airBase = finite(baseline?.topSpeedAir) ? baseline.topSpeedAir : null;
  const airTuned = finite(tuned?.topSpeedAir) ? tuned.topSpeedAir : null;
  const realBase = finite(baseline?.realAir) ? baseline.realAir : null;
  const realTuned = finite(tuned?.realAir) ? tuned.realAir : null;

  const goldModes = deriveNitroModeSpeeds({
    groundKmh: groundBase,
    nitroStats: baselineStats?.nitro ?? null,
    encoding,
  });
  // Tuned path never falls back to gold-max ground/nitro — unknown ≠ gold-max.
  const tunedModes = deriveNitroModeSpeeds({
    groundKmh: groundTuned,
    nitroStats: tunedStats?.nitro ?? null,
    encoding,
  });
  const nitroModes = Object.freeze(
    NITRO_MODES.map((mode) => nitroModeComparison(mode, goldModes, tunedModes)),
  );

  const asecRealAir = encoding === NITRO_BOOST_ENCODINGS.additive_boost;
  const realAirAvailability = (() => {
    if (!finite(realTuned) && !finite(realBase)) return 'unavailable';
    if (asecRealAir) return 'calculated';
    if (encoding === NITRO_BOOST_ENCODINGS.a9_lab_unproductized) return 'reference_only';
    return 'unavailable';
  })();

  return Object.freeze({
    groundTopSpeed: Object.freeze({
      key: 'ground_top_speed',
      label: 'Ground top speed',
      goldMax: mphRow(groundBase),
      tuned: mphRow(groundTuned),
      evoDeltaKmh: sub(groundTuned, groundBase),
      evoDeltaMph: (() => {
        const d = sub(groundTuned, groundBase);
        return d == null ? null : kmhGroundToDisplayMph(d);
      })(),
      availability: finite(groundTuned) || finite(groundBase) ? 'calculated' : 'unavailable',
    }),
    maximumAirSpeed: Object.freeze({
      key: 'maximum_air_speed',
      label: 'Maximum air speed',
      goldMax: mphRow(airBase),
      tuned: mphRow(airTuned),
      evoDeltaKmh: sub(airTuned, airBase),
      evoDeltaMph: (() => {
        const d = sub(airTuned, airBase);
        return d == null ? null : kmhGroundToDisplayMph(d);
      })(),
      availability: finite(airTuned) || finite(airBase) ? 'calculated' : 'unavailable',
      note: 'Catalog topSpeed.air leaf — distinct from corrected real air',
    }),
    correctedRealAir: Object.freeze({
      key: 'corrected_real_air',
      label: 'Corrected real air speed',
      // Absolute MPH only on the established ASEC path; A9 retains reference annotation.
      goldMax: asecRealAir ? mphRow(realBase) : null,
      tuned: asecRealAir ? mphRow(realTuned) : null,
      evoDeltaKmh: asecRealAir ? sub(realTuned, realBase) : null,
      evoDeltaMph: (() => {
        if (!asecRealAir) return null;
        const d = sub(realTuned, realBase);
        return d == null ? null : kmhGroundToDisplayMph(d);
      })(),
      availability: realAirAvailability,
      note: asecRealAir
        ? 'ASEC correctedRealAirKmH viewer formula when inputs present'
        : (encoding === NITRO_BOOST_ENCODINGS.a9_lab_unproductized
          ? 'Corrected real air absolute withheld on A9 Lab path — formula not productized for this provider'
          : 'Corrected real air unavailable without established formula inputs'),
      referenceKmh: !asecRealAir && (finite(realBase) || finite(realTuned))
        ? Object.freeze({goldMax: finite(realBase) ? realBase : null, tuned: finite(realTuned) ? realTuned : null})
        : null,
    }),
    nitroModes,
    encoding,
  });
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
  encoding = NITRO_BOOST_ENCODINGS.unknown,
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

  const speedBreakdown = buildSpeedBreakdown({
    baseline,
    tuned,
    baselineStats,
    tunedStats,
    encoding,
  });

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
            ? 'nested nitro retained; absolute speed depends on encoding'
            : 'unsupported or skipped effect'
      ),
      status: kind === 'nested_nitro' ? 'reference_only' : 'unavailable',
    }));
  }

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
    speedBreakdown,
    referenceOnly: Object.freeze(referenceOnly),
    unavailable: Object.freeze(unavailable),
  });
}
