import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryCompatible, recordBlueprintInventory} from '../src/blueprint-inventory.js';

const now = '2026-12-11T08:30:00.000Z';
const later = '2026-12-12T08:30:00.000Z';
const car = {
  raw: {star: 2, upgStar: 0, locked: false}, maxStars: 4, revision: 3,
  quickCandidate: {revision: 2}, confirmedKinds: ['rank'],
};

test('recording an explicit zero only adds manual inventory and its lock snapshot', () => {
  const before = structuredClone(car);
  const recorded = recordBlueprintInventory(car, {balance: 0}, now);
  assert.deepEqual(car, before);
  assert.deepEqual(recorded, {
    ...before, blueprintInventoryObservedLocked: false,
    blueprintInventory: {balance: 0, observedStars: 2, recordedAt: now, provenance: 'operator_manual', keyOwned: null},
  });
  assert.equal(inventoryCompatible(JSON.parse(JSON.stringify(recorded))), true);
});

test('changing stars or lock alone invalidates a recorded wallet until explicitly re-recorded', () => {
  const recorded = recordBlueprintInventory(car, {balance: 12, keyOwned: false}, now);
  for (const raw of [{...car.raw, star: 3}, {...car.raw, locked: true}]) {
    const changed = {...recorded, raw};
    assert.equal(inventoryCompatible(changed), false);
    const keyOnly = recordBlueprintInventory(changed, {keyOwned: true}, later);
    assert.deepEqual(keyOnly.blueprintInventory, {...recorded.blueprintInventory, keyOwned: true});
    assert.equal(inventoryCompatible(keyOnly), false);
    assert.equal(inventoryCompatible({...keyOnly, raw: car.raw}), false);
    const reaffirmed = recordBlueprintInventory(keyOnly, {balance: 12}, later);
    assert.equal(inventoryCompatible(reaffirmed), true);
    assert.equal(reaffirmed.blueprintInventory.observedStars, raw.star);
    assert.equal(reaffirmed.blueprintInventory.recordedAt, later);
    assert.equal(reaffirmed.blueprintInventory.keyOwned, true);
  }
});

test('unknown ownership context never matches, including on records missing the lock snapshot', () => {
  const record = recordBlueprintInventory(car, {balance: 4}, now);
  assert.equal(inventoryCompatible(car), false);
  assert.equal(inventoryCompatible({...record, blueprintInventoryObservedLocked: undefined}), false);
  for (const raw of [{locked: false}, {star: 2}, {star: -1, locked: false}]) {
    assert.equal(inventoryCompatible(recordBlueprintInventory({raw}, {balance: 4}, now)), false);
  }
  assert.equal(inventoryCompatible({...record, blueprintInventory: {...record.blueprintInventory, provenance: 'catalog'}}), false);
});

test('key ownership is independently tri-state and clearing a balance preserves the key', () => {
  const keyOnly = recordBlueprintInventory(car, {keyOwned: true}, now);
  assert.equal(keyOnly.blueprintInventory.balance, null);
  const recorded = recordBlueprintInventory(keyOnly, {balance: 18, keyOwned: false}, now);
  assert.equal(recorded.blueprintInventory.keyOwned, false);
  const cleared = recordBlueprintInventory(recorded, {balance: null}, later);
  assert.equal(cleared.blueprintInventory.balance, null);
  assert.equal(cleared.blueprintInventory.keyOwned, false);
  assert.equal(recordBlueprintInventory(cleared, {keyOwned: null}, later).blueprintInventory.keyOwned, null);
});

test('an explicitly unknown timestamp stays null rather than inventing an observation date', () => {
  const recorded = recordBlueprintInventory(car, {balance: 0}, null);
  assert.equal(recorded.blueprintInventory.recordedAt, null);
});

test('invalid manual inputs are rejected rather than silently coerced to zero or true', () => {
  for (const balance of [-1, 0.1, '12', '', Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.throws(() => recordBlueprintInventory(car, {balance}, now), /balance/i);
  }
  for (const keyOwned of ['false', 0, undefined]) {
    assert.throws(() => recordBlueprintInventory(car, {keyOwned}, now), /key/i);
  }
  assert.throws(() => recordBlueprintInventory(car, {balance: 2}, 'invalid'), /time|date/i);
});
