import test from 'node:test';
import assert from 'node:assert/strict';
import {correctedRealAirKmH, evaluateEvo, selectArchetype} from './evaluate.js';

const SHELBY_ARCHETYPES = [
  {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
  {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
  {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
  {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
];

const STOCK_COEFF = [0.000127528, 0.0473841, 10.23247];
const LIGHT_COEFF = [0.000230547, 0.0456411, 9.92983];
const HEAVY_COEFF = [0.000270997, 0.0420033, 9.34173];

function nitro(boost = 13.1) {
  const mode = {accelBoost: 390, topSpeedBoost: boost, time: 5.56};
  return {
    basic: 52.93,
    nitro: {...mode, accelBoost: 390, time: 5.56},
    explosive: {accelBoost: 2305, topSpeedBoost: boost, time: 2.78},
    perfect: {accelBoost: 1255, topSpeedBoost: boost, time: 3.71},
    shock: {accelBoost: 7305, topSpeedBoost: boost, time: 2.09},
  };
}

function shelbyCatalog() {
  return {
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: nitro(),
    },
    archetypes: SHELBY_ARCHETYPES,
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', effects: {}},
        {id: 'engine_light', type: 'light', effects: {weight: -75, rank: 50, 'topSpeed.ground': 0.9, 'topSpeed.air': 0.93}},
        {id: 'engine_overload', type: 'overload', effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27}},
      ],
      drivetrain: [
        {id: 'drivetrain_stock', type: 'stock', effects: {speedCoeff: STOCK_COEFF, accelTable: [[50, 70], [250, 11.75]]}},
        {id: 'drivetrain_light', type: 'light', effects: {weight: -45, rank: 50, 'accel.ground': 1.5, 'topSpeed.time': -0.3, speedCoeff: LIGHT_COEFF}},
        {id: 'drivetrain_overload1', type: 'overload', effects: {weight: 105, rank: 150, 'accel.ground': 4.5, 'topSpeed.time': -0.87, speedCoeff: HEAVY_COEFF}},
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', effects: {}},
        {id: 'nitroSys_light1', type: 'light', effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3}},
      ],
      nitroGainSys: [
        {id: 'nitroGainSys_stock', type: 'stock', effects: {}},
      ],
      specialPack: [
        {id: 'specialPack_stock', type: 'stock', effects: {}},
        {id: 'specialPack_normal1', type: 'normal', effects: {weight: 45, rank: 100, 'topSpeed.air': 10.88, realAirBuff: 1.02}},
        {id: 'specialPack_normal2', type: 'normal', effects: {weight: 45, rank: 100, 'topSpeed.ground': 1.7, 'topSpeed.air': 1.72}},
      ],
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

function equip(overrides) {
  return {...STOCK, ...overrides};
}

function passesShelbyRegression(result) {
  return result.status === 'ok'
    && result.rank === 2698
    && result.handling === 51.97
    && result.archetype?.id === 'heavy'
    && result.weight === 1886;
}

test('selectArchetype uses inclusive bands and rejects gaps and overlaps', () => {
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 1541).archetype.id, 'light');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 1542).archetype.id, 'normal');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 1781).archetype.id, 'normal');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 1782).archetype.id, 'heavy');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 2051).archetype.id, 'heavy');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 2052).archetype.id, 'overload');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 1390).status, 'out_of_range');
  assert.equal(selectArchetype(SHELBY_ARCHETYPES, 2232).status, 'out_of_range');
  assert.equal(selectArchetype([
    {id: 'a', minWeight: 0, maxWeight: 10, handling: 1, rank: 1},
    {id: 'b', minWeight: 0, maxWeight: 10, handling: 2, rank: 2},
  ], 5).status, 'ambiguous_archetype');
});

test('stock Shelby is gold-max Normal with zero residual on the primary bars', () => {
  const result = evaluateEvo(shelbyCatalog(), STOCK);
  assert.equal(result.status, 'ok');
  assert.equal(result.archetype.id, 'normal');
  assert.equal(result.rank, 2548);
  assert.equal(result.weight, 1661);
  assert.equal(result.handling, 58.97);
  assert.equal(result.acceleration, 75.06);
  assert.equal(result.topSpeed, 299.9);
  assert.equal(result.nitro, 52.93);
  assert.equal(result.naive.rank, 2548);
  assert.deepEqual(result.drivetrainCurve.speedCoeff, STOCK_COEFF);
});

