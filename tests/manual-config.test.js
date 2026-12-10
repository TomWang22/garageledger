import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {
  applyEipCounts,
  buildManualConfigurationParts,
  confirmManualConfigurations,
  diagnosticRankResiduals,
  manualConfigurationEligibility,
  partsFullyKnownForRemainingCost,
  MANUAL_ACCEPTANCE_PROVENANCE,
  MANUAL_OPERATOR_PROVENANCE,
} from '../src/manual-config.js';
import {applicableEipSlotsThroughProfile} from '../src/selected-profile-config.js';
import {investment, investmentCoverage} from '../src/analytics.js';

const catalog = {
  'car-eip': {
    car_id: 'car-eip',
    max_stars: 5,
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'top_speed', kind: 'common', slot: 1, credits: 5, required_stars: 1},
      {metric: 'top_speed', kind: 'epic', slot: 1, credits: 50, required_stars: 4},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'acceleration', kind: 'epic', slot: 1, credits: 50, required_stars: 4},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
    ],
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: null, // filled below
      star_profiles: {
        0: {stats: {rank: 1000}},
        4: {stats: {rank: 2000}},
        5: {stats: {rank: 2500}},
      },
      max_stats: {rank: 2500},
      no_eip_stats: {rank: 2400},
    },
  },
  'car-zero-eip': {
    car_id: 'car-zero-eip',
    max_stars: 4,
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'top_speed', kind: 'common', slot: 1, credits: 5, required_stars: 1},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
    ],
    raw: {
      upgrade_costs_complete: true,
      star_profiles: {0: {stats: {rank: 800}}, 3: {stats: {rank: 1500}}, 4: {stats: {rank: 1800}}},
    },
  },
  'mercedes-benz-clk-gtr': {
    car_id: 'mercedes-benz-clk-gtr',
    max_stars: 5,
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 10, required_stars: 1},
      {metric: 'nitro', kind: 'epic', slot: 1, credits: 40, required_stars: 5},
    ],
    raw: {
      upgrade_costs_complete: true,
      calculation_blocked: true,
      star_profiles: {5: {stats: {rank: 4000}}},
    },
  },
};

catalog['car-eip'].raw.upgrade_costs = catalog['car-eip'].upgrade_costs;
catalog['car-zero-eip'].raw.upgrade_costs = catalog['car-zero-eip'].upgrade_costs;
catalog['mercedes-benz-clk-gtr'].raw.upgrade_costs = catalog['mercedes-benz-clk-gtr'].upgrade_costs;

function carState(carId, rawExtra = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId,
      car: carId,
      locked: false,
      star: rawExtra.star ?? 5,
      upgStar: rawExtra.upgStar ?? 4,
      manualRank: rawExtra.manualRank ?? 2100,
      evo: false,
      oc: false,
      ...rawExtra,
    }],
  });
  return state;
}

test('EIP apply distinguishes unknown, zero, and bounded counts', () => {
  const ref = catalog['car-eip'];
  const applicable = applicableEipSlotsThroughProfile(ref, 4);
  const base = buildManualConfigurationParts(ref, 4, {
    eipCounts: {top_speed: null, acceleration: 0, handling: 0, nitro: 0},
  });
  assert.equal(base.top_speed.epic, null);
  assert.equal(base.acceleration.epic, 0);
  assert.equal(partsFullyKnownForRemainingCost(base), false);
  const full = applyEipCounts(base, applicable, {
    top_speed: 1, acceleration: 1, handling: 0, nitro: 0,
  });
  assert.equal(full.top_speed.epic, 1);
  assert.ok(partsFullyKnownForRemainingCost(full));
  assert.equal(applyEipCounts(base, applicable, {top_speed: 9, acceleration: 0, handling: 0, nitro: 0}), null);
});

test('zero-EIP cars do not require epic entry', () => {
  const state = carState('car-zero-eip', {star: 4, upgStar: 3, manualRank: 1600});
  const result = confirmManualConfigurations(state, [{id: 'car-zero-eip'}], catalog);
  assert.deepEqual(result.confirmed, ['car-zero-eip']);
  const car = result.state.cars[0];
  assert.equal(car.parts.top_speed.epic, 0);
  assert.equal(car.configurationConfirmation.remaining_cost_authorized, true);
  assert.equal(car.raw.manualRank, 1600);
});

