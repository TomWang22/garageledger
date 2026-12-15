/**
 * Standard provider guidance must not require EVO catalog eligibility.
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {performanceGuidance} from '../src/resolved-performance.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function upgradeCosts(maxStars) {
  return METRICS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= maxStars; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
      rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
      rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
    }
    rows.push({metric, kind: 'epic', slot: 1, required_stars: maxStars, credits: 5000});
    return rows;
  });
}

function ref(carId, {
  maxStars = 6,
  max = {rank: 5000, top_speed_mph: 336.16181500039767, acceleration: 83.36, handling: 61.28, nitro: 33.34},
  stock = {rank: 4000, top_speed_mph: 300.7, acceleration: 74.8, handling: 50.1, nitro: 25.5},
} = {}) {
  return {
    car_id: carId,
    class: 'S',
    max_stars: maxStars,
    stock_stats: stock,
    max_stats: max,
    raw: {
      max_stars: maxStars,
      stock_stats: stock,
      max_stats: max,
      upgrade_costs_complete: true,
      upgrade_costs: upgradeCosts(maxStars),
      star_profiles: {
        [maxStars]: {
          stage: maxStars,
          common: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          rare: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: max,
        },
      },
    },
  };
}

function goldParts(reference) {
  return maxPartsFromReference(reference);
}

function zeros() {
  return Object.fromEntries(
    METRICS.map((m) => [m, {stage: 0, common: 0, rare: 0, epic: 0}]),
  );
}

test('Standard gold-max Jesko Absolut gets ASEC and A9Garage primary guidance without EVO row', () => {
  const carId = 'koenigsegg-jesko-absolut';
  const asecRef = ref(carId);
  const a9Ref = ref(carId);
  const catalog = {[carId]: asecRef};
  const catalogViews = {asec: {[carId]: asecRef}, a9: {[carId]: a9Ref}};
  const car = {
    raw: {carId, car: 'Koenigsegg Jesko Absolut', star: 6, evo: false},
    maxStars: 6,
    parts: goldParts(asecRef),
    class: 'S',
  };
  const guidance = performanceGuidance(car, catalog, {catalogViews});
  assert.ok(guidance.asec);
  assert.ok(guidance.a9garage);
  assert.equal(guidance.asec.referencePackage, 'gold-max');
  assert.equal(guidance.a9garage.referencePackage, 'gold-max');
  assert.equal(guidance.asec.values.ground_top_speed, 336.16181500039767);
  assert.equal(guidance.a9garage.values.ground_acceleration, 83.36);
  assert.equal(guidance.asec.values.rank, 5000);
  assert.equal(guidance.asec.values.maximum_air_speed, undefined);
  assert.equal(guidance.asec.unavailable?.maximum_air_speed, 'No retained Standard air/nitro-mode reference for this vehicle');
});

test('Standard stock car offers stock package primary guidance only', () => {
  const carId = 'rimac-nevera';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const catalogViews = {asec: {[carId]: reference}, a9: {[carId]: reference}};
  const car = {
    raw: {carId, car: 'Rimac Nevera', star: 1, evo: false},
    maxStars: 6,
    parts: zeros(),
    class: 'S',
  };
  const guidance = performanceGuidance(car, catalog, {catalogViews});
  assert.equal(guidance.asec.referencePackage, 'stock');
  assert.equal(guidance.asec.values.ground_top_speed, 300.7);
  assert.notEqual(guidance.asec.values.ground_top_speed, 336.16181500039767);
});

test('Standard stock primary chips stay stock even when an EVO reference row loads', async () => {
  const {setEvoReferenceIndex} = await import('../src/evo-reference-index.js');
  const {clearSavedBuildResolutionCache} = await import('../src/saved-build-resolution.js');
  const {
    buildEvoReferenceDocument,
    normalizeA9EvoDocument,
  } = await import('../src/evo-reference.js');
  const {
    SHELBY_ID,
    shelbyCar,
    shelbyCatalog,
    shelbyRaw,
  } = await import('./helpers/evo-shelby-fixture.js');
  const doc = structuredClone(shelbyRaw());
  const a9 = normalizeA9EvoDocument(doc, {displayName: 'Ford Shelby GT350R', acquiredAt: 'fixture-t0'});
  const built = buildEvoReferenceDocument({a9Vehicles: [a9], acquiredAt: 'fixture-t0'});
  setEvoReferenceIndex({[SHELBY_ID]: built.vehicles[0]});
  clearSavedBuildResolutionCache();
  try {
    const car = shelbyCar({evoConfiguration: null, raw: {evo: false, carId: SHELBY_ID, car: 'Ford Shelby GT350R', star: 4}});
    car.parts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((m) => [m, {stage: 0, common: 0, rare: 0, epic: 0}]));
    const catalog = shelbyCatalog();
    const catalogViews = {asec: catalog, a9: catalog};
    const guidance = performanceGuidance(car, catalog, {catalogViews});
    assert.equal(guidance.a9garage?.referencePackage, 'stock');
    assert.ok(guidance.a9garage?.values?.ground_top_speed);
    // EVO gold-max tuned ground must not replace Standard stock primary.
    assert.notEqual(guidance.a9garage.values.ground_top_speed, 186.9);
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
});

test('partial Standard package does not enable gold-max primary chips as current-config guidance', () => {
  const carId = 'hennessey-venom-f5';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const catalogViews = {asec: {[carId]: reference}, a9: {[carId]: reference}};
  const car = {
    raw: {carId, car: 'Hennessey Venom F5', star: 5, evo: false},
    maxStars: 6,
    parts: {
      top_speed: {stage: 5, common: 3, rare: 2, epic: 0},
      acceleration: {stage: 5, common: 3, rare: 2, epic: 0},
      handling: {stage: 5, common: 3, rare: 2, epic: 0},
      nitro: {stage: 5, common: 3, rare: 2, epic: 0},
    },
    class: 'S',
  };
  const guidance = performanceGuidance(car, catalog, {catalogViews});
  assert.equal(guidance.asec?.values?.ground_top_speed, undefined);
  assert.match(guidance.asec?.reason || guidance.asec?.unavailable?.ground_top_speed || '', /partial/i);
});