test('single components stay on the recorded Normal band, including the 1781 Normal edge', () => {
  const titanium = evaluateEvo(shelbyCatalog(), equip({engine: 'engine_light'}));
  assert.equal(titanium.rank, 2598);
  assert.equal(titanium.weight, 1586);
  assert.equal(titanium.archetype.id, 'normal');
  assert.equal(titanium.topSpeed, 300.8);
  assert.equal(titanium.topSpeedAir, 387.93);
  assert.equal(titanium.handling, 58.97);

  const castIron = evaluateEvo(shelbyCatalog(), equip({engine: 'engine_overload'}));
  assert.equal(castIron.rank, 2748);
  assert.equal(castIron.weight, 1781);
  assert.equal(castIron.archetype.id, 'normal');
  assert.equal(castIron.handling, 58.97);
  assert.equal(castIron.topSpeed, 303.2);

  const nitroLight = evaluateEvo(shelbyCatalog(), equip({nitroSys: 'nitroSys_light1'}));
  assert.equal(nitroLight.rank, 2598);
  assert.equal(nitroLight.weight, 1616);
  assert.equal(nitroLight.nitro, 55.68);
  assert.equal(nitroLight.archetype.id, 'normal');
});

test('Cast Iron + Heavyweight DT is Heavy 2698 / 51.97 and the naïve sum fails', () => {
  const result = evaluateEvo(shelbyCatalog(), equip({
    engine: 'engine_overload',
    drivetrain: 'drivetrain_overload1',
  }));
  assert.equal(passesShelbyRegression(result), true);
  assert.equal(result.acceleration, 79.56);
  assert.equal(result.topSpeed, 303.2);
  assert.equal(result.partRankSum, 350);
  assert.equal(result.archetype.rank, -200);
  assert.equal(result.archetype.handling, -7);
  assert.equal(result.naive.rank, 2898);
  assert.equal(result.naive.handling, 58.97);
  assert.equal(passesShelbyRegression({...result, rank: result.naive.rank, handling: result.naive.handling}), false);
  assert.deepEqual(result.drivetrainCurve.speedCoeff, HEAVY_COEFF);
  const summedCoeff = STOCK_COEFF.map((value, index) => value + HEAVY_COEFF[index]);
  assert.notDeepEqual(result.drivetrainCurve.speedCoeff, summedCoeff);
  assert.equal(result.topSpeedTime, 9.36);
});

test('crossing 1781 into Heavy drops rank when a +100 part is added', () => {
  const castIron = evaluateEvo(shelbyCatalog(), equip({engine: 'engine_overload'}));
  const crossed = evaluateEvo(shelbyCatalog(), equip({
    engine: 'engine_overload',
    specialPack: 'specialPack_normal2',
  }));
  assert.equal(castIron.archetype.id, 'normal');
  assert.equal(castIron.rank, 2748);
  assert.equal(crossed.weight, 1826);
  assert.equal(crossed.archetype.id, 'heavy');
  assert.equal(crossed.rank, 2648);
  assert.equal(crossed.handling, 51.97);
  assert.equal(crossed.topSpeed, 304.9);
  assert.equal(crossed.rank, castIron.rank - 100);
  assert.equal(crossed.naive.rank, castIron.rank + 100);
});

test('Titanium + Lightweight DT lands on the Light edge and adds the Light rank once', () => {
  const result = evaluateEvo(shelbyCatalog(), equip({
    engine: 'engine_light',
    drivetrain: 'drivetrain_light',
  }));
  assert.equal(result.weight, 1541);
  assert.equal(result.archetype.id, 'light');
  assert.equal(result.rank, 2848);
  assert.equal(result.handling, 65.97);
  assert.equal(result.acceleration, 76.56);
  assert.equal(result.naive.rank, 2648);
  assert.equal(result.naive.handling, 58.97);
  assert.deepEqual(result.drivetrainCurve.speedCoeff, LIGHT_COEFF);
});

test('corrected air speed follows the viewer piecewise formula', () => {
  const stock = evaluateEvo(shelbyCatalog(), STOCK);
  assert.equal(stock.realAir, 400.32);
  assert.equal(stock.realAirBuff, 1);
  assert.equal(Math.round((stock.realAir - 400) * 100) / 100, 0.32);

  const aero = evaluateEvo(shelbyCatalog(), equip({specialPack: 'specialPack_normal1'}));
  assert.equal(aero.realAirBuff, 1.02);
  assert.equal(aero.realAir, 411.03);
  assert.equal(aero.topSpeedAir, 397.88);
  assert.notEqual(aero.realAir, 408);
  assert.equal(aero.rank, 2648);
  assert.equal(aero.weight, 1706);
  assert.equal(aero.archetype.id, 'normal');

  const boosted = evaluateEvo(shelbyCatalog(), equip({nitroSys: 'nitroSys_light1'}));
  assert.equal(boosted.realAir, 403.06);
  assert.equal(Math.round(correctedRealAirKmH(299.9, nitro(), 1) * 100) / 100, stock.realAir);
});

