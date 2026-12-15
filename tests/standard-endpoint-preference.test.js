import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeStoredEndpointProvider,
  readStandardEndpointPreference,
  resolveEffectiveEndpointProvider,
  writeStandardEndpointPreference,
} from '../src/standard-endpoint-preference.js';
import {clearSavedBuildResolutionCache, resolveSavedBuild} from '../src/saved-build-resolution.js';
import {calculateConfiguration} from '../src/upgrade-effects.js';
import {writeCompatibleEndpointProvider} from '../src/published-endpoint-metrics.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function zeros() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 0, common: 0, rare: 0, epic: 0,
  }]));
}

function profile(star, stats, epic = 0) {
  return {
    stage: star,
    common: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, epic])),
    stats,
  };
}

/** Ferrari 12 Cilindri stock conflict fixture (ASEC vs A9Garage on handling/nitro). */
function ferrariReference() {
  const stock = {
    rank: 2265,
    top_speed_mph: 211.266,
    acceleration: 73.9,
    handling: null,
    nitro: null,
  };
  const star_profiles = {
    1: profile(1, {rank: null, top_speed_mph: 212, acceleration: 74, handling: null, nitro: null}),
  };
  return {
    car_id: 'ferrari-12-cilindri',
    max_stars: 6,
    stock_stats: stock,
    max_stats: {rank: 4294, top_speed_mph: 218.29, acceleration: 85.29, handling: null, nitro: null},
    star_profiles,
    raw: {
      calculation_blocked: true,
      stock_stats: stock,
      max_stats: {rank: 4294, top_speed_mph: 218.29, acceleration: 85.29, handling: null, nitro: null},
      star_profiles,
      conflicts: [
        {
          path: 'stock_stats.handling',
          alternatives: [
            {source: 'asec:asec:live', value: 48.14},
            {source: 'a9garage-details:a9garage-details:v1', value: 55.63},
          ],
        },
        {
          path: 'stock_stats.nitro',
          alternatives: [
            {source: 'asec:asec:live', value: 51.63},
            {source: 'a9garage-details:a9garage-details:v1', value: 47.64},
          ],
        },
      ],
    },
  };
}

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

test('normalizeStoredEndpointProvider accepts asec, a9garage, withhold', () => {
  assert.equal(normalizeStoredEndpointProvider('asec'), 'asec');
  assert.equal(normalizeStoredEndpointProvider('a9garage'), 'a9garage');
  assert.equal(normalizeStoredEndpointProvider('withhold'), 'withhold');
  assert.equal(normalizeStoredEndpointProvider(null), null);
  assert.equal(normalizeStoredEndpointProvider('other'), null);
});

test('workspace Prefer A9Garage applies only when vehicle provider is unset', () => {
  const car = {raw: {carId: 'ferrari-12-cilindri'}};
  assert.deepEqual(
    resolveEffectiveEndpointProvider(car, 'a9garage'),
    {selectedProvider: 'a9garage', reason: 'workspace_preference', stored: null},
  );
  assert.deepEqual(
    resolveEffectiveEndpointProvider({raw: {compatible_endpoint_provider: 'asec'}}, 'a9garage'),
    {selectedProvider: 'asec', reason: 'vehicle_selection', stored: 'asec'},
  );
  assert.deepEqual(
    resolveEffectiveEndpointProvider({raw: {compatible_endpoint_provider: 'withhold'}}, 'a9garage'),
    {selectedProvider: null, reason: 'vehicle_withhold', stored: 'withhold'},
  );
  assert.deepEqual(
    resolveEffectiveEndpointProvider(car, null),
    {selectedProvider: null, reason: 'withhold', stored: null},
  );
});

test('workspace preference storage round-trips Prefer A9 / ASEC and clears on withhold', () => {
  const storage = memoryStorage();
  assert.equal(readStandardEndpointPreference('ws-a', storage), null);
  writeStandardEndpointPreference('a9garage', 'ws-a', storage);
  assert.equal(readStandardEndpointPreference('ws-a', storage), 'a9garage');
  writeStandardEndpointPreference('asec', 'ws-a', storage);
  assert.equal(readStandardEndpointPreference('ws-a', storage), 'asec');
  writeStandardEndpointPreference('withhold', 'ws-a', storage);
  assert.equal(readStandardEndpointPreference('ws-a', storage), null);
});

