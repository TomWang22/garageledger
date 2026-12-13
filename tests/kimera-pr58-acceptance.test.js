/**
 * PR #58 Kimera saved-build → Collection / Compare / Investment acceptance.
 * Sanitized fixture only — no tw5126 mutation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {confirmCustomBuildWithPerformance} from '../src/performance-source.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {resolveGarageRank} from '../src/collection-rank.js';
import {resolveCompareSide} from '../src/compare-modes.js';
import {compareCardResolution, compareLayoutRow} from '../src/compare-resolution.js';
import {draftRemainingCost} from '../src/custom-build-view.js';
import {statRows} from '../src/stat-display.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const REGULAR = {stage: 12, common: 8, rare: 4};
const EPICS_2021 = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};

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

function seedState(epics = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}) {
  const ref = reference();
  const carId = ref.car_id || 'kimera-evo37';
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 5,
      evo: false,
      oc: false,
      manualRank: 3064,
    }],
  });
  const car = state.cars[0];
  car.parts = parts(epics);
  car.displayCapture = {
    revision: car.revision,
    captured_at: '2026-12-09T11:09:09.234Z',
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 180, displayed: 184.7, additional: 185, ambiguous: false, extras: []},
        acceleration: {stock: 78, displayed: 80.73, additional: 81, ambiguous: false, extras: []},
        handling: {stock: 76, displayed: 77.81, additional: 78, ambiguous: false, extras: []},
        nitro: {stock: 54, displayed: 56.79, additional: 57, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
  state.catalog = {[carId]: ref};
  return {state, carId, catalog: state.catalog};
}

function saveEpics(state, carId, epics) {
  return confirmCustomBuildWithPerformance({
    state,
    carId,
    partsDraft: {
      parts: parts(epics),
      profile: 5,
      ownedStars: 5,
    },
    observationDraft: {freshnessConfirmed: false},
    performanceMode: 'calculated',
    manualValues: null,
    recordInGameConfirmation: false,
  });
}

test('PR58: save 2/0/2/1 without attestation → Collection/Compare/Investment/rank agree', () => {
  const {state: seeded, carId, catalog} = seedState();
  const state = saveEpics(seeded, carId, EPICS_2021);
  const car = state.cars.find((item) => item.raw.carId === carId);

  assert.equal(car.raw.manualRank, 3064);
  assert.notEqual(car.displayCapture.revision, car.revision);

  const resolution = resolveCollectionStats(car, {mode: 'Auto', catalog, estimateEnabled: true});
  assert.equal(resolution.stats.rank, 3064);
  assert.equal(Number(resolution.stats.top_speed_mph.toFixed(1)), 185);
  assert.equal(resolution.stats.acceleration, 80.18);
  assert.equal(resolution.stats.handling, 78.18);
  assert.equal(resolution.stats.nitro, 56.41);
  assert.equal(resolution.estimatedMetrics.nitro, true);

  const garageRank = resolveGarageRank(car, {
    catalog,
    displayMode: 'Auto',
    estimateEnabled: true,
    resolution,
  });
  assert.equal(garageRank.rank, 3064);
  assert.match(garageRank.source, /saved_build|exact_reference|installed/);
  assert.notEqual(garageRank.source, 'imported_manual_rank');

  const calculated = resolveCollectionStats(car, {mode: 'Calculated', catalog, estimateEnabled: true});
  assert.equal(calculated.stats.rank, 3064);
  assert.equal(calculated.stats.nitro, 56.41);

  const compare = resolveCompareSide(car, catalog, 'subject', 'auto_vs_auto', {estimateEnabled: true});
  assert.equal(compare.stats.rank, 3064);
  assert.equal(compare.stats.acceleration, 80.18);

  const remaining = draftRemainingCost(car.parts, catalog[carId], 5);
  assert.equal(remaining.credits, 540_000);
  assert.equal(remaining.parts.epic, 3);

  const rows = statRows(resolution);
  const nitro = rows.find((row) => row.key === 'nitro');
  assert.equal(nitro.display, '56.41');
  assert.doesNotMatch(nitro.display, /≈|~/);
});

test('PR58: +1 accel EIP → rank 3081; import remains 3064; sort matches disclosure', () => {
  const {state: seeded, carId, catalog} = seedState(EPICS_2021);
  const next = {...EPICS_2021, acceleration: 1};
  const state = saveEpics(seeded, carId, next);
  const car = state.cars.find((item) => item.raw.carId === carId);

  const resolution = resolveCollectionStats(car, {mode: 'Calculated', catalog, estimateEnabled: true});
  assert.equal(resolution.stats.rank, 3081);
  assert.equal(Number(resolution.stats.acceleration.toFixed(2)), 80.58);
  assert.equal(resolution.estimatedMetrics.acceleration, true);

  const garageRank = resolveGarageRank(car, {
    catalog,
    displayMode: 'Calculated',
    estimateEnabled: true,
    resolution,
  });
  assert.equal(garageRank.rank, 3081);
  assert.equal(garageRank.rank, resolution.stats.rank);
  assert.notEqual(garageRank.source, 'imported_manual_rank');
  assert.equal(car.raw.manualRank, 3064);

  const remaining = draftRemainingCost(car.parts, catalog[carId], 5);
  assert.equal(remaining.credits, 360_000);
  assert.equal(remaining.parts.epic, 2);
});

test('PR58: explicit Calculated does not use historical import metrics', () => {
  const {state: seeded, carId, catalog} = seedState();
  const state = saveEpics(seeded, carId, EPICS_2021);
  const car = state.cars.find((item) => item.raw.carId === carId);
  // Force tracker-aligned revision so import could tempt Auto — Calculated must ignore it.
  car.displayCapture.revision = car.revision;

  const calculated = resolveCollectionStats(car, {mode: 'Calculated', catalog, estimateEnabled: false});
  assert.notEqual(calculated.source, 'tracker');
  assert.equal(calculated.stats?.acceleration, 80.18);
  assert.equal(calculated.stats?.nitro, null);
});

test('PR58: missing one metric does not blank the whole card', () => {
  const {state: seeded, carId, catalog} = seedState();
  const state = saveEpics(seeded, carId, EPICS_2021);
  const car = state.cars.find((item) => item.raw.carId === carId);
  car.parts = {
    ...car.parts,
    nitro: {...car.parts.nitro, epic: null},
  };
  const resolution = resolveCollectionStats(car, {mode: 'Auto', catalog, estimateEnabled: true});
  assert.ok(resolution.stats);
  assert.equal(resolution.stats.top_speed_mph != null, true);
  assert.equal(resolution.stats.nitro, null);
});

test('PR58: Compare card/layout honor estimate pref and keep Estimated provenance', () => {
  const {state: seeded, carId, catalog} = seedState();
  const state = saveEpics(seeded, carId, EPICS_2021);
  const car = state.cars.find((item) => item.raw.carId === carId);

  const withEstimates = compareCardResolution(car, catalog, 'calculated_vs_calculated', {
    estimateEnabled: true,
  });
  assert.equal(withEstimates.stats.nitro, 56.41);
  assert.equal(withEstimates.estimatedMetrics.nitro, true);

  const withoutEstimates = compareCardResolution(car, catalog, 'calculated_vs_calculated', {
    estimateEnabled: false,
  });
  assert.equal(withoutEstimates.stats.nitro, null);

  const layout = compareLayoutRow(car, car, catalog, 'calculated_vs_calculated', {
    estimateEnabled: true,
  });
  assert.equal(layout.cells.nitro.estimated, true);
  assert.match(layout.deltaDisclosure || '', /estimated inputs/i);
});

test('PR58: Stock and Gold-max garage rank match reference sides (one effective rank)', () => {
  const {state: seeded, carId, catalog} = seedState();
  const state = saveEpics(seeded, carId, EPICS_2021);
  const car = state.cars.find((item) => item.raw.carId === carId);

  const stockStats = resolveCollectionStats(car, {mode: 'Stock', catalog});
  const stockRank = resolveGarageRank(car, {catalog, displayMode: 'Stock'});
  assert.equal(stockRank.rank, stockStats.stats.rank);
  assert.equal(stockRank.source, 'stock_reference');

  const goldStats = resolveCollectionStats(car, {mode: 'Gold-max', catalog});
  const goldRank = resolveGarageRank(car, {catalog, displayMode: 'Gold-max'});
  assert.equal(goldRank.rank, goldStats.stats.rank);
  assert.equal(goldRank.source, 'gold_max_reference');
});