test('missing selections and unknown ids withhold tuned rank', () => {
  const missingId = evaluateEvo(shelbyCatalog(), equip({engine: 'engine_nope', drivetrain: 'drivetrain_overload1'}));
  assert.equal(missingId.status, 'unknown');
  assert.equal(missingId.reason, 'missing_ref');
  assert.equal(missingId.rank, null);
  assert.equal(missingId.archetype, null);

  const missingSlot = evaluateEvo(shelbyCatalog(), {...STOCK, engine: null});
  assert.equal(missingSlot.status, 'unknown');
  assert.equal(missingSlot.reason, 'missing_selection');
  assert.equal(missingSlot.rank, null);

  const omitted = evaluateEvo(shelbyCatalog(), {drivetrain: 'drivetrain_overload1'});
  assert.equal(omitted.status, 'unknown');
  assert.equal(omitted.missing.some((item) => item.category === 'engine' && item.reason === 'missing_selection'), true);

  const index = evaluateEvo(shelbyCatalog(), equip({engine: 3}));
  assert.equal(index.status, 'unknown');
  assert.equal(index.reason, 'missing_selection');
});

test('weight outside every band stays unknown unless the Lab fallback is requested', () => {
  const catalog = shelbyCatalog();
  catalog.stock.weight = 1000;
  catalog.archetypes = [{id: 'heavy', minWeight: 5000, maxWeight: 6000, handling: -7, rank: -200}];
  const strict = evaluateEvo(catalog, STOCK);
  assert.equal(strict.status, 'out_of_range');
  assert.equal(strict.rank, null);
  assert.equal(strict.naive.rank, 2548);
  const lab = evaluateEvo(catalog, STOCK, {outOfRange: 'lab'});
  assert.equal(lab.status, 'ok');
  assert.equal(lab.labFallback, true);
  assert.equal(lab.archetype.id, 'normal');
  assert.equal(lab.rank, 2548);
  assert.equal(lab.handling, 58.97);
});

test('P1 max-handling adds tire handling and the Light archetype once', () => {
  const catalog = {
    stock: {
      weight: 1395,
      rank: 3602,
      topSpeed: {ground: 364.6, air: 400, realAir: 400, time: 10},
      accel: {ground: 83.64, air: 1},
      handling: {main: 47.53, steer: 40},
      nitro: {
        basic: 62.89,
        nitro: {topSpeedBoost: 10},
        explosive: {topSpeedBoost: 10},
        perfect: {topSpeedBoost: 10},
        shock: {topSpeedBoost: 10},
      },
    },
    archetypes: [
      {id: 'light', minWeight: 1050, maxWeight: 1365, handling: 4, rank: 150},
      {id: 'normal', minWeight: 1366, maxWeight: 1575, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1576, maxWeight: 1845, handling: -4, rank: -150},
      {id: 'overload', minWeight: 1846, maxWeight: 1935, handling: -6.5, rank: -250},
    ],
    parts: {
      engine: [{id: 'engine_stock', type: 'stock', effects: {}}],
      drivetrain: [{id: 'drivetrain_light', type: 'light', effects: {weight: -60, rank: 50, 'accel.ground': 1.5}}],
      nitroSys: [{id: 'nitroSys_light1', type: 'light', effects: {weight: -60, rank: 50, 'nitro.basic': 1.5}}],
      nitroGainSys: [{id: 'nitroGainSys_light1', type: 'light', effects: {weight: -60, rank: 50, 'nitro.basic': 1.5}}],
      specialPack: [{id: 'specialPack_overload2', type: 'overload', effects: {weight: 135, rank: 150, 'handling.main': 4, 'handling.steer': -15}}],
    },
  };
  const result = evaluateEvo(catalog, {
    engine: 'engine_stock',
    drivetrain: 'drivetrain_light',
    nitroSys: 'nitroSys_light1',
    nitroGainSys: 'nitroGainSys_light1',
    specialPack: 'specialPack_overload2',
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.weight, 1350);
  assert.equal(result.archetype.id, 'light');
  assert.equal(result.rank, 4052);
  assert.equal(result.handling, 55.53);
  assert.equal(result.partHandlingSum, 4);
  assert.equal(result.naive.handling, 51.53);
  assert.equal(result.naive.rank, 3902);
  assert.equal(result.acceleration, 85.14);
  assert.equal(result.nitro, 65.89);
  assert.equal(result.topSpeed, 364.6);
  assert.equal(result.handlingSteer, 25);
});
