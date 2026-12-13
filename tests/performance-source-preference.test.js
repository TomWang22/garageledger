import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {
  confirmCustomBuildWithPerformance,
  editorPerformanceSourceState,
  hasExplicitPerformanceSource,
  normalizePerformanceMode,
  parseManualPerformanceText,
  readExplicitPerformanceSource,
  writeExplicitPerformanceSource,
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

const seededParts = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
  attribute,
  {stage: 12, common: 8, rare: 4, epic: 1},
]));

test('existing vehicles have no explicit performance source (no silent Calculated migration)', () => {
  const state = carState();
  const car = state.cars[0];
  assert.equal(readExplicitPerformanceSource(car), null);
  assert.equal(hasExplicitPerformanceSource(car), false);
  const editor = editorPerformanceSourceState(car);
  assert.equal(editor.needsChooser, true);
  assert.equal(editor.draftMode, null);
  assert.equal(editor.savedMode, null);
});

test('normalizePerformanceMode still maps unknown chip values to calculated for draft chips only', () => {
  assert.equal(normalizePerformanceMode('imported'), 'imported');
  assert.equal(normalizePerformanceMode('nope'), 'calculated');
});

test('explicit performance source restores after save; write helper does not touch other channels', () => {
  let state = carState();
  state = writeExplicitPerformanceSource(state, 'kimera-evo37', 'imported');
  const car = state.cars[0];
  assert.equal(readExplicitPerformanceSource(car), 'imported');
  assert.equal(hasExplicitPerformanceSource(car), true);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(editorPerformanceSourceState(car).needsChooser, false);
  assert.equal(editorPerformanceSourceState(car).draftMode, 'imported');
});

test('confirmCustomBuildWithPerformance persists explicit performance_source on Save', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  assert.equal(readExplicitPerformanceSource(state.cars[0]), null);

  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'calculated',
    manualValues: parseManualPerformanceText({
      rank: '', top_speed_mph: '', acceleration: '', handling: '', nitro: '',
    }),
  });
  assert.equal(readExplicitPerformanceSource(state.cars[0]), 'calculated');
  assert.equal(state.cars[0].raw.manualRank, 3064);
});

test('performance-source-only save persists selection when parts are unchanged', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'imported',
    manualValues: null,
    persistPerformanceSource: true,
  });
  assert.equal(readExplicitPerformanceSource(state.cars[0]), 'imported');
});

test('source-only save does not stale observations, wipe imported rank, or bump revision', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  state.cars[0].status = 'verified';
  state.cars[0].current = {
    rank: 3064,
    top_speed_mph: 194,
    acceleration: 50,
    handling: 40,
    nitro: 30,
  };
  state.cars[0].revision = 7;
  state.cars[0].quickCandidate = {
    revision: 7,
    release: 'asec:fixture',
    stats: {rank: 2800},
    marker: 'keep',
  };
  const priorCandidate = structuredClone(state.cars[0].quickCandidate);
  const priorCurrent = structuredClone(state.cars[0].current);
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'imported',
    manualValues: null,
    persistPerformanceSource: true,
    writeManualPerformanceIfUnchanged: false,
  });
  const car = state.cars[0];
  assert.equal(readExplicitPerformanceSource(car), 'imported');
  assert.equal(car.status, 'verified', 'source-only must not mark observations stale');
  assert.deepEqual(car.current, priorCurrent);
  assert.equal(car.raw.manualRank, 3064, 'imported rank channel untouched');
  assert.equal(car.revision, 7, 'configuration revision unchanged');
  assert.deepEqual(car.quickCandidate, priorCandidate, 'existing candidate preserved');
});

test('Cancel path: draft mode change without confirmCustomBuild leaves saved selection unset', () => {
  const state = carState();
  // Persistence helpers are never called — only a draft selection exists in memory.
  assert.equal(readExplicitPerformanceSource(state.cars[0]), null);
  assert.equal(hasExplicitPerformanceSource(state.cars[0]), false);
});

test('switching saved selection requires a new Save; prior value remains until then', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  state = writeExplicitPerformanceSource(state, 'kimera-evo37', 'calculated');
  assert.equal(readExplicitPerformanceSource(state.cars[0]), 'calculated');
  // Draft would be 'manual' in UI; persisted value unchanged until save:
  assert.notEqual('manual', readExplicitPerformanceSource(state.cars[0]));
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'manual',
    manualValues: parseManualPerformanceText({
      rank: '3010', top_speed_mph: '', acceleration: '', handling: '', nitro: '',
    }),
    persistPerformanceSource: true,
  });
  assert.equal(readExplicitPerformanceSource(state.cars[0]), 'manual');
  assert.equal(state.cars[0].raw.manual_performance.rank, 3010);
});

test('source-only switch to Manual does not restamp empty or unchanged manual_performance', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  state.cars[0].raw.manual_performance = {
    rank: 1111,
    top_speed_mph: 111,
    acceleration: null,
    handling: null,
    nitro: null,
    source: 'user_entered',
    updated_at: '2026-01-01T00:00:00.000Z',
    configuration_revision: 1,
  };
  const prior = structuredClone(state.cars[0].raw.manual_performance);
  state = confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: 'manual',
    manualValues: parseManualPerformanceText({
      rank: '1111', top_speed_mph: '111', acceleration: '', handling: '', nitro: '',
    }),
    persistPerformanceSource: true,
    writeManualPerformanceIfUnchanged: false,
  });
  assert.equal(readExplicitPerformanceSource(state.cars[0]), 'manual');
  assert.deepEqual(state.cars[0].raw.manual_performance, prior);
});

test('omitted or invalid performanceMode cannot persist as Calculated', () => {
  let state = carState();
  state.cars[0].parts = seededParts;
  state.cars[0].raw.upgStar = 5;
  assert.throws(() => confirmCustomBuildWithPerformance({
    state,
    carId: 'kimera-evo37',
    partsDraft: {parts: seededParts, profile: 5, ownedStars: 5},
    observationDraft: null,
    performanceMode: null,
    persistPerformanceSource: true,
  }), /Choose Calculated, Imported, or Manual/);
  assert.equal(readExplicitPerformanceSource(state.cars[0]), null);
});
