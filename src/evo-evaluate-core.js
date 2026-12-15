/**
 * EVO primary-bar evaluation core (promoted from tools/evo-research).
 * Stage B: imported by src/evo-evaluate.js. Not wired into ConfigurationEditor,
 * Collection, Compare, or resolveSavedBuild until Stage C.
 *
 * Numeric effect leaves add onto the gold-max stock block.
 * Drivetrain curves replace. Exactly one archetype band then adds
 * its rank and handling once. Corrected air speed is a separate
 * piecewise display formula and does not feed rank.
 */

export const EVO_CATEGORIES = Object.freeze([
  'engine',
  'drivetrain',
  'nitroSys',
  'nitroGainSys',
  'specialPack',
]);

const CURVE_KEYS = ['speedCoeff', 'accelTable', 'accelCurve'];

// Rank and the four primary bars. A missing numeric base here fails closed.
// Other numeric leaves are side stats. Upstream rank math never reads them,
// so a missing or non-numeric base must not withhold the build.
const REQUIRED_LEAVES = new Set([
  'weight',
  'rank',
  'topSpeed.ground',
  'accel.ground',
  'handling.main',
  'nitro.basic',
]);

function round2(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function emptyOutcome(status, extra = {}) {
  return {
    status,
    reason: extra.reason ?? null,
    missing: extra.missing ?? [],
    weight: extra.weight ?? null,
    archetype: null,
    labFallback: false,
    rank: null,
    handling: null,
    handlingSteer: null,
    acceleration: null,
    topSpeed: null,
    topSpeedAir: null,
    topSpeedTime: null,
    nitro: null,
    realAir: null,
    realAirBuff: null,
    partRankSum: null,
    partHandlingSum: null,
    naive: null,
    drivetrainCurve: null,
    skipped: extra.skipped ?? [],
  };
}

function outOfRangeMode(mode) {
  switch (mode) {
    case undefined:
    case 'unknown':
      return 'unknown';
    case 'lab':
      return 'lab';
    default: {
      const unsupported = mode;
      throw new Error(`unsupported outOfRange mode: ${unsupported}`);
    }
  }
}

export function selectArchetype(archetypes, weight) {
  const matches = (archetypes ?? []).filter((band) => weight >= band.minWeight && weight <= band.maxWeight);
  if (matches.length === 1) return {status: 'ok', archetype: matches[0]};
  if (matches.length === 0) return {status: 'out_of_range', archetype: null};
  return {status: 'ambiguous_archetype', archetype: null, matches};
}

/**
 * ASEC viewer air-speed display. Ground km/h plus the largest nitro
 * top-speed boost is converted piecewise to internal units, multiplied
 * by realAirBuff, then converted back. Catalog stock.realAir is the
 * stored field this display overwrites.
 */
export function correctedRealAirKmH(groundKmh, nitro, buff = 1) {
  const boosts = ['nitro', 'explosive', 'perfect', 'shock'].map((mode) => nitro?.[mode]?.topSpeedBoost);
  if (boosts.some((value) => typeof value !== 'number')) return null;
  if (typeof groundKmh !== 'number' || typeof buff !== 'number') return null;
  let speed = groundKmh + Math.max(...boosts);
  let units = 0;
  if (speed > 600) units = 400;
  if (speed <= 600) units = speed - 200;
  if (speed <= 550) units = (speed + 360) / 2.6;
  if (speed <= 420) units = (speed + 135) / 1.85;
  if (speed <= 235) units = (speed + 35) / 1.35;
  if (speed <= 100) units = speed;
  units = (units + 1) * 1.19 * buff;
  if (units > 400) speed = 600;
  if (units <= 400) speed = units + 200;
  if (units <= 350) speed = units * 2.6 - 360;
  if (units <= 300) speed = units * 1.85 - 135;
  if (units <= 200) speed = units * 1.35 - 35;
  if (units <= 100) speed = units;
  return speed;
}

function addLeaf(root, path, delta) {
  const keys = path.split('.');
  const leaf = keys.pop();
  let cursor = root;
  for (const key of keys) {
    if (cursor?.[key] == null || typeof cursor[key] !== 'object' || Array.isArray(cursor[key])) return false;
    cursor = cursor[key];
  }
  if (cursor == null || typeof cursor[leaf] !== 'number') return false;
  cursor[leaf] += delta;
  return true;
}

function curveFrom(part) {
  const effects = part?.effects ?? {};
  const curve = {};
  for (const key of CURVE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(effects, key)) curve[key] = clone(effects[key]);
  }
  return curve;
}

