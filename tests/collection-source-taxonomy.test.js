import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {confirmCustomBuildWithPerformance} from '../src/performance-source.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {overviewTallies, performanceCategory} from '../src/overview-dashboard.js';
import {buildHomeTallies} from '../src/authenticated-home-cards.js';
import {
  COLLECTION_PERFORMANCE_SOURCES,
  PERFORMANCE_CATEGORIES,
  classifyCollectionPerformanceSource,
  collectionSourceIsUnverified,
} from '../src/collection-source-taxonomy.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const REGULAR = {stage: 12, common: 8, rare: 4};
const EPICS = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};

function parts(epics) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: REGULAR.stage,
    common: REGULAR.common,
    rare: REGULAR.rare,
    epic: epics[attribute],
  }]));
}

test('taxonomy recognizes every PR #58 Auto source and never marks them verified', () => {
  for (const source of [
    'saved_build_calculated',
    'saved_build_estimated',
    'manual',
    'mixed',
    'installed_calculation',
    'reference_endpoint',
    'reference_estimate',
    'tracker',
  ]) {
    assert.ok(COLLECTION_PERFORMANCE_SOURCES.includes(source), source);
    const classified = classifyCollectionPerformanceSource(source);
    assert.equal(classified.independentlyVerified, false, source);
    assert.equal(collectionSourceIsUnverified(source), true, source);
    assert.ok(PERFORMANCE_CATEGORIES.includes(classified.category), classified.category);
  }
  assert.equal(classifyCollectionPerformanceSource('verified').independentlyVerified, true);
  assert.equal(collectionSourceIsUnverified('verified'), false);
  assert.equal(collectionSourceIsUnverified('unavailable'), false);
  assert.equal(collectionSourceIsUnverified('reference_stock'), false);
});

test('unknown and explicit-reference sources classify as unavailable without throwing', () => {
  for (const source of ['totally_new_source', 'calculated', 'reference_stock', 'reference_gold_max', null, undefined, '']) {
    assert.doesNotThrow(() => performanceCategory(source));
    assert.equal(performanceCategory(source), 'unavailable');
    const classified = classifyCollectionPerformanceSource(source);
    assert.equal(classified.category, 'unavailable');
    assert.equal(classified.independentlyVerified, false);
    if (source && !['reference_stock', 'reference_gold_max'].includes(source)) {
      assert.equal(classified.known, false);
      assert.match(classified.diagnostic || '', /Unknown|Missing/);
    }
  }
});

test('Home/Analytics tallies accept Kimera saved-build calculated and estimated sources', () => {
  const ref = structuredClone(FIXTURE.catalog_reference);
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
  state = confirmCustomBuildWithPerformance({
    state,
    carId,
    partsDraft: {parts: parts(EPICS), profile: 5, ownedStars: 5},
    observationDraft: {freshnessConfirmed: false},
    performanceMode: 'calculated',
    recordInGameConfirmation: false,
  });
  state.catalog = {[carId]: ref};
  const car = state.cars[0];
  car.displayCapture = {revision: 0, captured_at: '2026-12-09T00:00:00.000Z', parsed: {metrics: {}}};

  const estimated = resolveCollectionStats(car, {mode: 'Auto', catalog: state.catalog, estimateEnabled: true});
  assert.equal(estimated.source, 'saved_build_estimated');
  assert.equal(performanceCategory(estimated.source), 'saved_build_estimated');

  const calculated = resolveCollectionStats(car, {mode: 'Auto', catalog: state.catalog, estimateEnabled: false});
  assert.equal(calculated.source, 'saved_build_calculated');
  assert.equal(performanceCategory(calculated.source), 'saved_build_calculated');
  assert.equal(calculated.stats?.nitro, null);

  const tallies = overviewTallies({
    cars: state.cars,
    records: state.cars,
    catalog: state.catalog,
    estimateEnabled: true,
  });
  assert.equal(tallies.performance.saved_build_estimated, 1);
  assert.equal(tallies.performance.verified, 0);
  assert.equal(tallies.performance.available, 1);

  const talliesExact = overviewTallies({
    cars: state.cars,
    records: state.cars,
    catalog: state.catalog,
    estimateEnabled: false,
  });
  assert.equal(talliesExact.performance.saved_build_calculated, 1);
  assert.equal(talliesExact.performance.verified, 0);

  const home = buildHomeTallies({cars: state.cars, catalog: state.catalog, estimateEnabled: true});
  assert.equal(home.autoAvailable, 1);
  assert.equal(home.autoTotal, 1);
});
