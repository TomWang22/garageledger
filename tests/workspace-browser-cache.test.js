import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
  cacheWorkspaceLocally,
} from '../src/workspace-browser-cache.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    get size() { return map.size; },
    has(key) { return map.has(key); },
  };
}

test('caches compact payloads under the browser-cache budget', () => {
  const storage = memoryStorage();
  const result = cacheWorkspaceLocally('ws', {cars: [{raw: {carId: 'a'}}]}, {storage});
  assert.equal(result.ok, true);
  assert.equal(result.skipped, false);
  assert.equal(result.reason, 'cached');
  assert.ok(result.bytes > 0);
  assert.ok(result.bytes < WORKSPACE_BROWSER_CACHE_BUDGET_BYTES);
  assert.ok(storage.has('ws'));
});

test('skips oversized writes and replaces same-key stale recovery with a sentinel', () => {
  const storage = memoryStorage({ws: '{"cars":[{"raw":{"carId":"old"}}]}', other: 'keep-me'});
  const huge = {cars: Array.from({length: 50_000}, (_, i) => ({raw: {carId: `c${i}`, note: 'x'.repeat(40)}}))};
  const result = cacheWorkspaceLocally('ws', huge, {storage, budget: 8_000});
  assert.equal(result.ok, false);
  assert.equal(result.skipped, true);
  assert.equal(result.reason, 'over_budget');
  assert.ok(result.bytes > 8_000);
  const sentinel = JSON.parse(storage.getItem('ws'));
  assert.equal(sentinel.__garageledger_browser_cache, 'skipped_over_budget');
  assert.deepEqual(sentinel.cars, []);
  assert.equal(storage.getItem('other'), 'keep-me');
});

test('quota failures leave prior recovery data intact', () => {
  const storage = {
    getItem() { return '{"cars":[1]}'; },
    setItem() { throw Object.assign(new Error('QuotaExceededError'), {name: 'QuotaExceededError'}); },
  };
  const result = cacheWorkspaceLocally('ws', {cars: [{raw: {carId: 'b'}}]}, {storage, budget: 1_000_000});
  assert.equal(result.ok, false);
  assert.equal(result.skipped, false);
  assert.equal(result.reason, 'quota');
  assert.equal(storage.getItem('ws'), '{"cars":[1]}');
});

test('personal compact workspace (~32MB) is over the default budget', () => {
  // Represent the measured authenticated compact payload size without loading 32MB into the suite.
  const measuredCompactStateBytes = 32_024_605;
  assert.ok(measuredCompactStateBytes > WORKSPACE_BROWSER_CACHE_BUDGET_BYTES);
  assert.equal(WORKSPACE_BROWSER_CACHE_BUDGET_BYTES, 2 * 1024 * 1024);
});
