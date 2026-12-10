import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest} from '../src/model.js';
import {
  noEipPartsFromReference,
  isNoEipPartsMatch,
  noEipConfigurationEligibility,
  confirmNoEipConfigurations,
  NO_EIP_OPERATOR_PROVENANCE,
  NO_EIP_ACCEPTANCE_PROVENANCE,
  applicableEipSlotsFromReference,
} from '../src/no-eip-config.js';
import {promoteAcceptanceToOperatorConfirmation, isAcceptanceToolingProvenance, isOperatorProvenance} from '../src/confirmation-provenance.js';
import {investment, investmentBreakdown, investmentCoverage} from '../src/analytics.js';

const catalog = {
  'car-noe': {
    car_id: 'car-noe',
    max_stars: 3,
    max_stats: {rank: 3000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60},
    no_eip_stats: {rank: 2800, top_speed_mph: 190, acceleration: 75, handling: 65, nitro: 55},
    upgrade_costs_complete: true,
    upgrade_costs: [
      {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 2},
      {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
      {metric: 'nitro', kind: 'rare', slot: 1, credits: 75, required_stars: 2},
      {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 3},
      {metric: 'top_speed', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'top_speed', kind: 'epic', slot: 1, credits: 200, required_stars: 3},
      {metric: 'acceleration', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      {metric: 'handling', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
    ],
    star_profiles: {
      3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 1}},
    },
    raw: {upgrade_costs_complete: true, star_profiles: {3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 1}}}},
  },
};
catalog['car-noe'].raw.upgrade_costs = catalog['car-noe'].upgrade_costs;

function noeCar(overrides = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: 'car-noe',
      car: 'No EIP Car',
      locked: false,
      star: 3,
      upgStar: 3,
      noEip: true,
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

test('noEipPartsFromReference maxes stage/common/rare and forces epic installed to zero', () => {
  const parts = noEipPartsFromReference(catalog['car-noe']);
  assert.equal(parts.nitro.stage, 2);
  assert.equal(parts.nitro.common, 1);
  assert.equal(parts.nitro.rare, 1);
  assert.equal(parts.nitro.epic, 0);
  assert.equal(parts.top_speed.epic, 0);
  const applicable = applicableEipSlotsFromReference(catalog['car-noe']);
  assert.equal(applicable.nitro, 1);
  assert.equal(applicable.top_speed, 1);
});

test('eligibility requires noEip flag and defers C7.R', () => {
  const {car} = noeCar();
  assert.equal(noEipConfigurationEligibility(car, catalog).ok, true);

  const noFlag = noeCar({raw: {noEip: false}}).car;
  assert.equal(noEipConfigurationEligibility(noFlag, catalog).ok, false);

  const clkState = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'chevrolet-corvette-c7-r', car: 'C7R', locked: false, star: 5, upgStar: 5, noEip: true}],
  });
  clkState.cars[0].maxStars = 5;
  const clkCat = {'chevrolet-corvette-c7-r': {...catalog['car-noe'], car_id: 'chevrolet-corvette-c7-r', max_stars: 5, raw: {...catalog['car-noe'].raw}}};
  const el = noEipConfigurationEligibility(clkState.cars[0], clkCat);
  assert.equal(el.ok, false);
  assert.match(el.reasons.join(','), /deferred_insufficient/);
});

test('confirm writes no-EIP parts with provenance and distinguishes applicable vs installed EIP', () => {
  const {state} = noeCar();
  const result = confirmNoEipConfigurations(state, ['car-noe'], catalog);
  assert.equal(result.confirmed.length, 1);
  const next = result.state.cars[0];
  assert.equal(next.configurationConfirmation.kind, NO_EIP_OPERATOR_PROVENANCE);
  assert.ok(isNoEipPartsMatch(next.parts, catalog['car-noe']));
  assert.equal(next.parts.nitro.epic, 0);
  assert.equal(next.configurationConfirmation.applicable_eip_slots.nitro, 1);
  assert.equal(next.configurationConfirmation.catalog_confirmed_zero_eip_slots, false);
  assert.ok(next.history.length >= 1);
});

test('acceptance provenance and idempotence and conflicts', () => {
  const {state} = noeCar();
  const first = confirmNoEipConfigurations(state, ['car-noe'], catalog, {provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE});
  assert.equal(first.state.cars[0].configurationConfirmation.kind, NO_EIP_ACCEPTANCE_PROVENANCE);
  const second = confirmNoEipConfigurations(first.state, ['car-noe'], catalog, {provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE});
  assert.equal(second.idempotent.length, 1);

  const conflicted = structuredClone(state);
  conflicted.cars[0].parts = {nitro: {stage: 1, common: 0, rare: 0, epic: 0}};
  const rejected = confirmNoEipConfigurations(conflicted, ['car-noe'], catalog);
  assert.equal(rejected.rejected.length, 1);
});

test('investment after no-EIP confirm: remaining epic costs nonzero while installed epic is zero', () => {
  const {state} = noeCar();
  const {state: next} = confirmNoEipConfigurations(state, ['car-noe'], catalog);
  const car = next.cars[0];
  const inv = investment(car, catalog['car-noe']);
  assert.ok(inv.remaining > 0);
  assert.ok(inv.installed > 0);
  const br = investmentBreakdown(car, catalog['car-noe']);
  assert.equal(br.eip.installed, 0);
  assert.equal(br.eip.remaining, 2);
  assert.equal(br.import_parts.installed.epic, 0);
  assert.ok(br.import_parts.remaining.epic >= 1);
  const cov = investmentCoverage([car], catalog);
  assert.equal(cov.no_eip_configuration_confirmed, 1);
});

test('promoteAcceptanceToOperatorConfirmation requires explicit promote and does not rewrite parts', () => {
  const {state} = noeCar();
  const accepted = confirmNoEipConfigurations(state, ['car-noe'], catalog, {provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE});
  assert.ok(isAcceptanceToolingProvenance(accepted.state.cars[0].configurationConfirmation?.kind));
  const partsBefore = structuredClone(accepted.state.cars[0].parts);
  const promoted = promoteAcceptanceToOperatorConfirmation(accepted.state, ['car-noe']);
  assert.equal(promoted.promoted.length, 1);
  assert.ok(isOperatorProvenance(promoted.state.cars[0].configurationConfirmation?.kind));
  assert.equal(promoted.state.cars[0].configurationConfirmation.kind, NO_EIP_OPERATOR_PROVENANCE);
  assert.equal(promoted.state.cars[0].configurationConfirmation.promoted_from, NO_EIP_ACCEPTANCE_PROVENANCE);
  assert.deepEqual(promoted.state.cars[0].parts, partsBefore);
  assert.equal(promoted.state.cars[0].revision, accepted.state.cars[0].revision);
});
