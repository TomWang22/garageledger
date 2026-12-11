import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAcquisitionCandidates} from '../src/acquisition-reconcile.js';
import {applyConfirmedReviews} from '../src/acquisition-review.js';
import {inventoryCompatible, recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {resolveBlueprintProgression} from '../src/blueprint-progression.js';
import {parseBpString} from '../src/blueprint-schedule.js';
import {currentLockedCars, empty, ingest, save} from '../src/model.js';
import {applyCatalogSelections} from '../src/onboarding.js';

const original = {carId: 'camaro', car: 'Camaro', star: 1, locked: false, upgStar: 0};
const schedule = parseBpString('5 / 12 / 30 (47)');
const reimport = (state, raw) => ingest(state, {a9garage_export: 1, cars: [raw]});
const writers = {
  reimport,
  catalog: (state, raw) => applyCatalogSelections(state, [raw]),
  review: (state, raw) => applyConfirmedReviews(state, [{
    confirmed: true, carId: raw.carId, name: raw.car, ownedStars: raw.star, locked: raw.locked,
  }]),
  candidate: (state, raw) => applyAcquisitionCandidates(state, [{carId: raw.carId, ownedStars: raw.star}]).state,
  save: (state, raw) => save(state, raw.carId, {stars: raw.star}),
};

function recordedGarage(raw) {
  const state = reimport(empty(), raw);
  state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 12, keyOwned: false});
  return state;
}

for (const [label, raw, away, readyFlag, paths] of [
  ['1★ → 2★ → 1★', original, {...original, star: 2}, 'readyToStarUp', Object.keys(writers)],
  ['locked → unlocked → locked', {...original, locked: true}, original, 'readyToUnlock', ['reimport', 'catalog', 'review']],
]) {
  for (const path of paths) {
    test(`${path}: ${label} cannot revive an obsolete wallet`, () => {
      const state = recordedGarage(raw);
      const recorded = state.cars[0];
      assert.equal(resolveBlueprintProgression(recorded, schedule)[readyFlag], true);
      const changed = writers[path](state, away);
      assert.equal(inventoryCompatible(changed.cars[0]), false);
      assert.equal(changed.cars[0].blueprintInventoryObservedLocked, null);
      const restored = writers[path](JSON.parse(JSON.stringify(changed)), raw).cars[0];
      assert.deepEqual(restored.blueprintInventory, recorded.blueprintInventory);
      // Editing only the key is not a new balance observation.
      const keyOnly = recordBlueprintInventory(restored, {keyOwned: true});
      const projection = resolveBlueprintProgression(keyOnly, schedule);
      assert.equal(projection[readyFlag], false);
      assert.equal(projection.inventoryStale, true);
      assert.equal(projection.balance, null);
      const reaffirmed = recordBlueprintInventory(keyOnly, {balance: 12});
      assert.equal(resolveBlueprintProgression(reaffirmed, schedule)[readyFlag], true);
      assert.equal(inventoryCompatible(recorded), true);
    });
  }
}

test('a profile-only reimport preserves the observation', () => {
  const saved = reimport(recordedGarage(original), {...original, upgStar: 1}).cars[0];
  assert.equal(resolveBlueprintProgression(saved, schedule).readyToStarUp, true);
});

const rosterWriters = {
  import: (state, cars) => ingest(state, {a9garage_export: 1, cars}),
  catalog: (state, cars) => applyCatalogSelections(state, cars, {replaceRoster: true}),
};

test('locked roster membership follows replacements and later individual additions', () => {
  const first = {...original, locked: true};
  const other = {...first, carId: 'other', car: 'Other'};
  const ids = state => currentLockedCars(state).map(car => car.raw.carId);
  const imported = ingest(empty(), {local_schema: 2, cars: [{imported: first}]});
  const added = writers.catalog(imported, other);
  assert.deepEqual(ids(added), ['camaro', 'other']);
  const replaced = rosterWriters.catalog(added, [other]);
  assert.deepEqual(ids(replaced), ['other']);
  assert.deepEqual(ids(writers.review(replaced, first)), ['camaro', 'other']);
  assert.deepEqual(ids(rosterWriters.import(added, [])), []);
  assert.deepEqual(ids({...imported, imports: []}), ['camaro']);
});

for (const [path, replace] of Object.entries(rosterWriters)) {
  for (const locked of [false, true]) {
    test(`${path}: an omitted ${locked ? 'locked' : 'unlocked'} car needs a new balance observation after re-add`, () => {
      const raw = {...original, locked};
      const other = {...original, carId: 'other', car: 'Other'};
      const state = recordedGarage(raw);
      const wallet = state.cars[0].blueprintInventory;
      assert.equal(inventoryCompatible(replace(state, [raw, other]).cars[0]), true);
      const removed = replace(state, [other]);
      assert.equal(removed.cars[0].active, false);
      assert.equal(removed.cars[0].blueprintInventoryObservedLocked, null);
      const restored = replace(ingest(empty(), removed), [raw, other]).cars[0];
      assert.deepEqual(restored.blueprintInventory, wallet);
      assert.equal(inventoryCompatible(restored), false);
      assert.equal(inventoryCompatible(recordBlueprintInventory(restored, {keyOwned: true})), false);
      assert.equal(inventoryCompatible(recordBlueprintInventory(restored, {balance: wallet.balance})), true);
    });
  }
}

for (const path of ['reimport', 'catalog', 'review']) {
  test(`${path}: reactivating an unlocked car from an older backup invalidates its saved balance`, () => {
    const state = recordedGarage(original);
    state.cars[0].active = false; // Pre-fix omission left the lock snapshot intact.
    const restored = writers[path](state, original).cars[0];
    assert.equal(restored.active, true);
    assert.deepEqual(restored.blueprintInventory, state.cars[0].blueprintInventory);
    assert.equal(inventoryCompatible(restored), false);
  });
}

test('an already divergent legacy record stays stale when reimport returns to its observed stars', () => {
  const legacy = recordedGarage(original);
  legacy.cars[0].raw = {...original, star: 2};
  assert.equal(inventoryCompatible(legacy.cars[0]), false);
  assert.equal(inventoryCompatible(reimport(legacy, original).cars[0]), false);
});
