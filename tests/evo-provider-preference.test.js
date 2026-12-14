import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVO_PROVIDER_PREF_PREFIX,
  readEvoProviderPreference,
  resolveEvoProviderForDraft,
  writeEvoProviderPreference,
} from '../src/evo-provider-preference.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    _map: map,
  };
}

test('preference read/write is workspace-scoped and presentation-only', () => {
  const storage = memoryStorage();
  assert.equal(readEvoProviderPreference('ws-a', storage), null);
  writeEvoProviderPreference('asec', 'ws-a', storage);
  assert.equal(readEvoProviderPreference('ws-a', storage), 'asec');
  assert.equal(readEvoProviderPreference('ws-b', storage), null);
  assert.ok([...storage._map.keys()][0].startsWith(EVO_PROVIDER_PREF_PREFIX));
});

test('saved reference selection always wins over preference and auto-select', () => {
  const resolved = resolveEvoProviderForDraft({
    savedProvider: 'a9garage',
    bundles: {asec: {}, a9garage: {}},
    preferredProvider: 'asec',
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(resolved, {provider: 'a9garage', reason: 'saved_selection'});
});

test('single compatible provider auto-selects into draft', () => {
  const resolved = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: {asec: {parts: {}}, a9garage: null},
    preferredProvider: null,
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(resolved, {provider: 'asec', reason: 'single_compatible_provider'});
});

test('workspace preference applies for new dual-provider drafts when available', () => {
  const resolved = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: {asec: {}, a9garage: {}},
    preferredProvider: 'a9garage',
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(resolved, {provider: 'a9garage', reason: 'workspace_preference'});
});

test('gated A9-only does not auto-select A9; preference ignored when unavailable', () => {
  const gated = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: {asec: null, a9garage: {}},
    preferredProvider: 'a9garage',
    carId: 'mclaren-p1',
  });
  assert.deepEqual(gated, {provider: null, reason: 'no_compatible_provider'});

  const prefMissing = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: {asec: {}, a9garage: {}},
    preferredProvider: 'asec',
    carId: 'ford-shelby-gt350r',
  });
  assert.equal(prefMissing.provider, 'asec');
});

test('dual provider without preference stays unset for explicit pick', () => {
  const resolved = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: {asec: {}, a9garage: {}},
    preferredProvider: null,
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(resolved, {provider: null, reason: 'explicit_selection_required'});
});
