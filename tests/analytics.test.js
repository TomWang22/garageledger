import test from 'node:test';
import assert from 'node:assert/strict';
import {
  investment,
  compareSort,
  coverage,
  investmentCoverage,
  referenceStockToMax,
  referenceProfileToMax,
  referenceSchedule,
} from '../src/analytics.js';

const rows = [
  {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
  {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 2},
];

test('complete cost schedule and installed counts calculate exact standard value', () => {
  const r = investment({parts: {nitro: {stage: 1}}}, {upgrade_costs: rows, upgrade_costs_complete: true});
  assert.equal(r.installed, 100);
  assert.equal(r.remaining, 200);
});

test('unknown configuration and incomplete schedule do not become totals', () => {
  assert.equal(investment({parts: {}}, {upgrade_costs: rows, upgrade_costs_complete: true}).installed, null);
  assert.equal(investment({parts: {nitro: {stage: 1}}}, {upgrade_costs: rows}).remaining, null);
});

test('missing installed parts do not display as exact zero remaining', () => {
  const r = investment({parts: {}}, {upgrade_costs: rows, upgrade_costs_complete: true});
  assert.equal(r.installed, null);
  assert.equal(r.remaining, null);
  assert.equal(r.known, 0);
  assert.equal(r.knownInstalled, 0);
  assert.equal(r.knownRemaining, 0);
});

test('reference stock-to-max ignores personal parts', () => {
  const ref = {upgrade_costs: rows, upgrade_costs_complete: true};
  assert.equal(referenceSchedule(ref).complete, true);
  assert.equal(referenceStockToMax(ref), 300);
  assert.equal(referenceProfileToMax(ref, 1), 200);
  assert.equal(referenceStockToMax({upgrade_costs: rows}), null);
});

test('investmentCoverage separates reference and exact denominators', () => {
  const cars = [
    {raw: {carId: 'a', upgStar: 1}, parts: {}},
    {raw: {carId: 'b', upgStar: 0}, parts: {nitro: {stage: 2}}},
  ];
  const catalog = {
    a: {upgrade_costs: rows, upgrade_costs_complete: true},
    b: {upgrade_costs: rows, upgrade_costs_complete: true},
  };
  const cov = investmentCoverage(cars, catalog);
  assert.equal(cov.reference_schedule_complete, 2);
  assert.equal(cov.exact_installed_remaining_complete, 1);
  assert.equal(cov.stock_to_max.sum, 600);
  assert.equal(cov.selected_profile_to_max.known, 2);
});

test('sorting excludes stale values and keeps unknown last', () => {
  const c = (name, rank, status) => ({raw: {car: name}, current: {rank}, status});
  assert.deepEqual(
    compareSort([c('stale', 900, 'stale'), c('a', 10, 'verified'), c('b', 20, 'verified')], 'rank').map((x) => x.raw.car),
    ['b', 'a', 'stale'],
  );
});

test('coverage does not count stale captures', () => assert.equal(
  coverage([{revision: 2, displayCapture: {parsed: {}, revision: 1}}]).captured,
  0,
));
