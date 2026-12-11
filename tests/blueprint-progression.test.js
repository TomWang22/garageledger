import test from 'node:test';
import assert from 'node:assert/strict';
import {recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {resolveBlueprintProgression} from '../src/blueprint-progression.js';
import {parseBpString, reconcileSchedules} from '../src/blueprint-schedule.js';
import {compareNullableNumber} from '../src/collection-rank.js';

const now = '2026-12-11T08:30:00.000Z';
const car = {raw: {star: 1, locked: false, upgStar: 0, manualRank: 1789}, maxStars: 3};
const camaro = parseBpString('5 / 12 / 30 (47)');
const validated = {carryForwardValidated: true};
const record = (edits, owner = car) => recordBlueprintInventory(owner, edits, now);

test('absent and cleared wallets stay unknown even with a complete catalog and known stars', () => {
  for (const owner of [car, record({balance: null})]) {
    const p = resolveBlueprintProgression(owner, camaro, validated);
    assert.deepEqual([p.ownedStars, p.maxStars, p.nextStar, p.nextCost], [1, 3, 2, 12]);
    assert.deepEqual([p.balance, p.nextShortfall, p.nextProgress, p.toMaxShortfall], [null, null, null, null]);
    assert.equal(p.bpReady, false);
    assert.equal(p.readyToStarUp, false);
  }
});

for (const [label, balance, shortfall, progress, ready] of [
  ['explicit zero', 0, 12, 0, false], ['partial', 3, 9, 0.25, false],
  ['sufficient', 12, 0, 1, true], ['surplus', 52, 0, 1, true],
]) {
  test(`${label} wallet uses only the next incremental cost and never mutates ownership`, () => {
    const owner = record({balance});
    const before = structuredClone(owner);
    const p = resolveBlueprintProgression(owner, camaro);
    assert.deepEqual([p.nextShortfall, p.nextProgress, p.bpReady, p.readyToStarUp], [shortfall, progress, ready, ready]);
    assert.equal(p.readyToUnlock, false);
    assert.equal(p.toMaxShortfall, null);
    assert.deepEqual(owner, before);
  });
}

test('only an explicitly validated carry-forward flag enables summing remaining costs once', () => {
  const owner = record({balance: 13});
  for (const flag of [undefined, false, 'true', 1]) {
    assert.equal(resolveBlueprintProgression(owner, camaro, {carryForwardValidated: flag}).toMaxShortfall, null);
  }
  assert.equal(resolveBlueprintProgression(owner, camaro, validated).toMaxShortfall, 29);
  assert.equal(resolveBlueprintProgression(record({balance: 50}), camaro, validated).toMaxShortfall, 0);
});

test('stale or malformed balances cannot supply shortfall, progress or BP readiness', () => {
  const observed = record({balance: 47});
  for (const changed of [
    {...observed, raw: {...car.raw, star: 2}}, {...observed, raw: {...car.raw, locked: true}},
    {...observed, blueprintInventory: {...observed.blueprintInventory, balance: '47'}},
    {...observed, blueprintInventoryObservedLocked: undefined},
  ]) {
    const p = resolveBlueprintProgression(changed, camaro, validated);
    assert.deepEqual([p.balance, p.nextShortfall, p.nextProgress, p.toMaxShortfall], [null, null, null, null]);
    assert.deepEqual([p.bpReady, p.readyToStarUp, p.readyToUnlock], [false, false, false]);
  }
  assert.equal(resolveBlueprintProgression({...observed, raw: {...car.raw, locked: true}}, camaro).inventoryStale, true);
});

test('locked key car can meet the next star cost, but only the key permits unlock', () => {
  const locked = {...car, raw: {...car.raw, locked: true, star: 2}};
  const schedule = parseBpString('KEY / 12 / 30');
  for (const keyOwned of [null, false, true]) {
    const owner = record({balance: 50, keyOwned}, locked);
    const before = structuredClone(owner);
    const p = resolveBlueprintProgression(owner, schedule);
    assert.deepEqual([p.nextCost, p.bpReady, p.readyToStarUp], [30, true, false]);
    assert.deepEqual([p.keyUnlockReady, p.readyToUnlock], [keyOwned === true, keyOwned === true]);
    assert.deepEqual(owner, before);
  }
  const keyOnly = resolveBlueprintProgression(record({keyOwned: true}, locked), schedule);
  assert.equal(keyOnly.readyToUnlock, true);
  assert.equal(keyOnly.bpReady, false);
});

test('BP unlock uses its own cost regardless of pre-existing stars or key ownership', () => {
  for (const star of [0, 2, 3]) {
    const locked = {...car, raw: {star, locked: true}};
    const unmet = resolveBlueprintProgression(record({balance: 4, keyOwned: true}, locked), camaro);
    assert.deepEqual([unmet.unlockShortfall, unmet.readyToUnlock, unmet.keyUnlockReady], [1, false, false]);
    const p = resolveBlueprintProgression(record({balance: 5}, locked), camaro, validated);
    assert.deepEqual([p.unlockShortfall, p.readyToUnlock, p.readyToStarUp], [0, true, false]);
    if (star === 0) {
      assert.deepEqual([p.nextStar, p.nextCost, p.bpReady, p.toMaxShortfall], [1, 5, true, 42]);
    }
    if (star === 2) assert.equal(p.toMaxShortfall, 30);
  }
});

test('Ford unlock dispute does not block agreed future star costs for an unlocked car', () => {
  const ford = reconcileSchedules({
    a9: {bp_string: '30 / 18 / 24 / 36 (108)'}, tracker: {scheduleText: '35 / 18 / 24 / 36 (113)'},
  });
  const owner = {...car, maxStars: 4};
  const p = resolveBlueprintProgression(record({balance: 18}, owner), ford, validated);
  assert.deepEqual([p.nextCost, p.bpReady, p.toMaxShortfall], [18, true, 60]);
  const locked = record({balance: 99, keyOwned: true}, {...owner, raw: {star: 0, locked: true}});
  const blocked = resolveBlueprintProgression(locked, ford, validated);
  assert.deepEqual([blocked.nextCost, blocked.toMaxShortfall, blocked.readyToUnlock], [null, null, false]);
});

test('a later missing or disputed slot blocks only the calculations which depend on it', () => {
  for (const schedule of [
    parseBpString('5 / 12 / ?'),
    reconcileSchedules({a9: {bp_string: '5 / 12 / 30'}, tracker: {scheduleText: '5 / 12 / 40'}}),
    {...camaro, conflicts: [{path: 'star3'}]},
  ]) {
    const owner = record({balance: 13});
    const first = resolveBlueprintProgression(owner, schedule, validated);
    assert.deepEqual([first.nextShortfall, first.readyToStarUp, first.toMaxShortfall], [0, true, null]);
    const later = record({balance: 99}, {...car, raw: {star: 2, locked: false}});
    const next = resolveBlueprintProgression(later, schedule, validated);
    assert.deepEqual([next.nextCost, next.nextShortfall, next.bpReady], [null, null, false]);
  }
});

test('at maximum stars there is no next target, shortfall or ready chip', () => {
  const maxed = record({balance: 99}, {...car, raw: {star: 3, locked: false}});
  const p = resolveBlueprintProgression(maxed, camaro, validated);
  assert.equal(p.atMax, true);
  assert.deepEqual([p.nextStar, p.nextCost, p.nextShortfall, p.nextProgress, p.toMaxShortfall], [null, null, null, null, null]);
  assert.deepEqual([p.bpReady, p.readyToStarUp], [false, false]);
});

test('missing ownership, catalog or mismatched max stars cannot yield a BP-ready star-up', () => {
  for (const [owner, schedule] of [
    [{raw: {upgStar: 2, locked: false}}, camaro], [{raw: {star: 1}}, camaro],
    [car, undefined], [{...car, maxStars: 5}, camaro],
  ]) {
    const p = resolveBlueprintProgression(record({balance: 99}, owner), schedule, validated);
    assert.deepEqual([p.nextShortfall, p.toMaxShortfall, p.bpReady, p.readyToStarUp], [null, null, false, false]);
  }
  assert.equal(resolveBlueprintProgression({raw: car.raw}, camaro).maxStars, 3);
});

test('nullable sort values put unknown behind known zero in either Collection direction', () => {
  const unknown = resolveBlueprintProgression(car, camaro, validated);
  const zero = resolveBlueprintProgression(record({balance: 0}), camaro, validated);
  const ready = resolveBlueprintProgression(record({balance: 47}), camaro, validated);
  for (const key of ['nextShortfall', 'toMaxShortfall', 'nextProgress']) {
    for (const dir of ['asc', 'desc']) {
      assert.equal([unknown, zero, ready].sort((a, b) => compareNullableNumber(a[key], b[key], dir)).at(-1), unknown);
    }
  }
});
