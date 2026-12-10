import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {
  partsThroughProfile,
  selectedProfileEligibility,
  confirmSelectedProfiles,
  PROFILE_OPERATOR_PROVENANCE,
  PROFILE_ACCEPTANCE_PROVENANCE,
  EIP_STATES,
} from '../src/selected-profile-config.js';
import {investment, investmentBreakdown, investmentCoverage, referenceProfileToMax, referenceStockToProfile} from '../src/analytics.js';
import {promoteAcceptanceToOperatorConfirmation, isAcceptanceToolingProvenance} from '../src/confirmation-provenance.js';

const catalog = {
  'car-mid': {
    car_id: 'car-mid',
    max_stars: 4,
    max_stats: {rank: 4000, top_speed_mph: 220, acceleration: 90, handling: 80, nitro: 70},
    stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30},
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 2},
      {metric: 'nitro', kind: 'stage', slot: 3, credits: 300, required_stars: 3},
      {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
      {metric: 'nitro', kind: 'rare', slot: 1, credits: 75, required_stars: 2},
      {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 2},
      {metric: 'nitro', kind: 'epic', slot: 2, credits: 250, required_stars: 4},
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
    ],
    raw: {upgrade_costs_complete: true},
  },
};
catalog['car-mid'].raw.upgrade_costs = catalog['car-mid'].upgrade_costs;

function midCar(overrides = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: 'car-mid',
      car: 'Mid Car',
      locked: false,
      star: 4,
      upgStar: 2,
      evo: false,
      oc: false,
      ...(overrides.raw || {}),
    }],
  });
  const car = state.cars[0];
  car.maxStars = overrides.maxStars ?? 4;
  if (overrides.parts) car.parts = overrides.parts;
  return {state, car};
}

test('partsThroughProfile respects profile star limit and EIP states', () => {
  const all = partsThroughProfile(catalog['car-mid'], 2, 'all_installed');
  assert.equal(all.nitro.stage, 2);
  assert.equal(all.nitro.common, 1);
  assert.equal(all.nitro.rare, 1);
  assert.equal(all.nitro.epic, 1);
  assert.equal(all.nitro.stage !== 3, true);

  const none = partsThroughProfile(catalog['car-mid'], 2, 'none_installed');
  assert.equal(none.nitro.epic, 0);
  assert.equal(none.nitro.stage, 2);

  const unk = partsThroughProfile(catalog['car-mid'], 2, 'unknown');
  assert.equal(unk.nitro.stage, 2);
  assert.equal(unk.nitro.epic, null);
});

test('eligibility requires positive selected profile below gold-max path and complete schedule', () => {
  const {car} = midCar();
  assert.equal(selectedProfileEligibility(car, catalog).ok, true);

  const stock = midCar({raw: {upgStar: 0}}).car;
  assert.equal(selectedProfileEligibility(stock, catalog).ok, false);

  const maxed = midCar({raw: {star: 4, upgStar: 4}}).car;
  assert.equal(selectedProfileEligibility(maxed, catalog).ok, false);
});

test('confirm with none_installed and all_installed; unknown does not yield exact remaining', () => {
  const {state} = midCar();
  const none = confirmSelectedProfiles(state, [{id: 'car-mid', eipState: 'none_installed'}], catalog);
  assert.equal(none.confirmed.length, 1);
  const carNone = none.state.cars[0];
  assert.equal(carNone.configurationConfirmation.kind, PROFILE_OPERATOR_PROVENANCE);
  assert.equal(carNone.configurationConfirmation.selected_profile, 2);
  assert.equal(carNone.parts.nitro.epic, 0);
  assert.ok(carNone.history.length >= 1);
  const invNone = investment(carNone, catalog['car-mid']);
  assert.ok(invNone.remaining != null);
  assert.ok(invNone.remaining > 0);

  const {state: s2} = midCar();
  const unk = confirmSelectedProfiles(s2, [{id: 'car-mid', eipState: 'unknown'}], catalog);
  const carUnk = unk.state.cars[0];
  assert.equal(carUnk.parts.nitro.epic, null);
  assert.equal(investment(carUnk, catalog['car-mid']).remaining, null);
  assert.equal(investmentCoverage([carUnk], catalog).exact_installed_remaining_complete, 0);
});

test('acceptance provenance, idempotence, conflict rejection', () => {
  const {state} = midCar();
  const first = confirmSelectedProfiles(state, [{id: 'car-mid', eipState: 'none_installed'}], catalog, {
    provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE,
  });
  assert.equal(first.state.cars[0].configurationConfirmation.kind, PROFILE_ACCEPTANCE_PROVENANCE);
  const second = confirmSelectedProfiles(first.state, [{id: 'car-mid', eipState: 'none_installed'}], catalog, {
    provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE,
  });
  assert.equal(second.idempotent.length, 1);

  const conflicted = structuredClone(state);
  conflicted.cars[0].parts = {nitro: {stage: 1, common: 0, rare: 0, epic: 0}};
  const rejected = confirmSelectedProfiles(conflicted, [{id: 'car-mid', eipState: 'none_installed'}], catalog);
  assert.equal(rejected.rejected.length, 1);
});

test('investment distinguishes within-profile installed vs future-to-max costs', () => {
  const {state} = midCar();
  const {state: next} = confirmSelectedProfiles(state, [{id: 'car-mid', eipState: 'all_installed'}], catalog);
  const car = next.cars[0];
  const br = investmentBreakdown(car, catalog['car-mid']);
  assert.match(br.basis, /configuration_confirmed/);
  assert.equal(br.eip.installed >= 1, true);
  const future = referenceProfileToMax(catalog['car-mid'], 2);
  const within = referenceStockToProfile(catalog['car-mid'], 2);
  assert.ok(future > 0);
  assert.ok(within > 0);
  assert.equal(investment(car, catalog['car-mid']).remaining, future);
  const cov = investmentCoverage([car], catalog);
  assert.equal(cov.selected_profile_configuration_confirmed, 1);
});

test('operator reconfirm from acceptance does not rewrite parts', () => {
  const {state} = midCar();
  const accepted = confirmSelectedProfiles(state, [{id: 'car-mid', eipState: 'none_installed'}], catalog, {
    provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE,
  });
  assert.ok(isAcceptanceToolingProvenance(accepted.state.cars[0].configurationConfirmation.kind));
  const parts = structuredClone(accepted.state.cars[0].parts);
  const promoted = promoteAcceptanceToOperatorConfirmation(accepted.state, ['car-mid']);
  assert.equal(promoted.promoted.length, 1);
  assert.equal(promoted.state.cars[0].configurationConfirmation.kind, PROFILE_OPERATOR_PROVENANCE);
  assert.deepEqual(promoted.state.cars[0].parts, parts);
});

test('EIP_STATES enumerates supported values', () => {
  assert.deepEqual([...EIP_STATES].sort(), ['all_installed', 'none_installed', 'unknown'].sort());
});