function resolveEquipped(catalog, equipped) {
  const missing = [];
  const parts = {};
  const selection = equipped && typeof equipped === 'object' ? equipped : {};
  for (const category of EVO_CATEGORIES) {
    const list = catalog.parts?.[category];
    if (!Array.isArray(list)) return {error: emptyOutcome('invalid_catalog', {reason: `missing parts.${category}`})};
    const id = selection[category];
    if (typeof id !== 'string' || id.length === 0) {
      missing.push({category, id: id ?? null, reason: 'missing_selection'});
      continue;
    }
    const part = list.find((candidate) => candidate.id === id);
    if (!part) {
      missing.push({category, id, reason: 'missing_ref'});
      continue;
    }
    parts[category] = part;
  }
  if (missing.length > 0) {
    const reason = missing.some((item) => item.reason === 'missing_selection') ? 'missing_selection' : 'missing_ref';
    return {error: emptyOutcome('unknown', {reason, missing})};
  }
  return {parts};
}

export function evaluateEvo(catalog, equipped, options = {}) {
  const mode = outOfRangeMode(options.outOfRange);
  if (!catalog?.stock || !Array.isArray(catalog.archetypes)) {
    return emptyOutcome('invalid_catalog', {reason: 'stock and archetypes are required'});
  }
  const resolved = resolveEquipped(catalog, equipped);
  if (resolved.error) return resolved.error;

  const stats = clone(catalog.stock);
  let partRankSum = 0;
  let partHandlingSum = 0;
  const skipped = [];
  for (const part of Object.values(resolved.parts)) {
    for (const [key, value] of Object.entries(part.effects ?? {})) {
      if (key === 'realAirBuff' || CURVE_KEYS.includes(key)) continue;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return emptyOutcome('unsupported_effect', {reason: `${part.id} ${key}`});
      }
      if (key === 'rank') partRankSum += value;
      if (key === 'handling.main') partHandlingSum += value;
      if (!addLeaf(stats, key, value)) {
        if (REQUIRED_LEAVES.has(key)) {
          return emptyOutcome('unsupported_effect', {reason: `no numeric base for ${key}`});
        }
        skipped.push({partId: part.id, key, reason: 'no numeric base'});
      }
    }
  }

  const weight = stats.weight;
  const selected = selectArchetype(catalog.archetypes, weight);
  const naive = {
    rank: catalog.stock.rank + partRankSum,
    handling: round2(catalog.stock.handling.main + partHandlingSum),
  };
  let archetype = selected.archetype;
  let labFallback = false;
  if (selected.status === 'ambiguous_archetype') {
    return {
      ...emptyOutcome('ambiguous_archetype', {weight, skipped}),
      partRankSum,
      partHandlingSum,
      naive,
      drivetrainCurve: curveFrom(resolved.parts.drivetrain),
    };
  }
  if (selected.status === 'out_of_range') {
    if (mode === 'unknown') {
      return {
        ...emptyOutcome('out_of_range', {weight, skipped}),
        partRankSum,
        partHandlingSum,
        naive,
        drivetrainCurve: curveFrom(resolved.parts.drivetrain),
      };
    }
    archetype = {id: 'normal', minWeight: null, maxWeight: null, handling: 0, rank: 0};
    labFallback = true;
  }

  stats.rank += archetype.rank;
  stats.handling.main += archetype.handling;
  const realAirBuff = typeof resolved.parts.specialPack.effects?.realAirBuff === 'number'
    ? resolved.parts.specialPack.effects.realAirBuff
    : 1;
  const realAirRaw = correctedRealAirKmH(stats.topSpeed?.ground, stats.nitro, realAirBuff);
  if (realAirRaw != null && stats.topSpeed) stats.topSpeed.realAir = realAirRaw;

  return {
    status: 'ok',
    reason: null,
    missing: [],
    weight,
    archetype: {
      id: archetype.id,
      minWeight: archetype.minWeight,
      maxWeight: archetype.maxWeight,
      handling: archetype.handling,
      rank: archetype.rank,
    },
    labFallback,
    rank: stats.rank,
    handling: round2(stats.handling.main),
    handlingSteer: round2(stats.handling.steer),
    acceleration: round2(stats.accel.ground),
    topSpeed: round2(stats.topSpeed.ground),
    topSpeedAir: round2(stats.topSpeed.air),
    topSpeedTime: round2(stats.topSpeed.time),
    nitro: round2(stats.nitro.basic),
    realAir: realAirRaw == null ? null : round2(realAirRaw),
    realAirBuff,
    partRankSum,
    partHandlingSum,
    naive,
    drivetrainCurve: curveFrom(resolved.parts.drivetrain),
    skipped,
    // Unrounded combined tree (stock + every numeric leaf + archetype). Side
    // leaves here are raw sums; provider semantics decide whether they mean anything.
    stats,
    equippedParts: resolved.parts,
  };
}
