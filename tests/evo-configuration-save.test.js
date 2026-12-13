/**
 * Stage C: evo_configuration dirty detection through confirmCustomBuild / updateParts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {confirmCustomBuild} from '../src/custom-build-observation.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
} from '../src/evo-configuration.js';

function carState(parts = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: 'ford-shelby-gt350r',
      car: 'Ford Shelby GT350R',
      star: 5,
      upgStar: 5,
      locked: false,
      evo: true,
      performance_source: 'calculated',
    }],
  });
  state.cars[0].parts = parts;
  state.cars[0].evoParts = {};
  return state;
}

const gold = {
  top_speed: {stage: 5, common: 5, rare: 5, epic: 2},
  acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
  handling: {stage: 5, common: 5, rare: 5, epic: 2},
  nitro: {stage: 5, common: 5, rare: 5, epic: 2},
};

test('EVO-only edits persist evo_configuration without touching legacy evoParts', () => {
  const state = carState(gold);
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r', historicalRawEvo: true});
  config = setActiveMode(config, 'evo');
  config = setEquipped(config, 'engine', 'engine_stock');
  const next = confirmCustomBuild({
    state,
    carId: 'ford-shelby-gt350r',
    partsDraft: {parts: gold, profile: 5, evo_configuration: config},
    mode: 'parts_only',
  });
  const car = next.cars.find((row) => row.raw.carId === 'ford-shelby-gt350r');
  assert.equal(car.evo_configuration.active_mode, 'evo');
  assert.equal(car.evo_configuration.equipped.engine, 'engine_stock');
  assert.deepEqual(car.evoParts, {});
  assert.equal(car.raw.evo, true);
  assert.equal(car.revision, 1);
});

test('Standard/EVO switch retains prior equipped map across saves', () => {
  let state = carState(gold);
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  config = setEquipped(config, 'engine', 'engine_overload');
  config = setActiveMode(config, 'evo');
  state = confirmCustomBuild({
    state,
    carId: 'ford-shelby-gt350r',
    partsDraft: {parts: gold, profile: 5, evo_configuration: config},
    mode: 'parts_only',
  });
  config = setActiveMode(config, 'standard');
  state = confirmCustomBuild({
    state,
    carId: 'ford-shelby-gt350r',
    partsDraft: {parts: gold, profile: 5, evo_configuration: config},
    mode: 'parts_only',
  });
  const car = state.cars.find((row) => row.raw.carId === 'ford-shelby-gt350r');
  assert.equal(car.evo_configuration.active_mode, 'standard');
  assert.equal(car.evo_configuration.equipped.engine, 'engine_overload');
});

test('unchanged evo_configuration alone does not create a revision', () => {
  let state = carState(gold);
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  config = setActiveMode(config, 'standard');
  state = confirmCustomBuild({
    state,
    carId: 'ford-shelby-gt350r',
    partsDraft: {parts: gold, profile: 5, evo_configuration: config},
    mode: 'parts_only',
  });
  const revision = state.cars[0].revision;
  assert.throws(() => confirmCustomBuild({
    state,
    carId: 'ford-shelby-gt350r',
    partsDraft: {parts: gold, profile: 5, evo_configuration: config},
    mode: 'parts_only',
  }), /No configuration changes/);
  assert.equal(state.cars[0].revision, revision);
});
