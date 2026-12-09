import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCatalogViews,
  selectCatalog,
  measureBatchEligibility,
  CATALOG_POLICIES,
} from '../src/catalog-policy.js';

const asecDoc = {
  provider: 'asec',
  version: 't1',
  source_url: 'https://asec.example/t1',
  cars: [{
    car_id: 'car-conflict',
    name: 'Conflict Car',
    max_stars: 5,
    stock_stats: {rank: 100, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30},
    star_profiles: {
      1: {stats: {rank: 110, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
    },
    upgrade_costs: [{metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1}],
    upgrade_costs_complete: true,
  }],
};

const a9Doc = {
  provider: 'a9',
  version: 't1',
  source_url: 'https://a9.example/t1',
  cars: [{
    car_id: 'car-conflict',
    name: 'Conflict Car',
    max_stars: 5,
    stock_stats: {rank: 101, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30},
    star_profiles: {
      1: {stats: {rank: 111, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
    },
    upgrade_costs: [{metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1}],
    upgrade_costs_complete: true,
  }],
};

test('catalog policies are exhaustive', () => {
  assert.deepEqual(CATALOG_POLICIES, ['merged_strict', 'asec_only', 'a9_only']);
});

test('source-specific views keep provider profiles while merged blocks calculation', () => {
  const views = buildCatalogViews(asecDoc, a9Doc);
  assert.equal(views.merged['car-conflict'].raw.calculation_blocked, true);
  assert.equal(views.merged['car-conflict'].stock_stats.rank, null);
  assert.equal(views.asec['car-conflict'].stock_stats.rank, 100);
  assert.equal(views.a9['car-conflict'].stock_stats.rank, 101);
  assert.equal(views.asec['car-conflict'].provider, 'asec');
  assert.equal(views.a9['car-conflict'].provider, 'a9');
});

test('selectCatalog never mixes providers into merged default', () => {
  const views = buildCatalogViews(asecDoc, a9Doc);
  const merged = selectCatalog(views.merged, views, 'merged_strict');
  const asec = selectCatalog(views.merged, views, 'asec_only');
  assert.equal(merged['car-conflict'].provider, 'merged');
  assert.equal(asec['car-conflict'].provider, 'asec');
  assert.equal(asec['car-conflict'].stock_stats.rank, 100);
});

test('ASEC-only eligibility recovers calculation-blocked merge cars', () => {
  const views = buildCatalogViews(asecDoc, a9Doc);
  const cars = [{
    active: true,
    revision: 0,
    raw: {carId: 'car-conflict', car: 'Conflict Car', locked: false, star: 1, upgStar: 1, evo: false, oc: false},
  }];
  const merged = measureBatchEligibility(cars, views.merged);
  const asec = measureBatchEligibility(cars, views.asec);
  assert.equal(merged.eligible, 0);
  assert.equal(asec.eligible, 1);
});