test('partial EIP installation authorizes remaining-cost; unknown does not', () => {
  const state = carState('car-eip');
  const unknown = confirmManualConfigurations(state, [{
    id: 'car-eip',
    eipCounts: {top_speed: null, acceleration: null, handling: null, nitro: null},
  }], catalog);
  assert.equal(unknown.confirmed.length, 1);
  assert.equal(unknown.state.cars[0].configurationConfirmation.remaining_cost_authorized, false);
  assert.equal(investment(unknown.state.cars[0], catalog['car-eip']).remaining, null);

  const partial = confirmManualConfigurations(state, [{
    id: 'car-eip',
    eipCounts: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0},
  }], catalog);
  assert.equal(partial.state.cars[0].configurationConfirmation.remaining_cost_authorized, true);
  assert.ok(investment(partial.state.cars[0], catalog['car-eip']).remaining != null);
  assert.equal(partial.state.cars[0].raw.manualRank, 2100);
});

test('custom regular stages via custom_parts mode', () => {
  const state = carState('car-zero-eip', {star: 4, upgStar: 3, manualRank: 1600});
  const parts = {
    top_speed: {stage: 1, common: 0, rare: 0, epic: 0},
    acceleration: {stage: 1, common: 0, rare: 0, epic: 0},
    handling: {stage: 1, common: 0, rare: 0, epic: 0},
    nitro: {stage: 0, common: 0, rare: 0, epic: 0},
  };
  const result = confirmManualConfigurations(state, [{
    id: 'car-zero-eip',
    mode: 'custom_parts',
    parts,
  }], catalog);
  assert.deepEqual(result.confirmed, ['car-zero-eip']);
  assert.equal(result.state.cars[0].parts.nitro.stage, 0);
  assert.equal(result.state.cars[0].parts.top_speed.common, 0);
});

test('CLK GTR deferred can confirm under calculation_blocked', () => {
  const state = carState('mercedes-benz-clk-gtr', {
    star: 5, upgStar: 5, manualRank: null,
  });
  assert.equal(manualConfigurationEligibility(state.cars[0], catalog).ok, true);
  const result = confirmManualConfigurations(state, [{
    id: 'mercedes-benz-clk-gtr',
    eipCounts: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1},
  }], catalog, {provenanceKind: MANUAL_ACCEPTANCE_PROVENANCE});
  assert.deepEqual(result.confirmed, ['mercedes-benz-clk-gtr']);
  assert.equal(result.state.cars[0].configurationConfirmation.deferred_standard, true);
  assert.equal(result.state.cars[0].configurationConfirmation.kind, MANUAL_ACCEPTANCE_PROVENANCE);
});

test('residuals are diagnostic and confirm is idempotent', () => {
  const state = carState('car-eip');
  const residuals = diagnosticRankResiduals(state.cars[0], catalog['car-eip']);
  assert.equal(residuals.manual_rank, 2100);
  assert.equal(residuals.profile_upg, 100);
  const first = confirmManualConfigurations(state, [{
    id: 'car-eip',
    eipCounts: {top_speed: 1, acceleration: 1, handling: 0, nitro: 0},
  }], catalog, {provenanceKind: MANUAL_OPERATOR_PROVENANCE});
  const rev = first.state.cars[0].revision;
  const second = confirmManualConfigurations(first.state, [{
    id: 'car-eip',
    eipCounts: {top_speed: 1, acceleration: 1, handling: 0, nitro: 0},
  }], catalog);
  assert.equal(second.idempotent.length, 1);
  assert.equal(second.state.cars[0].revision, rev);
  const cov = investmentCoverage(first.state.cars, catalog);
  assert.equal(cov.manual_configuration_confirmed, 1);
  assert.equal(cov.exact_installed_remaining_complete, 1);
});

test('modifiers are ineligible', () => {
  const state = carState('car-eip', {evo: true, manualRank: 2100});
  assert.equal(manualConfigurationEligibility(state.cars[0], catalog).ok, false);
});
