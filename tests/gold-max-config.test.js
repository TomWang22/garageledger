import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save, updateParts} from '../src/model.js';
import {
  maxPartsFromReference,
  isGoldMaxPartsMatch,
  hasContradictoryGoldMaxParts,
  goldMaxConfigurationEligibility,
  confirmGoldMaxConfigurations,
  GOLD_MAX_OPERATOR_PROVENANCE,
  GOLD_MAX_ACCEPTANCE_PROVENANCE,
  catalogConfirmedZeroEipSlots,
} from '../src/gold-max-config.js';
import {investment, investmentBreakdown, investmentCoverage} from '../src/analytics.js';

const catalog = {
  'car-max': {
    car_id: 'car-max',
    max_stars: 3,
    max_stats: {rank: 3000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60},
    stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30},
    no_eip_stats: {rank: 2900, top_speed_mph: 195, acceleration: 78, handling: 68, nitro: 58},
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 2},
      {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
      {metric: 'nitro', kind: 'rare', slot: 1, credits: 75, required_stars: 2},
      {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 3},
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
    ],
    star_profiles: {
      3: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1}},
    },
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: null, // prefer top-level in tests via costRows fallback — set below
      star_profiles: {
        3: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1}},
      },
    },
  },
};
catalog['car-max'].raw.upgrade_costs = catalog['car-max'].upgrade_costs;

const zeroEipCatalog = {
  'car-zero-eip': {
    car_id: 'car-zero-eip',
    max_stars: 2,
    max_stats: {rank: 2000, top_speed_mph: 150, acceleration: 70, handling: 60, nitro: 50},
    no_eip_stats: {rank: 2000, top_speed_mph: 150, acceleration: 70, handling: 60, nitro: 50},
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
    ],
    star_profiles: {
      2: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
    },
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: null,
      star_profiles: {
        2: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  },
};
zeroEipCatalog['car-zero-eip'].raw.upgrade_costs = zeroEipCatalog['car-zero-eip'].upgrade_costs;

function maxCar(overrides = {}, catId = 'car-max') {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: catId,
      car: 'Max Car',
      locked: false,
      star: 3,
      upgStar: 3,
      evo: false,
      oc: false,
      ...(overrides.raw || {}),
    }],
  });
  const car = state.cars[0];
  car.maxStars = overrides.maxStars ?? 3;
  if (overrides.parts) car.parts = overrides.parts;
  return {state, car};
}

test('maxPartsFromReference uses max slot per metric/kind and zeros absent kinds', () => {
  const parts = maxPartsFromReference(catalog['car-max']);
  assert.equal(parts.nitro.stage, 2);
  assert.equal(parts.nitro.common, 1);
  assert.equal(parts.nitro.rare, 1);
  assert.equal(parts.nitro.epic, 1);
  assert.equal(parts.top_speed.stage, 1);
  assert.equal(parts.top_speed.epic, 0);
  assert.equal(parts.acceleration.common, 0);
});

test('catalogConfirmedZeroEipSlots requires profile epic sums of zero, not identical stats alone', () => {
  assert.equal(catalogConfirmedZeroEipSlots(zeroEipCatalog['car-zero-eip']), true);
  assert.equal(catalogConfirmedZeroEipSlots(catalog['car-max']), false);
  const identicalStatsOnly = {
    ...catalog['car-max'],
    no_eip_stats: catalog['car-max'].max_stats,
    star_profiles: {3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}}},
    raw: {
      ...catalog['car-max'].raw,
      star_profiles: {3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}}},
    },
  };
  assert.equal(catalogConfirmedZeroEipSlots(identicalStatsOnly), false);
});

test('eligibility requires owned=upg=max, rejects modifiers/manual/conflicts/deferred CLK', () => {
  const {car} = maxCar();
  assert.equal(goldMaxConfigurationEligibility(car, catalog).ok, true);

  const low = maxCar({raw: {star: 2, upgStar: 2}, maxStars: 3}).car;
  assert.equal(goldMaxConfigurationEligibility(low, catalog).ok, false);

  const evo = maxCar({raw: {evo: true}}).car;
  assert.equal(goldMaxConfigurationEligibility(evo, catalog).ok, false);

  const ranked = maxCar({raw: {manualRank: 999}}).car;
  assert.equal(goldMaxConfigurationEligibility(ranked, catalog).ok, false);

  const clkState = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'mercedes-benz-clk-gtr', car: 'CLK', locked: false, star: 5, upgStar: 5}],
  });
  clkState.cars[0].maxStars = 5;
  const clkCat = {
    'mercedes-benz-clk-gtr': {
      ...catalog['car-max'],
      car_id: 'mercedes-benz-clk-gtr',
      max_stars: 5,
      raw: {...catalog['car-max'].raw},
    },
  };
  const el = goldMaxConfigurationEligibility(clkState.cars[0], clkCat);
  assert.equal(el.ok, false);
  assert.match(el.reasons.join(','), /deferred_insufficient/);
});

