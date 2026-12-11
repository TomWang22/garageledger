import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save, updateBlueprintInventory} from '../src/model.js';
import {inventoryCompatible, recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {compatibleQuickCandidate} from '../src/collection-display.js';
import {recordConfiguration} from '../src/configuration-editor.js';
import {candidateFields, parseCard} from '../src/display-capture.js';
import {exportGarageledgerState, exportParityReport, planNormalizedWrite} from '../server/personal-store.mjs';

const now = '2026-12-11T08:30:00.000Z';
const cars = [
  {carId: 'coupe', car: 'Coupe', star: 2, upgStar: 0, locked: false},
  {carId: 'key', car: 'Key car', star: 1, locked: true},
];
const ownership = {a9garage_export: 1, cars};
const backupRestore = state => ingest(empty(), JSON.parse(JSON.stringify(state)));

function garage() {
  const state = ingest(empty(), ownership);
  const car = state.cars[0];
  state.catalog.coupe = {release_id: 'performance:1'};
  car.revision = 3;
  car.configurationConfirmation = {kind: 'user_confirmed_stock', selected_profile: 0};
  car.quickCandidate = {revision: 3, profile: 0, release: 'performance:1', stats: {rank: 1000}};
  car.importCandidate = {revision: 2, stats: {rank: 999}};
  car.displayCapture = {
    revision: 3, captured_at: now,
    parsed: parseCard('TOP SPEED (MPH) 100 101 ACCELERATION 20 21 HANDLING 30 31 NITRO 40 41'),
  };
  return state;
}

test('a wallet-only workspace edit leaves current and stale evidence exactly as recorded', () => {
  const state = garage();
  const before = structuredClone(state);
  const saved = backupRestore(updateBlueprintInventory(state, 'coupe', {balance: 0, keyOwned: false}, now));
  assert.deepEqual(state, before);
  const car = saved.cars[0];
  assert.deepEqual(compatibleQuickCandidate(car, saved.catalog), before.cars[0].quickCandidate);
  assert.equal(candidateFields(car).top_speed_mph, 101);
  assert.deepEqual(car.blueprintInventory, {
    balance: 0, observedStars: 2, recordedAt: now, provenance: 'operator_manual', keyOwned: false,
  });
  assert.equal(inventoryCompatible(car), true);
  const {blueprintInventory, blueprintInventoryObservedLocked, ...untouched} = car;
  assert.deepEqual({...saved, cars: [untouched, saved.cars[1]]}, before);
  assert.throws(() => updateBlueprintInventory(state, 'missing', {balance: 0}), /car unavailable/i);
});

test('locked key-only entry survives backup and ownership reimport without creating other wallets', () => {
  const state = garage();
  const car = state.cars[1];
  const recorded = recordBlueprintInventory(car, {keyOwned: true}, now);
  const withKey = updateBlueprintInventory(state, 'key', {keyOwned: true}, now);
  const restored = ingest(backupRestore(withKey), ownership);
  assert.deepEqual(restored.cars[1], recorded);
  assert.equal(Object.hasOwn(restored.cars[0], 'blueprintInventory'), false);
});

test('configuration and manual stat edits retain the wallet and its ownership context', () => {
  const state = garage();
  state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 12}, now);
  const config = recordConfiguration(state, 'coupe', {profile: 1, parts: {handling: {stage: 1}}});
  const restored = backupRestore(save(config, 'coupe', {stars: 2, rank: 1001})).cars[0];
  assert.deepEqual(restored.blueprintInventory, state.cars[0].blueprintInventory);
  assert.equal(inventoryCompatible(restored), true);
});

test('normalized projection deliberately retains both wallet fields, including a stale lock snapshot', () => {
  const state = garage();
  state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 0, keyOwned: false}, now);
  const changed = ingest(state, {...ownership, cars: [{...cars[0], star: 3}, cars[1]]});
  const plan = planNormalizedWrite('owner', changed);
  assert.ok(!plan.unsupported.some(({field}) => field.startsWith('blueprintInventory')));
  const restored = exportGarageledgerState(plan);
  assert.deepEqual(restored.cars[0].blueprintInventory, state.cars[0].blueprintInventory);
  assert.equal(restored.cars[0].blueprintInventoryObservedLocked, null);
  assert.equal(inventoryCompatible(ingest(restored, ownership).cars[0]), false);
  assert.equal(Object.hasOwn(restored.cars[1], 'blueprintInventory'), false);
});

test('migration parity reports missing inventory, changed balance, or a reconstructed lock snapshot', () => {
  const state = garage();
  state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 0, keyOwned: false}, now);
  for (const corrupt of [
    c => { delete c.blueprintInventory; },
    c => { c.blueprintInventory.balance = null; },
    c => { c.blueprintInventoryObservedLocked = null; },
  ]) {
    const restored = backupRestore(state);
    corrupt(restored.cars[0]);
    const report = exportParityReport(state, restored);
    assert.equal(report.ok, false);
    assert.match(report.issues.join(';'), /coupe.*blueprintInventory/);
  }
});

test('normalized reload keeps candidate provenance and never stamps an undated revision as current', () => {
  const state = garage();
  delete state.cars[0].quickCandidate.revision;
  const plan = planNormalizedWrite('owner', state);
  assert.equal(plan.vehicles[0].candidates[0].target_revision, null);
  const car = exportGarageledgerState(plan).cars[0];
  assert.deepEqual(car.quickCandidate, state.cars[0].quickCandidate);
  assert.equal(compatibleQuickCandidate(car, state.catalog), null);
  assert.deepEqual(car.importCandidate, state.cars[0].importCandidate);
  assert.deepEqual(car.displayCapture, state.cars[0].displayCapture);
  assert.equal(Object.hasOwn(car, 'acquisitionCandidate'), false);
});

test('pre-wallet normalized rows retain their original evidence and ignore superseded candidates', () => {
  const state = garage();
  const dump = planNormalizedWrite('owner', state);
  const row = dump.vehicles[0].candidates[0];
  row.legacy_payload = state.cars[0].quickCandidate;
  dump.vehicles[0].candidates.push({...row, status: 'stale', legacy_payload: {revision: 0}});
  assert.deepEqual(exportGarageledgerState(dump).cars[0].quickCandidate, state.cars[0].quickCandidate);
});
