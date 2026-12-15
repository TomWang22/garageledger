/**
 * Priority F: extended EVO effects — calculated vs reference-only vs unavailable.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExtendedEffectsDisclosure,
  buildSpeedBreakdown,
  corePerformanceSnapshot,
  deriveNitroModeSpeeds,
  extendedDeltas,
  nestedNitroReference,
  NITRO_BOOST_ENCODINGS,
  nitroBoostEncodingForProvider,
} from '../src/evo-extended-effects.js';
import {
  evaluateProductionEvo,
  evaluateEvo,
} from '../src/evo-evaluate.js';
import {normalizeAsecEvoDocument} from '../src/evo-reference.js';

const ARCH = [
  {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
  {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
  {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
  {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
];

function nitro(boost = 13.1) {
  const mode = {accelBoost: 390, topSpeedBoost: boost, time: 5.56};
  return {
    basic: 52.93,
    nitro: {...mode},
    explosive: {accelBoost: 2305, topSpeedBoost: boost, time: 2.78},
    perfect: {accelBoost: 1255, topSpeedBoost: boost, time: 3.71},
    shock: {accelBoost: 7305, topSpeedBoost: boost, time: 2.09},
  };
}

function shelbyRaw() {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: nitro(),
    },
    archetypes: ARCH,
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload', type: 'overload', name: 'Cast Iron',
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {id: 'drivetrain_stock', type: 'stock', name: 'Standard', effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]}},
        {
          id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT',
          effects: {weight: 105, rank: 150, 'accel.ground': 4.5, speedCoeff: [0.000270997, 0.0420033, 9.34173]},
        },
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {
          id: 'nitroSys_light1', type: 'light', name: 'Nextspeed',
          effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3},
        },
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

const STOCK = {
  engine: 'engine_stock',
  drivetrain: 'drivetrain_stock',
  nitroSys: 'nitroSys_stock',
  nitroGainSys: 'nitroGainSys_stock',
  specialPack: 'specialPack_stock',
};

const CAST = {
  engine: 'engine_overload',
  drivetrain: 'drivetrain_overload1',
  nitroSys: 'nitroSys_stock',
  nitroGainSys: 'nitroGainSys_stock',
  specialPack: 'specialPack_stock',
};

const GOLD = {
  top_speed: {stage: 5, common: 5, rare: 5, epic: 2},
  acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
  handling: {stage: 5, common: 5, rare: 5, epic: 2},
  nitro: {stage: 5, common: 5, rare: 5, epic: 2},
};

test('core snapshot and deltas expose air / realAir alongside primary bars', () => {
  const catalog = {
    stock: shelbyRaw().stock,
    archetypes: ARCH,
    parts: Object.fromEntries(
      Object.entries(shelbyRaw().parts).map(([category, list]) => [
        category,
        list.map((part) => ({id: part.id, type: part.type, name: part.name, effects: part.effects})),
      ]),
    ),
  };
  const stock = evaluateEvo(catalog, STOCK);
  const tuned = evaluateEvo(catalog, CAST);
  assert.equal(stock.status, 'ok');
  assert.equal(tuned.status, 'ok');
  const base = corePerformanceSnapshot(stock);
  const next = corePerformanceSnapshot(tuned);
  assert.equal(base.topSpeedAir, 387);
  assert.ok(typeof base.realAir === 'number');
  assert.ok(next.topSpeedAir > base.topSpeedAir);
  const deltas = extendedDeltas(base, next);
  assert.ok(typeof deltas.topSpeed === 'number');
  assert.ok(typeof deltas.topSpeedAir === 'number');
  assert.ok(typeof deltas.realAir === 'number');
});

test('nested nitro reference rows retain catalog fields for audit', () => {
  const rows = nestedNitroReference(nitro(13.1));
  assert.equal(rows.length, 4);
  assert.equal(rows[0].semantics, 'reference_only_nested_nitro');
  assert.equal(rows[0].topSpeedBoost, 13.1);
  assert.equal(rows[0].label, 'Normal');
});

test('ASEC additive encoding: identical mode boosts yield identical absolute speeds', () => {
  const modes = deriveNitroModeSpeeds({
    groundKmh: 299.9,
    nitroStats: nitro(13.1),
    encoding: NITRO_BOOST_ENCODINGS.additive_boost,
  });
  assert.equal(modes.length, 4);
  for (const row of modes) {
    assert.equal(row.availability, 'calculated');
    assert.equal(row.absoluteKmh, 313);
    assert.equal(row.boostOverGroundKmh, 13.1);
  }
  assert.equal(modes[0].label, 'Normal');
  assert.equal(modes[1].label, 'Triple-tap');
  assert.equal(modes[2].label, 'Perfect');
  assert.equal(modes[3].label, 'Shockwave');
});

test('unknown boost withholds absolute speed as unavailable, not zero', () => {
  const modes = deriveNitroModeSpeeds({
    groundKmh: 299.9,
    nitroStats: {nitro: {accelBoost: 1, time: 1}},
    encoding: NITRO_BOOST_ENCODINGS.additive_boost,
  });
  assert.equal(modes[0].availability, 'unavailable');
  assert.equal(modes[0].absoluteKmh, null);
});

test('A9 Lab encoding stays reference-only until stock ground, tuned ground, and boost are all finite', () => {
  assert.equal(nitroBoostEncodingForProvider('a9garage'), NITRO_BOOST_ENCODINGS.a9_lab_unproductized);
  assert.equal(nitroBoostEncodingForProvider('asec'), NITRO_BOOST_ENCODINGS.additive_boost);
  const missingStock = deriveNitroModeSpeeds({
    groundKmh: 299.9,
    nitroStats: nitro(13.1),
    encoding: NITRO_BOOST_ENCODINGS.a9_lab_unproductized,
  });
  assert.equal(missingStock[0].availability, 'reference_only');
  assert.equal(missingStock[0].absoluteKmh, null);
  const missingGround = deriveNitroModeSpeeds({
    stockGroundKmh: 299.9,
    nitroStats: nitro(13.1),
    encoding: NITRO_BOOST_ENCODINGS.a9_lab_unproductized,
  });
  assert.equal(missingGround[0].availability, 'reference_only');
  assert.equal(missingGround[0].absoluteMph, null);
});

test('A9 Lab Shelby Cast Iron Normal matches the established 198 mph fixture', () => {
  // (303.2 + 13.1 + 0.72 × (303.2 − 299.9)) km/h → 198.0 mph
  const modes = deriveNitroModeSpeeds({
    groundKmh: 303.2,
    stockGroundKmh: 299.9,
    nitroStats: nitro(13.1),
    encoding: NITRO_BOOST_ENCODINGS.a9_lab_unproductized,
  });
  assert.equal(modes.length, 4);
  for (const row of modes) {
    assert.equal(row.availability, 'calculated');
    assert.equal(row.encoding, NITRO_BOOST_ENCODINGS.a9_lab_corrected);
    assert.equal(row.absoluteMph, 198);
    assert.equal(row.topSpeedBoost, 13.1);
    assert.match(row.note, /B_stored/);
  }
});

test('speed breakdown exposes distinct ground / air / realAir and nitro mode comparisons', () => {
  const breakdown = buildSpeedBreakdown({
    baseline: {topSpeed: 299.9, topSpeedAir: 387, realAir: 400},
    tuned: {topSpeed: 303.2, topSpeedAir: 390.27, realAir: 405},
    baselineStats: {nitro: nitro(13.1)},
    tunedStats: {nitro: nitro(15.4)},
    encoding: NITRO_BOOST_ENCODINGS.additive_boost,
  });
  assert.equal(breakdown.groundTopSpeed.tuned.kmh, 303.2);
  assert.equal(breakdown.maximumAirSpeed.goldMax.kmh, 387);
  assert.equal(breakdown.correctedRealAir.goldMax.kmh, 400);
  const normal = breakdown.nitroModes.find((row) => row.mode === 'nitro');
  assert.equal(normal.goldMax.absoluteKmh, 313);
  assert.equal(normal.tuned.absoluteKmh, 318.6);
  assert.ok(typeof normal.evoDeltaKmh === 'number');
});

test('speed breakdown does not substitute gold-max when tuned inputs are missing', () => {
  const breakdown = buildSpeedBreakdown({
    baseline: {topSpeed: 299.9, topSpeedAir: 387, realAir: 400},
    tuned: null,
    baselineStats: {nitro: nitro(13.1)},
    tunedStats: null,
    encoding: NITRO_BOOST_ENCODINGS.additive_boost,
  });
  const normal = breakdown.nitroModes.find((row) => row.mode === 'nitro');
  assert.equal(normal.goldMax.absoluteKmh, 313);
  assert.equal(normal.tuned.absoluteKmh, null);
  assert.equal(normal.tuned.availability, 'unavailable');
  assert.equal(normal.evoDeltaKmh, null);
  assert.equal(breakdown.groundTopSpeed.tuned, null);
});

test('corrected real air absolute is reference-only on A9 Lab encoding', () => {
  const breakdown = buildSpeedBreakdown({
    baseline: {topSpeed: 299.9, topSpeedAir: 387, realAir: 400},
    tuned: {topSpeed: 303.2, topSpeedAir: 390.27, realAir: 405},
    baselineStats: {nitro: nitro(13.1)},
    tunedStats: {nitro: nitro(15.4)},
    encoding: NITRO_BOOST_ENCODINGS.a9_lab_unproductized,
  });
  assert.equal(breakdown.correctedRealAir.availability, 'reference_only');
  assert.equal(breakdown.correctedRealAir.goldMax, null);
  assert.equal(breakdown.correctedRealAir.tuned, null);
  assert.equal(breakdown.correctedRealAir.referenceKmh.goldMax, 400);
  assert.equal(breakdown.encoding, 'a9_lab_corrected');
  const normal = breakdown.nitroModes.find((row) => row.mode === 'nitro');
  // Tuned boost is 15.4, so this is not the 13.1 Cast Iron fixture (that one is 198 mph).
  assert.equal(normal.tuned.availability, 'calculated');
  assert.equal(normal.tuned.absoluteMph, 199.4);
  assert.equal(normal.tuned.encoding, 'a9_lab_corrected');
  assert.equal(normal.goldMax.availability, 'calculated');
  assert.equal(normal.goldMax.absoluteMph, 194.5);
});

test('production evaluation attaches extended disclosure without inventing accel.air', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt: 'fixture-t0'});
  const result = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: GOLD,
    expectedGoldMaxParts: GOLD,
    equipped: CAST,
  });
  assert.equal(result.available, true);
  assert.ok(result.metrics.extended);
  const keys = result.metrics.extended.calculated.map((row) => row.key);
  assert.ok(keys.includes('topSpeed'));
  assert.ok(keys.includes('topSpeedAir'));
  assert.ok(keys.includes('realAir'));
  assert.ok(keys.includes('weight'));
  assert.ok(keys.includes('rank'));
  const unavailableKeys = result.metrics.extended.unavailable.map((row) => row.key);
  assert.ok(unavailableKeys.includes('accel.air'));
  assert.ok(result.metrics.extended.referenceOnly.length >= 1);
  assert.equal(result.metrics.extended.speedBreakdown.encoding, 'additive_boost');
  assert.equal(result.metrics.extended.speedBreakdown.groundTopSpeed.availability, 'calculated');
  assert.equal(result.metrics.extended.speedBreakdown.maximumAirSpeed.availability, 'calculated');
  assert.equal(result.metrics.extended.speedBreakdown.correctedRealAir.availability, 'calculated');
  const normal = result.metrics.extended.speedBreakdown.nitroModes.find((row) => row.mode === 'nitro');
  assert.equal(normal.tuned.availability, 'calculated');
  assert.ok(normal.tuned.absoluteKmh > result.tuned.topSpeed);
  // Primary Shelby cast-iron semantics preserved
  assert.equal(result.tuned.rank, 2698);
  assert.equal(result.tuned.handling, 51.97);
});

test('disclosure builder marks missing calculated leaves without fabricating values', () => {
  const disclosure = buildExtendedEffectsDisclosure({
    baseline: {rank: 100, topSpeed: 200, nitro: null},
    tuned: {rank: 110, topSpeed: 205, nitro: null},
    deltas: {rank: 10, topSpeed: 5, nitro: null},
    metricsUnsupported: [{key: 'nitro.nitro.topSpeedBoost', kind: 'nested_nitro'}],
  });
  assert.equal(disclosure.calculated.find((row) => row.key === 'rank').delta, 10);
  assert.equal(disclosure.calculated.find((row) => row.key === 'nitro'), undefined);
  assert.ok(disclosure.unavailable.some((row) => row.key === 'accel.air'));
  assert.ok(disclosure.unavailable.some((row) => row.key === 'nitro.nitro.topSpeedBoost'));
});