test('confirmGoldMaxConfigurations writes max parts with operator provenance and archives history without current', () => {
  const {state, car} = maxCar();
  assert.equal(car.current, null);
  assert.equal(car.history.length, 0);
  const beforeRev = car.revision;
  const result = confirmGoldMaxConfigurations(state, ['car-max'], catalog);
  assert.equal(result.confirmed.length, 1);
  const next = result.state.cars[0];
  assert.equal(next.configurationConfirmation?.kind, GOLD_MAX_OPERATOR_PROVENANCE);
  assert.ok(isGoldMaxPartsMatch(next.parts, catalog['car-max']));
  assert.equal(next.raw.star, 3);
  assert.equal(next.raw.upgStar, 3);
  assert.ok(next.revision > beforeRev);
  assert.ok(next.history.length >= 1);
  assert.equal(next.history[0].configuration.parts && Object.keys(next.history[0].configuration.parts).length >= 0, true);
  assert.equal(next.status, 'missing');
});

test('acceptance tooling uses separate provenance kind', () => {
  const {state} = maxCar();
  const result = confirmGoldMaxConfigurations(state, ['car-max'], catalog, {
    provenanceKind: GOLD_MAX_ACCEPTANCE_PROVENANCE,
  });
  assert.equal(result.state.cars[0].configurationConfirmation.kind, GOLD_MAX_ACCEPTANCE_PROVENANCE);
});

test('idempotent repeated confirmation and conflict rejection', () => {
  const {state} = maxCar();
  const first = confirmGoldMaxConfigurations(state, ['car-max'], catalog);
  const rev1 = first.state.cars[0].revision;
  const second = confirmGoldMaxConfigurations(first.state, ['car-max'], catalog);
  assert.deepEqual(second.confirmed, []);
  assert.equal(second.idempotent.length, 1);
  assert.equal(second.state.cars[0].revision, rev1);

  const conflicted = structuredClone(state);
  conflicted.cars[0].parts = {nitro: {stage: 1, common: 0, rare: 0, epic: 0}};
  const rejected = confirmGoldMaxConfigurations(conflicted, ['car-max'], catalog);
  assert.equal(rejected.confirmed.length, 0);
  assert.equal(rejected.rejected.length, 1);
  assert.equal(conflicted.cars[0].parts.nitro.stage, 1);
});

test('updateParts archives configuration history even without current observation', () => {
  const {state} = maxCar();
  const next = updateParts(state, 'car-max', {nitro: {stage: 1, common: 0, rare: 0, epic: 0}}, {});
  assert.equal(next.cars[0].history.length, 1);
  assert.equal(next.cars[0].history[0].data, null);
  assert.ok(next.cars[0].history[0].configuration);
});

test('investment after gold-max confirm yields zero remaining standard credits when schedule covered', () => {
  const {state} = maxCar();
  const {state: next} = confirmGoldMaxConfigurations(state, ['car-max'], catalog);
  const car = next.cars[0];
  const inv = investment(car, catalog['car-max']);
  assert.equal(inv.remaining, 0);
  assert.ok(inv.installed > 0);
  const br = investmentBreakdown(car, catalog['car-max']);
  assert.equal(br.credits.remaining, 0);
  assert.equal(br.eip.remaining, 0);
  assert.match(br.basis, /configuration_confirmed/);
  const cov = investmentCoverage([car], catalog);
  assert.equal(cov.exact_installed_remaining_complete, 1);
  assert.equal(cov.gold_max_configuration_confirmed, 1);
});

test('zero-EIP-slot standard-max path is eligible when catalog confirms zero epic slots', () => {
  const {state, car} = maxCar({raw: {star: 2, upgStar: 2}, maxStars: 2}, 'car-zero-eip');
  assert.equal(catalogConfirmedZeroEipSlots(zeroEipCatalog['car-zero-eip']), true);
  assert.equal(goldMaxConfigurationEligibility(car, zeroEipCatalog).ok, true);
  const result = confirmGoldMaxConfigurations(state, ['car-zero-eip'], zeroEipCatalog);
  assert.equal(result.confirmed.length, 1);
  assert.equal(result.state.cars[0].parts.nitro.epic, 0);
  assert.equal(investment(result.state.cars[0], zeroEipCatalog['car-zero-eip']).remaining, 0);
});

test('hasContradictoryGoldMaxParts detects non-matching known counts', () => {
  const parts = maxPartsFromReference(catalog['car-max']);
  assert.equal(hasContradictoryGoldMaxParts(parts, catalog['car-max']), false);
  parts.nitro.stage = 1;
  assert.equal(hasContradictoryGoldMaxParts(parts, catalog['car-max']), true);
});
