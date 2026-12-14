/**
 * PR #58 derive-at-read saved-build resolver.
 * Sanitized Kimera fixture only — no tw5126 / Postgres mutation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolveCompareSide} from '../src/compare-modes.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {
  catalogFingerprint,
  clearSavedBuildResolutionCache,
  configurationFingerprint,
  resolveSavedBuild,
} from '../src/saved-build-resolution.js';
import {normalizeAsecEvoDocument} from '../src/evo-reference.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setReferenceSelection,
} from '../src/evo-configuration.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS_2021 = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const REGULAR = {stage: 12, common: 8, rare: 4};

function reference() {
  return structuredClone(FIXTURE.catalog_reference);
}

function parts(epics) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: REGULAR.stage,
    common: REGULAR.common,
    rare: REGULAR.rare,
    epic: epics[attribute],
  }]));
}

function kimeraCar(epics, extras = {}) {
  return {
    revision: extras.revision ?? 1,
    raw: {
      carId: 'kimera-evo37',
      car: 'Kimera EVO37',
      star: 5,
      upgStar: 5,
      manualRank: 3064,
      evo: extras.evo === true,
      oc: extras.oc === true,
      ...(extras.raw || {}),
    },
    parts: parts(epics),
    maxStars: 5,
    ...extras.car,
  };
}

test('Kimera 2/0/2/1 estimates on: rank 3064 and supported stats', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021), catalog, {estimateEnabled: true});
  assert.equal(result.ok, true);
  assert.equal(result.rank?.value, 3064);
  assert.equal(result.rank?.basis, 'saved_build_calculated');
  assert.equal(result.rank?.rankValidated, false);
  assert.equal(Number(result.metrics.top_speed_mph.value.toFixed(1)), 185);
  assert.equal(result.metrics.top_speed_mph.estimated, false);
  assert.equal(result.metrics.acceleration.value, 80.18);
  assert.equal(result.metrics.handling.value, 78.18);
  assert.equal(result.metrics.nitro.value, 56.41);
  assert.equal(result.metrics.nitro.estimated, true);
  assert.equal(result.metrics.nitro.basis, 'saved_build_estimated');
  assert.equal(result.remaining?.credits, 540_000);
  assert.equal(result.remaining?.parts?.epic, 3);
  assert.ok(result.fingerprints.configuration);
  assert.ok(result.fingerprints.catalog);
});

test('Kimera +1 accel EIP: 3081 / 80.58 estimated / 360k', () => {
  const catalog = {'kimera-evo37': reference()};
  const next = {...EPICS_2021, acceleration: 1};
  const result = resolveSavedBuild(kimeraCar(next), catalog, {estimateEnabled: true});
  assert.equal(result.rank?.value, 3081);
  assert.equal(Number(result.metrics.acceleration.value.toFixed(2)), 80.58);
  assert.equal(result.metrics.acceleration.estimated, true);
  assert.equal(result.remaining?.credits, 360_000);
  assert.equal(result.remaining?.parts?.epic, 2);
});

test('estimates off: nitro unsupported while endpoints remain', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021), catalog, {estimateEnabled: false});
  assert.equal(result.metrics.top_speed_mph.value != null, true);
  assert.equal(result.metrics.nitro.value, null);
  assert.equal(result.metrics.nitro.basis, 'unavailable');
  assert.equal(result.rank?.value, 3064);
});

test('historical raw.evo alone no longer blocks Standard saved-build path', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021, {evo: true}), catalog, {estimateEnabled: true});
  assert.equal(result.unsupportedReasons.includes('modifier_configuration'), false);
  assert.equal(result.ok, true);
});

test('active EVO Tuned stays gated for cross-workspace callers without allowEvoProduction', () => {
  const catalog = {'kimera-evo37': reference()};
  const car = kimeraCar(EPICS_2021, {evo: true});
  car.evo_configuration = {
    schema: 'garageledger-evo-configuration-1',
    car_id: 'kimera-evo37',
    active_mode: 'evo',
    equipped: {
      engine: 'engine_stock',
      drivetrain: 'drivetrain_stock',
      nitroSys: 'nitroSys_stock',
      nitroGainSys: 'nitroGainSys_stock',
      specialPack: 'specialPack_stock',
    },
    reference_selection: {provider: 'asec', mode: 'asec_only', car_id: 'kimera-evo37'},
    incomplete: false,
  };
  const gated = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(gated.ok, false);
  assert.ok(gated.unsupportedReasons.includes('evo_cross_workspace_gated'));
});

test('resolveSavedBuild Shelby Cast Iron + Heavyweight DT via allowEvoProduction', () => {
  const nitroMode = {accelBoost: 390, topSpeedBoost: 13.1, time: 5.56};
  const shelbyRaw = {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: {
        basic: 52.93,
        nitro: {...nitroMode},
        explosive: {accelBoost: 2305, topSpeedBoost: 13.1, time: 2.78},
        perfect: {accelBoost: 1255, topSpeedBoost: 13.1, time: 3.71},
        shock: {accelBoost: 7305, topSpeedBoost: 13.1, time: 2.09},
      },
    },
    archetypes: [
      {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
      {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
      {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload', type: 'overload', name: 'Cast Iron',
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {
          id: 'drivetrain_stock', type: 'stock', name: 'Standard',
          effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]},
        },
        {
          id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT',
          effects: {
            weight: 105, rank: 150, 'accel.ground': 4.5,
            speedCoeff: [0.000270997, 0.0420033, 9.34173],
          },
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
  const bundle = normalizeAsecEvoDocument(shelbyRaw, {asecId: 21, acquiredAt: 't0'});
  const gold = {
    top_speed: {stage: 5, common: 5, rare: 5, epic: 2},
    acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
    handling: {stage: 5, common: 5, rare: 5, epic: 2},
    nitro: {stage: 5, common: 5, rare: 5, epic: 2},
  };
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r', catalogCapability: true});
  config = setReferenceSelection(config, {
    provider: 'asec', mode: 'asec_only', car_id: 'ford-shelby-gt350r', version: 't0',
  });
  config = setActiveMode(config, 'evo');
  for (const [category, id] of Object.entries({
    engine: 'engine_overload',
    drivetrain: 'drivetrain_overload1',
    nitroSys: 'nitroSys_stock',
    nitroGainSys: 'nitroGainSys_stock',
    specialPack: 'specialPack_stock',
  })) {
    config = setEquipped(config, category, id);
  }
  const car = {
    revision: 1,
    raw: {carId: 'ford-shelby-gt350r', car: 'Ford Shelby GT350R', star: 5, upgStar: 5, evo: true},
    parts: gold,
    evo_configuration: config,
  };
  const catalog = {'ford-shelby-gt350r': {carId: 'ford-shelby-gt350r', max_stars: 5}};
  const gated = resolveSavedBuild(car, catalog, {allowEvoProduction: false, evoReferenceBundle: bundle, expectedGoldMaxParts: gold});
  assert.ok(gated.unsupportedReasons.includes('evo_cross_workspace_gated'));

  const result = resolveSavedBuild(car, catalog, {
    allowEvoProduction: true,
    evoReferenceBundle: bundle,
    expectedGoldMaxParts: gold,
  });
  assert.equal(result.ok, true);
  assert.equal(result.rank?.value, 2698);
  assert.equal(result.rank?.basis, 'saved_build_evo_calculated');
  assert.equal(result.evo?.tuned?.archetype?.id, 'heavy');
  assert.equal(result.evo?.tuned?.handling, 51.97);
  assert.notEqual(result.rank?.value, 2898);
  assert.notEqual(result.evo?.tuned?.handling, 58.97);
  assert.equal(result.rankValidated, false);
});

test('OC modifier remains unsupported', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021, {oc: true}), catalog, {estimateEnabled: true});
  assert.equal(result.ok, false);
  assert.ok(result.unsupportedReasons.includes('modifier_configuration'));
});

test('incomplete parts: missing metric does not invent values', () => {
  const catalog = {'kimera-evo37': reference()};
  const car = kimeraCar(EPICS_2021);
  car.parts.acceleration = {stage: null, common: null, rare: null, epic: null};
  const result = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(result.metrics.acceleration.value, null);
});

test('fingerprints change when parts or catalog release change', () => {
  const ref = reference();
  const catalog = {'kimera-evo37': ref};
  const a = configurationFingerprint(kimeraCar(EPICS_2021));
  const b = configurationFingerprint(kimeraCar({...EPICS_2021, acceleration: 1}));
  assert.notEqual(a, b);
  const c1 = catalogFingerprint(ref);
  ref.release_id = 'changed-release';
  assert.notEqual(c1, catalogFingerprint(ref));
});

test('same resolve result object can be reused (identity cache by fingerprint)', () => {
  const catalog = {'kimera-evo37': reference()};
  const car = kimeraCar(EPICS_2021);
  const first = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  const second = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(first, second);
  const third = resolveSavedBuild(car, catalog, {estimateEnabled: false});
  assert.notEqual(first, third);
});

const DEVEL_KMH_PER_MPH = 1.609344;

function develCatalogCar(epics) {
  const mph = (kmh) => kmh / DEVEL_KMH_PER_MPH;
  const stats = (rank, ts, acc, hand, nit, star) => ({
    rank, top_speed_mph: mph(ts), acceleration: acc, handling: hand, nitro: nit, star,
  });
  const slots = (n) => ({top_speed: n, acceleration: n, handling: n, nitro: n});
  const regular = {
    stage: 12,
    common: {top_speed: 8, acceleration: 8, handling: 8, nitro: 8},
    rare: {top_speed: 4, acceleration: 4, handling: 4, nitro: 4},
  };
  const reference = {
    car_id: 'devel-sixteen',
    provider: 'asec',
    release_id: 'asec:devel',
    source_speed_unit: 'km/h',
    max_stars: 6,
    star_profiles: {
      5: {
        ...regular,
        epic: slots(2),
        stats: stats(5038, 555.4, 80.45, 54.58, 35.78, 5),
      },
      6: {
        ...regular,
        stage: 14,
        epic: slots(4),
        stats: stats(5255, 556.5, 81.38, 56.38, 38.47, 6),
        no_eip_stats: stats(5043, 555.7, 80.38, 54.46, 36.19, 6),
      },
    },
    no_eip_stats: stats(5043, 555.7, 80.38, 54.46, 36.19, 6),
  };
  const car = {
    revision: 4,
    raw: {carId: 'devel-sixteen', car: 'Devel Sixteen', star: 5, upgStar: 5},
    maxStars: 6,
    parts: Object.fromEntries(METRICS.map((attribute) => [attribute, {
      stage: 12, common: 8, rare: 4, epic: epics[attribute],
    }])),
  };
  return {car, catalog: {'devel-sixteen': reference}};
}

test('Devel below max: Collection and Compare share the cross-star estimate', () => {
  clearSavedBuildResolutionCache();
  const {car, catalog} = develCatalogCar({top_speed: 0, acceleration: 0, handling: 0, nitro: 0});
  const saved = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(saved.ok, true);
  assert.equal(saved.metrics.top_speed_mph.estimated, true);
  assert.equal(saved.metrics.top_speed_mph.basis, 'saved_build_estimated');
  assert.ok(Math.abs(saved.metrics.top_speed_mph.value - (555.0 / DEVEL_KMH_PER_MPH)) < 1e-9);
  assert.ok(Math.abs(saved.metrics.acceleration.value - 79.95) < 1e-9);
  assert.ok(Math.abs(saved.metrics.handling.value - 53.62) < 1e-9);
  assert.ok(Math.abs(saved.metrics.nitro.value - 34.64) < 1e-9);
  assert.equal(saved.rankValidated, false);

  const collection = resolveCollectionStats(car, {mode: 'Calculated', catalog, estimateEnabled: true});
  assert.equal(collection.source, 'saved_build_estimated');
  assert.ok(Math.abs(collection.stats.top_speed_mph - saved.metrics.top_speed_mph.value) < 1e-12);
  assert.equal(collection.stats.acceleration, saved.metrics.acceleration.value);
  assert.equal(collection.estimatedMetrics.top_speed_mph, true);

  const compare = resolveCompareSide(car, catalog, 'subject', 'calculated_vs_calculated', {estimateEnabled: true});
  assert.equal(compare.stats.top_speed_mph, collection.stats.top_speed_mph);
  assert.equal(compare.stats.nitro, saved.metrics.nitro.value);

  const off = resolveSavedBuild(car, catalog, {estimateEnabled: false});
  assert.equal(off.metrics.top_speed_mph.value, null);
  assert.equal(off.metrics.acceleration.value, null);
});

test('Devel estimate does not overwrite a compatible Manual performance', () => {
  clearSavedBuildResolutionCache();
  const {car, catalog} = develCatalogCar({top_speed: 0, acceleration: 0, handling: 0, nitro: 0});
  car.raw.manual_performance = {
    configuration_revision: car.revision,
    top_speed_mph: 111.25,
    acceleration: 70,
    handling: 40,
    nitro: 20,
  };
  const collection = resolveCollectionStats(car, {mode: 'Auto', catalog, estimateEnabled: true});
  assert.equal(collection.stats.top_speed_mph, 111.25);
  assert.equal(collection.stats.acceleration, 70);
  assert.equal(collection.metricBases.top_speed_mph, 'manual_performance');
  assert.equal(collection.estimatedMetrics.top_speed_mph, false);
});
