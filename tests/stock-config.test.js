import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  STOCK_PART_METRICS,
  STOCK_PART_KINDS,
  emptyStockParts,
  isStockPartsConfirmedZero,
  hasContradictoryInstalledParts,
  stockConfigurationEligibility,
  confirmStockConfigurations,
  correctMislabeledStockAcceptanceProvenance,
  STOCK_ACCEPTANCE_PROVENANCE,
  STOCK_OPERATOR_PROVENANCE,
} from '../src/stock-config.js';
import {investment, investmentBreakdown} from '../src/analytics.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KINDS = ['stage', 'common', 'rare', 'epic'];

const catalog = {
  'car-stock': {
    car_id: 'car-stock',
    max_stars: 3,
    stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30},
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
      {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 2},
    ],
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [
        {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
        {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
        {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 2},
      ],
      star_profiles: {
        1: {stats: {rank: 1100, top_speed_mph: 105, acceleration: 55, handling: 45, nitro: 35}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  },
};

function stockCar(overrides = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: 'car-stock',
      car: 'Stock Car',
      locked: false,
      star: 2,
      upgStar: 0,
      evo: false,
      oc: false,
      ...overrides.raw,
    }],
  });
  const car = state.cars[0];
  if (overrides.parts) car.parts = overrides.parts;
  if (overrides.current) {
    Object.assign(car, overrides.current);
  }
  return {state, car};
}

test('sixteen part fields cover metrics × kinds', () => {
  assert.deepEqual(STOCK_PART_METRICS, METRICS);
  assert.deepEqual(STOCK_PART_KINDS, KINDS);
  const parts = emptyStockParts();
  assert.equal(Object.keys(parts).length, 4);
  assert.equal(Object.keys(parts.nitro).length, 4);
  assert.equal(parts.nitro.stage, 0);
});

test('eligibility rejects modifiers, manual rank, incomplete schedule, and conflicting parts', () => {
  const {car} = stockCar();
  assert.equal(stockConfigurationEligibility(car, catalog).ok, true);

  const mod = stockCar({raw: {evo: true}}).car;
  assert.equal(stockConfigurationEligibility(mod, catalog).ok, false);
  assert.match(stockConfigurationEligibility(mod, catalog).reasons.join(','), /evo|modifier/i);

  const ranked = stockCar({raw: {manualRank: 1234}}).car;
  assert.equal(stockConfigurationEligibility(ranked, catalog).ok, false);

  const conflict = stockCar({parts: {nitro: {stage: 1, common: 0, rare: 0, epic: 0}}}).car;
  assert.equal(stockConfigurationEligibility(conflict, catalog).ok, false);
  assert.ok(hasContradictoryInstalledParts(conflict.parts));
});

test('confirmStockConfigurations writes zeros with provenance and does not touch observations', () => {
  let {state, car} = stockCar();
  state = save(state, 'car-stock', {
    rank: 1000, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30,
    stars: 2, class: 'B',
  }, true);
  car = state.cars[0];
  assert.equal(car.status, 'verified');
  const beforeRev = car.revision;
  const result = confirmStockConfigurations(state, ['car-stock'], catalog);
  assert.equal(result.confirmed.length, 1);
  assert.equal(result.rejected.length, 0);
  const next = result.state.cars[0];
  assert.ok(isStockPartsConfirmedZero(next.parts));
  assert.equal(next.configurationConfirmation?.kind, 'user_confirmed_stock_configuration');
  assert.equal(next.raw.star, 2);
  assert.equal(next.raw.upgStar, 0);
  assert.equal(next.current.rank, 1000);
  assert.equal(next.status, 'stale');
  assert.ok(next.revision > beforeRev);
  assert.ok(next.history.length >= 1);
});

test('repeated confirmation is idempotent when unchanged', () => {
  const {state} = stockCar();
  const first = confirmStockConfigurations(state, ['car-stock'], catalog);
  const rev1 = first.state.cars[0].revision;
  const second = confirmStockConfigurations(first.state, ['car-stock'], catalog);
  assert.deepEqual(second.confirmed, []);
  assert.equal(second.idempotent.length, 1);
  assert.equal(second.state.cars[0].revision, rev1);
});

test('bulk confirm skips conflicts instead of overwriting', () => {
  const a = stockCar().state;
  const conflicted = structuredClone(a);
  conflicted.cars[0].parts = {nitro: {stage: 2, common: 0, rare: 0, epic: 0}};
  const result = confirmStockConfigurations(conflicted, ['car-stock'], catalog);
  assert.equal(result.confirmed.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.equal(conflicted.cars[0].parts.nitro.stage, 2);
  assert.match(result.rejected[0].reasons.join(','), /conflict/i);
});

test('investment after stock confirm treats remaining credits as configuration-confirmed', () => {
  const {state} = stockCar();
  const {state: next} = confirmStockConfigurations(state, ['car-stock'], catalog);
  const car = next.cars[0];
  const inv = investment(car, catalog['car-stock']);
  assert.equal(inv.installed, 0);
  assert.equal(inv.remaining, 350);
  const br = investmentBreakdown(car, catalog['car-stock']);
  assert.equal(br.credits.remaining, 350);
  assert.equal(br.import_parts.remaining.common, 1);
  assert.equal(br.import_parts.remaining.epic, 1);
  assert.equal(br.eip.remaining, 1);
  assert.equal(br.basis, 'configuration_confirmed_reference_remaining');
  assert.equal(br.trade_coin.status, 'not_applicable');
});

test('acceptance tooling can write stock acceptance provenance', () => {
  const {state} = stockCar();
  const {state: next, confirmed} = confirmStockConfigurations(state, ['car-stock'], catalog, {
    provenanceKind: STOCK_ACCEPTANCE_PROVENANCE,
  });
  assert.deepEqual(confirmed, ['car-stock']);
  assert.equal(next.cars[0].configurationConfirmation.kind, STOCK_ACCEPTANCE_PROVENANCE);
});

test('correctMislabeledStockAcceptanceProvenance relabels kind only', () => {
  const {state} = stockCar();
  const first = confirmStockConfigurations(state, ['car-stock'], catalog, {
    provenanceKind: STOCK_OPERATOR_PROVENANCE,
  });
  const partsBefore = structuredClone(first.state.cars[0].parts);
  const revBefore = first.state.cars[0].revision;
  const result = correctMislabeledStockAcceptanceProvenance(first.state, ['car-stock']);
  assert.deepEqual(result.corrected, ['car-stock']);
  const car = result.state.cars[0];
  assert.equal(car.configurationConfirmation.kind, STOCK_ACCEPTANCE_PROVENANCE);
  assert.equal(car.configurationConfirmation.corrected_from, STOCK_OPERATOR_PROVENANCE);
  assert.ok(car.configurationConfirmation.corrected_at);
  assert.deepEqual(car.parts, partsBefore);
  assert.equal(car.revision, revBefore);
  const again = correctMislabeledStockAcceptanceProvenance(result.state, ['car-stock']);
  assert.deepEqual(again.corrected, []);
  assert.equal(again.idempotent.length, 1);
});

test('stock provenance correction rejects non-stock confirmations', () => {
  const {state} = stockCar();
  state.cars[0].configurationConfirmation = {kind: 'acceptance_tooling_gold_max_configuration'};
  const result = correctMislabeledStockAcceptanceProvenance(state, ['car-stock']);
  assert.equal(result.corrected.length, 0);
  assert.match(result.rejected[0].reasons.join(','), /not_operator_stock/);
});
