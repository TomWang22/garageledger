import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESTIMATE_PREF_DEFAULT,
  estimatePrefKey,
  readEstimatePreference,
  writeEstimatePreference,
} from '../src/custom-build-estimate-pref.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    _map: map,
  };
}

test('default enabled when preference unset', () => {
  const storage = memoryStorage();
  const read = readEstimatePreference('personal-garage', storage);
  assert.equal(read.explicit, false);
  assert.equal(read.value, ESTIMATE_PREF_DEFAULT);
  assert.equal(ESTIMATE_PREF_DEFAULT, true);
});

test('preserves explicit true and false across workspaces', () => {
  const storage = memoryStorage();
  writeEstimatePreference(false, 'personal-garage', storage);
  writeEstimatePreference(true, 'account:abc', storage);
  assert.deepEqual(readEstimatePreference('personal-garage', storage), {value: false, explicit: true});
  assert.deepEqual(readEstimatePreference('account:abc', storage), {value: true, explicit: true});
  assert.notEqual(estimatePrefKey('personal-garage'), estimatePrefKey('account:abc'));
});

test('corrupted or unavailable storage falls back to default without throw', () => {
  assert.deepEqual(readEstimatePreference('ws', null), {value: true, explicit: false});
  const bad = {
    getItem() { throw new Error('quota'); },
    setItem() { throw new Error('quota'); },
  };
  assert.deepEqual(readEstimatePreference('ws', bad), {value: true, explicit: false});
  assert.equal(writeEstimatePreference(false, 'ws', bad), false);
});
