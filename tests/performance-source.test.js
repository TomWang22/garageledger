import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {
  confirmCustomBuildWithPerformance,
  normalizePerformanceMode,
  parseManualPerformanceText,
  performanceDisplayForMode,
  readImportedPerformance,
  readManualPerformance,
  savePersistencePlan,
  writeManualPerformance,
} from '../src/performance-source.js';

function carState(overrides = {}) {
  const garage = {
    a9garage_export: 1,
    cars: [{
      carId: 'kimera-evo37',
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 5,
      evo: false,
      oc: false,
      manualRank: 3064,
      ...overrides,
    }],
  };
  return ingest(empty(), garage);
}

test('performance modes normalize unknown to calculated', () => {
  assert.equal(normalizePerformanceMode('manual'), 'manual');
  assert.equal(normalizePerformanceMode('nope'), 'calculated');
});

test('manual parse keeps blanks as null, not zero', () => {
  const parsed = parseManualPerformanceText({
    rank: '',
    top_speed_mph: '185',
    acceleration: '',
    handling: '78.18',
    nitro: '',
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.values.rank, null);
  assert.equal(parsed.values.top_speed_mph, 185);
  assert.equal(parsed.values.acceleration, null);
  assert.equal(parsed.values.handling, 78.18);
  assert.equal(parsed.values.nitro, null);
});

test('save plans never overwrite imported or store calculated preview', () => {
  for (const mode of ['calculated', 'imported', 'manual']) {
    const plan = savePersistencePlan(mode);
    assert.equal(plan.overwritesImported, false);
    assert.equal(plan.overwritesCalculatedIntoStorage, false);
  }
  assert.equal(savePersistencePlan('calculated').writesManualPerformance, false);
  assert.equal(savePersistencePlan('manual').writesManualPerformance, true);
});

test('manual performance channel is independent of manualRank and observations', () => {
  let state = carState();
  const car = state.cars[0];
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(readManualPerformance(car).rank, null);

  state = writeManualPerformance(state, 'kimera-evo37', {
    ok: true,
    values: {
      rank: 3000,
      top_speed_mph: 184.5,
      acceleration: null,
      handling: 77,
      nitro: null,
    },
    hasValue: true,
  });
  const updated = state.cars[0];
  assert.equal(updated.raw.manualRank, 3064);
  assert.equal(readManualPerformance(updated).rank, 3000);
  assert.equal(readManualPerformance(updated).top_speed_mph, 184.5);
  assert.equal(readImportedPerformance(updated).rank, 3064);
});

test('mode displays do not mutate channels', () => {
  const state = carState();
  const car = state.cars[0];
  const imported = performanceDisplayForMode('imported', {car});
  assert.equal(imported.rank, 3064);
  assert.equal(imported.editable, false);
  const calculated = performanceDisplayForMode('calculated', {
    car,
    calculatedRank: 3064,
    calculatedStats: {top_speed_mph: 185},
  });
  assert.equal(calculated.rank, 3064);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(readManualPerformance(car).rank, null);
});

test('confirmCustomBuildWithPerformance manual save writes manual_performance only', () => {
  let state = carState();
  const parts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
    attribute,
    {stage: 12, common: 8, rare: 4, epic: 1},
  ]));
  // Seed unknown parts so parts_only save has a change.
  state.cars[0].parts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
    attribute,
    {stage: null, common: null, rare: null, epic: null},
  ]));
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'manual',
    manualValues: parseManualPerformanceText({
      rank: '3010',
      top_speed_mph: '184.1',
      acceleration: '',
      handling: '',
      nitro: '',
    }),
  });
  const car = state.cars[0];
  assert.equal(car.parts.top_speed.stage, 12);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(car.raw.manual_performance.rank, 3010);
  assert.equal(car.current, null);
});

test('manual-only save without parts change persists manual_performance', () => {
  const parts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
    attribute,
    {stage: 12, common: 8, rare: 4, epic: 1},
  ]));
  let state = carState();
  state.cars[0].parts = parts;
  state.cars[0].raw.upgStar = 5;
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'manual',
    manualValues: parseManualPerformanceText({
      rank: '3010',
      top_speed_mph: '',
      acceleration: '',
      handling: '',
      nitro: '',
    }),
  });
  assert.equal(state.cars[0].raw.manual_performance.rank, 3010);
  assert.equal(state.cars[0].raw.manualRank, 3064);
  assert.equal(state.cars[0].current, null);
});

test('manual mode plus in-game confirmation writes both channels', () => {
  const parts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
    attribute,
    {stage: 12, common: 8, rare: 4, epic: 1},
  ]));
  let state = carState();
  state.cars[0].parts = parts;
  state.cars[0].raw.upgStar = 5;
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts, profile: 5, ownedStars: 5},
    observationDraft: {
      rank: 2999,
      top_speed_mph: 183,
      acceleration: null,
      handling: null,
      nitro: null,
      freshnessConfirmed: true,
    },
    performanceMode: 'manual',
    manualValues: parseManualPerformanceText({
      rank: '3010',
      top_speed_mph: '184.1',
      acceleration: '',
      handling: '',
      nitro: '',
    }),
    recordInGameConfirmation: true,
  });
  const car = state.cars[0];
  assert.equal(car.raw.manual_performance.rank, 3010);
  assert.equal(car.raw.manual_performance.top_speed_mph, 184.1);
  assert.equal(car.current?.rank, 2999);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(savePersistencePlan('manual', {recordInGameConfirmation: true}).writesManualPerformance, true);
});
