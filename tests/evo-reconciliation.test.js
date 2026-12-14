/**
 * Stage F: personal EVO reconciliation planner and explicit recording.
 * Synthetic Shelby fixtures only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EVO_RECONCILIATION_STATUSES,
  EVO_RECONCILIATION_STEPS,
  confirmEvoGoldMaxReconciliation,
  evoReconciliationDraft,
  evoReconciliationRow,
  evoReconciliationStatusLabel,
  evoReconciliationStepText,
  inEvoReconciliationCohort,
  planEvoReconciliation,
  recordEvoConfiguration,
} from '../src/evo-reconciliation.js';
import {confirmGoldMaxConfigurations, goldMaxConfigurationEligibility} from '../src/gold-max-config.js';
import {createEvoConfiguration, setEquipped, setOwnership} from '../src/evo-configuration.js';
import {selectEvoProvider} from '../src/evo-editor.js';
import {evoReviewItems} from '../src/evo-review.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  goldParts,
  shelbyBundle,
  shelbyCar,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

const GATED_ID = 'mclaren-p1';
const NO_REF_ID = 'synthetic-no-reference';
const index = {
  ...shelbyEvoIndex(),
  [GATED_ID]: {car_id: GATED_ID, bundles: {asec: null, a9garage: shelbyBundle()}, compatibility: {status: 'a9_only'}},
};
const lookup = (carId) => index[carId] ?? null;

function catalogFor(...ids) {
  return Object.fromEntries(ids.map((id) => [id, {...shelbyReference(), car_id: id}]));
}

function flagCar(carId, {parts = goldParts(), raw = {}, evoConfiguration = null} = {}) {
  const car = shelbyCar({evoConfiguration, raw: {carId, car: `Synthetic ${carId}`, ...raw}});
  car.parts = parts;
  car.history = [];
  return car;
}

function stateWith(cars) {
  return {schema: 'garageledger-1', cars, imports: [], catalog: {}};
}

test('cohort is the historical flag or a saved configuration — capability alone is not enough', () => {
  assert.equal(inEvoReconciliationCohort(flagCar(SHELBY_ID)), true);
  assert.equal(inEvoReconciliationCohort(flagCar('x', {raw: {evo: false}, evoConfiguration: createEvoConfiguration({carId: 'x'})})), true);
  assert.equal(inEvoReconciliationCohort(flagCar('x', {raw: {evo: false, evo_supported: true}})), false);
  const inactive = {...flagCar(SHELBY_ID), active: false};
  assert.equal(planEvoReconciliation([inactive], catalogFor(SHELBY_ID), {lookup}).rows.length, 0);
});

test('flag-only car: nothing is inferred from raw.evo, legacy evoParts, or the imported rank', () => {
  const car = flagCar(SHELBY_ID, {raw: {manualRank: 3048}});
  car.evoParts = {engine: 'Cast Iron', drivetrain: 'Heavyweight DT'};
  const row = evoReconciliationRow(car, catalogFor(SHELBY_ID), {lookup});
  assert.deepEqual(row.steps, ['provider_unselected', 'components_unrecorded', 'active_mode_unrecorded']);
  assert.equal(row.status, 'needs_review');
  assert.equal(row.tier, 'usable_reference');
  assert.equal(row.equipped.recorded, 0);
  assert.equal(row.equipped.unknown, 5);
  assert.deepEqual(row.ownership, {owned: 0, unowned: 0, unknown: 0});
  assert.equal(row.unlock, 'unknown');
  assert.equal(row.tuned.calculable, false);
  assert.equal(row.importedRank, 3048);
  const draft = evoReconciliationDraft(car, catalogFor(SHELBY_ID), {lookup});
  assert.deepEqual(Object.values(draft.equipped), [null, null, null, null, null]);
  assert.equal(draft.active_mode, 'standard');
});

test('complete saved Shelby resolves to the calculable 2698 tuned rank', () => {
  const row = evoReconciliationRow(shelbyCar(), catalogFor(SHELBY_ID), {lookup});
  assert.equal(row.status, 'calculable');
  assert.equal(row.tier, 'resolved');
  assert.equal(row.tuned.rank, 2698);
  assert.deepEqual(row.steps, []);
  assert.equal(row.provider, 'asec');
  assert.deepEqual({stock: row.equipped.stock, non_stock: row.equipped.non_stock}, {stock: 3, non_stock: 2});
});

test('stock and unknown stay distinct; incomplete EVO Tuned withholds the tuned rank', () => {
  const config = shelbyEvoConfiguration({equipped: {...CAST_IRON_EQUIPPED, engine: null, drivetrain: null}});
  const row = evoReconciliationRow(shelbyCar({evoConfiguration: config}), catalogFor(SHELBY_ID), {lookup});
  assert.equal(row.equipped.stock, 3);
  assert.equal(row.equipped.unknown, 2);
  assert.ok(row.steps.includes('components_unrecorded'));
  assert.equal(row.tuned.calculable, false);
  assert.equal(row.tuned.reason, 'evo_configuration_incomplete');
  assert.equal(row.status, 'needs_review');
});

test('ownership: unrecorded is unknown, never unowned', () => {
  let config = shelbyEvoConfiguration({ownership: {engine: 'unowned', drivetrain: 'owned'}});
  config = setEquipped(config, 'specialPack', null);
  const row = evoReconciliationRow(shelbyCar({evoConfiguration: config}), catalogFor(SHELBY_ID), {lookup});
  assert.deepEqual(row.ownership, {owned: 1, unowned: 1, unknown: 2});
});

test('A9-only policy-gated vehicles are blocked; no reference is blocked; gold-max stays independent', () => {
  const gated = evoReconciliationRow(flagCar(GATED_ID), catalogFor(GATED_ID), {lookup});
  assert.equal(gated.reference.gated, true);
  assert.deepEqual(gated.reference.usable_providers, []);
  assert.equal(gated.next, 'provider_gated');
  assert.equal(gated.status, 'blocked');
  assert.equal(gated.tier, 'policy_gated');
  assert.equal(gated.goldMax.recorded, true);

  const none = evoReconciliationRow(flagCar(NO_REF_ID, {parts: {}}), catalogFor(NO_REF_ID), {lookup});
  assert.equal(none.next, 'reference_unavailable');
  assert.equal(none.status, 'blocked');
  assert.equal(none.tier, 'no_reference');
  assert.ok(none.steps.includes('gold_max_unrecorded'));
  assert.equal(none.goldMax.confirmable, true);
});

test('saved selection pinned to an unavailable release reports release_unavailable', () => {
  const config = shelbyEvoConfiguration();
  config.reference_selection = {...config.reference_selection, release_id: '999'};
  const row = evoReconciliationRow(shelbyCar({evoConfiguration: config}), catalogFor(SHELBY_ID), {lookup});
  assert.ok(row.steps.includes('release_unavailable'));
  assert.equal(row.tuned.reason, 'evo_reference_release_unavailable');
  assert.equal(row.status, 'needs_review');
});

test('an explicit Standard decision is resolved without inventing components', () => {
  const config = shelbyEvoConfiguration({activeMode: 'standard', provider: null, equipped: {}});
  const row = evoReconciliationRow(shelbyCar({evoConfiguration: config}), catalogFor(SHELBY_ID), {lookup});
  assert.equal(row.status, 'standard_recorded');
  assert.equal(row.tier, 'resolved');
  assert.equal(row.equipped.unknown, 5);
});

test('queue order: usable compatible references first, then blocked gold-max, gated, no reference, resolved', () => {
  const blockedGold = flagCar('synthetic-blocked-gold', {raw: {star: 4}, parts: {}});
  index['synthetic-blocked-gold'] = index[SHELBY_ID];
  const cars = [
    shelbyCar(),
    flagCar(NO_REF_ID),
    flagCar(GATED_ID),
    blockedGold,
    flagCar('synthetic-usable', {parts: {}}),
  ];
  index['synthetic-usable'] = index[SHELBY_ID];
  const plan = planEvoReconciliation(cars, catalogFor(SHELBY_ID, NO_REF_ID, GATED_ID, 'synthetic-blocked-gold', 'synthetic-usable'), {lookup});
  assert.deepEqual(plan.rows.map((row) => row.tier), [
    'usable_reference',
    'usable_reference_gold_max_blocked',
    'policy_gated',
    'no_reference',
    'resolved',
  ]);
  assert.deepEqual(plan.rows.map((row) => row.carId), ['synthetic-usable', 'synthetic-blocked-gold', GATED_ID, NO_REF_ID, SHELBY_ID]);
  const {summary} = plan;
  assert.equal(summary.cohort, 5);
  assert.equal(summary.calculable_tuned, 1);
  assert.equal(summary.unresolved, 4);
  assert.equal(summary.eligibility.policy_gated, 1);
  assert.equal(summary.eligibility.no_reference, 1);
  assert.equal(summary.provider.asec, 1);
  assert.equal(summary.active_mode.unrecorded, 4);
  delete index['synthetic-blocked-gold'];
  delete index['synthetic-usable'];
});

test('recordEvoConfiguration writes the working copy only and keeps legacy evidence', () => {
  const car = flagCar(SHELBY_ID, {raw: {manualRank: 3048}});
  car.evoParts = {legacy: 'free text'};
  const state = stateWith([car]);
  const before = JSON.stringify(state);
  let draft = evoReconciliationDraft(car, catalogFor(SHELBY_ID), {lookup});
  const picked = selectEvoProvider(draft, {carId: SHELBY_ID, provider: 'asec', bundles: index[SHELBY_ID].bundles});
  assert.equal(picked.ok, true);
  draft = setEquipped(picked.draft, 'nitroSys', 'nitroSys_stock');
  draft = setOwnership(draft, 'nitroSys', 'nitroSys_stock', 'owned');

  const result = recordEvoConfiguration(state, SHELBY_ID, draft);
  assert.equal(result.changed, true);
  assert.equal(JSON.stringify(state), before, 'input state untouched');
  const saved = result.state.cars[0];
  assert.equal(saved.evo_configuration.reference_selection.provider, 'asec');
  assert.equal(saved.evo_configuration.equipped.nitroSys, 'nitroSys_stock');
  assert.equal(saved.evo_configuration.equipped.engine, null);
  assert.equal(saved.evo_configuration.incomplete, false, 'Standard mode is not incomplete');
  assert.deepEqual(saved.parts, car.parts);
  assert.deepEqual(saved.evoParts, {legacy: 'free text'});
  assert.equal(saved.raw.evo, true);
  assert.equal(saved.raw.manualRank, 3048);
  assert.equal(saved.revision, car.revision + 1);
  assert.equal(saved.history.length, 1);

  assert.equal(recordEvoConfiguration(result.state, SHELBY_ID, saved.evo_configuration).changed, false);
  assert.throws(() => recordEvoConfiguration(state, SHELBY_ID, {...draft, car_id: 'other'}), /different vehicle/);
  assert.throws(() => recordEvoConfiguration(state, SHELBY_ID, {car_id: SHELBY_ID}), /schema required/);
});

test('EVO gold-max reconciliation reuses the Stage C package with explicit operator provenance', () => {
  const car = flagCar(SHELBY_ID, {parts: {}, raw: {manualRank: 3048}});
  const state = stateWith([car]);
  const catalog = catalogFor(SHELBY_ID);

  const standard = confirmGoldMaxConfigurations(state, [SHELBY_ID], catalog);
  assert.equal(standard.confirmed.length, 0);
  assert.deepEqual(standard.rejected[0].reasons.sort(), ['evo_modifier', 'manual_rank_present']);

  const evo = confirmEvoGoldMaxReconciliation(state, [SHELBY_ID], catalog);
  assert.deepEqual(evo.confirmed, [SHELBY_ID]);
  const saved = evo.state.cars[0];
  assert.deepEqual(saved.parts, goldParts());
  assert.equal(saved.configurationConfirmation.kind, 'user_confirmed_gold_max_configuration');
  assert.equal(saved.configurationConfirmation.evo_reconciliation, true);
  assert.equal(saved.evo_configuration, undefined, 'EVO components untouched');
  assert.equal(saved.raw.evo, true);
  assert.equal(evoReconciliationRow(saved, catalog, {lookup}).goldMax.recorded, true);

  const plain = {...flagCar('plain', {parts: {}}), raw: {...flagCar('plain').raw, evo: false, manualRank: null}};
  const nonCohort = goldMaxConfigurationEligibility(plain, catalogFor('plain'), {evoReconciliation: true});
  assert.ok(nonCohort.reasons.includes('not_evo_cohort'));

  const conflicting = flagCar(SHELBY_ID, {parts: {...goldParts(), nitro: {stage: 3, common: 5, rare: 5, epic: 2}}});
  const rejected = confirmEvoGoldMaxReconciliation(stateWith([conflicting]), [SHELBY_ID], catalog);
  assert.deepEqual(rejected.rejected[0].reasons, ['conflicting_installed_parts']);
});

test('step and status text are player-facing and exhaustive', () => {
  for (const kind of EVO_RECONCILIATION_STEPS) assert.doesNotMatch(evoReconciliationStepText(kind), /_/);
  for (const status of EVO_RECONCILIATION_STATUSES) assert.doesNotMatch(evoReconciliationStatusLabel(status), /_/);
  assert.throws(() => evoReconciliationStepText('nope'), /Unknown EVO reconciliation step/);
  assert.throws(() => evoReconciliationStatusLabel('nope'), /Unknown EVO reconciliation status/);
});

test('Import & Review EVO items follow the reconciliation priority', () => {
  const items = evoReviewItems(
    [flagCar(NO_REF_ID, {evoConfiguration: null}), flagCar(GATED_ID), flagCar(SHELBY_ID)],
    catalogFor(SHELBY_ID, NO_REF_ID, GATED_ID),
    {lookup},
  );
  assert.deepEqual(items.map((item) => item.carId), [SHELBY_ID, GATED_ID, NO_REF_ID]);
  assert.equal(items[0].reconciliation.next, 'provider_unselected');
});

test('UI wiring reuses Garage Completion and Import & Review without a new workspace', () => {
  const completion = fs.readFileSync(new URL('../src/GarageCompletion.jsx', import.meta.url), 'utf8');
  assert.match(completion, /categoryFilter === 'evo_configuration_review' && \(\s*<EvoReconciliationPanel/);
  const panel = fs.readFileSync(new URL('../src/EvoReconciliationPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /recordEvoConfiguration\(/);
  assert.match(panel, /confirmEvoGoldMaxReconciliation\(/);
  assert.match(panel, /Save changes for a durable PostgreSQL write/);
  assert.match(panel, /<option value="">Not recorded<\/option>/);
  assert.match(panel, /<option value="unknown">Unknown<\/option>/);
  const review = fs.readFileSync(new URL('../src/ImportReview.jsx', import.meta.url), 'utf8');
  assert.match(review, /Open EVO reconciliation/);
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /onOnboarding=\{\(\)=>nav\('Import & Review'\)\} onReviewEvo=/);
  assert.match(main, /initialCategory=\{completionCategory\}/);
  assert.match(main, /onOpenEvoReconciliation=/);
  const pages = fs.readFileSync(new URL('../src/app-routes.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pages, /Reconciliation/i);
});