test('12 Cilindri: explicit a9garage recovers handling 55.63 and nitro 47.64', () => {
  clearSavedBuildResolutionCache();
  const ref = ferrariReference();
  const car = {
    raw: {
      carId: 'ferrari-12-cilindri',
      star: 1,
      upgStar: 0,
      compatible_endpoint_provider: 'a9garage',
    },
    parts: zeros(),
    revision: 1,
  };
  const saved = resolveSavedBuild(car, {'ferrari-12-cilindri': ref});
  assert.equal(saved.metrics.handling.value, 55.63);
  assert.equal(saved.metrics.nitro.value, 47.64);
  assert.equal(saved.metrics.acceleration.value, 73.9);
  assert.equal(saved.rank?.value, 2265);
});

test('12 Cilindri: unset vehicle + workspace Prefer A9Garage recovers conflicted metrics', () => {
  clearSavedBuildResolutionCache();
  const ref = ferrariReference();
  const car = {
    raw: {carId: 'ferrari-12-cilindri', star: 1, upgStar: 0},
    parts: zeros(),
    revision: 1,
  };
  const withheld = resolveSavedBuild(car, {'ferrari-12-cilindri': ref});
  assert.equal(withheld.metrics.handling.value, null);
  assert.equal(withheld.metrics.nitro.value, null);

  clearSavedBuildResolutionCache();
  const preferred = resolveSavedBuild(car, {'ferrari-12-cilindri': ref}, {
    workspaceEndpointPref: 'a9garage',
  });
  assert.equal(preferred.metrics.handling.value, 55.63);
  assert.equal(preferred.metrics.nitro.value, 47.64);
});

test('12 Cilindri: vehicle withhold beats workspace Prefer A9Garage', () => {
  clearSavedBuildResolutionCache();
  const ref = ferrariReference();
  const car = {
    raw: {
      carId: 'ferrari-12-cilindri',
      star: 1,
      upgStar: 0,
      compatible_endpoint_provider: 'withhold',
    },
    parts: zeros(),
    revision: 1,
  };
  const saved = resolveSavedBuild(car, {'ferrari-12-cilindri': ref}, {
    workspaceEndpointPref: 'a9garage',
  });
  assert.equal(saved.metrics.handling.value, null);
  assert.equal(saved.metrics.nitro.value, null);
  assert.equal(saved.providerSelection?.required, true);
});

test('calculateConfiguration forwards selectedProvider for stock profile 0', () => {
  const ref = ferrariReference();
  const car = {
    raw: {
      carId: 'ferrari-12-cilindri',
      star: 1,
      compatible_endpoint_provider: 'a9garage',
    },
    parts: zeros(),
  };
  const calc = calculateConfiguration(car, ref, 0, {});
  assert.equal(calc.stats.handling, 55.63);
  assert.equal(calc.stats.nitro, 47.64);
  assert.equal(calc.stats.acceleration, 73.9);
});

test('writeCompatibleEndpointProvider persists withhold distinctly from unset', () => {
  const state = {
    cars: [{
      active: true,
      raw: {carId: 'ferrari-12-cilindri', star: 1},
      parts: zeros(),
      revision: 1,
    }],
  };
  const withheld = writeCompatibleEndpointProvider(state, 'ferrari-12-cilindri', 'withhold');
  assert.equal(withheld.cars[0].raw.compatible_endpoint_provider, 'withhold');
  const cleared = writeCompatibleEndpointProvider(withheld, 'ferrari-12-cilindri', null);
  assert.equal(cleared.cars[0].raw.compatible_endpoint_provider, undefined);
  // Cleared (unset) then follows workspace Prefer again.
  assert.equal(
    resolveEffectiveEndpointProvider(cleared.cars[0], 'a9garage').reason,
    'workspace_preference',
  );
});
