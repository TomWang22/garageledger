import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERF_CORRECTIONS_SCHEMA,
  activePerformanceCorrections,
  buildCorrectionRaw,
  commitPerformanceCorrections,
  configurationFingerprint,
  readPerformanceCorrections,
  resetPerformanceCorrection,
  setPerformanceCorrection,
} from '../src/performance-corrections.js';

function baseCar() {
  return {
    raw: {
      carId: 'test-car',
      star: 4,
      locked: false,
    },
    parts: {
      top_speed: {stage: 4, common: 4, rare: 4, epic: 1},
    },
    evo_configuration: null,
  };
}

test('set and read a single metric correction without forcing whole-car Manual', () => {
  const car = baseCar();
  const fp = configurationFingerprint(car);
  const raw = setPerformanceCorrection(car.raw, 'maximum_air_speed', {
    value: 240.5,
    source: 'manual_entry',
    configuration_fingerprint: fp,
  });
  assert.equal(raw.performance_source, undefined);
  const store = readPerformanceCorrections({raw});
  assert.equal(store.schema, PERF_CORRECTIONS_SCHEMA);
  assert.equal(store.entries.maximum_air_speed.value, 240.5);
  assert.equal(store.entries.maximum_air_speed.unit, 'mph');
  assert.equal(store.entries.ground_top_speed, undefined);
});

test('active corrections ignore stale fingerprints but retain them in store', () => {
  let raw = setPerformanceCorrection(baseCar().raw, 'ground_top_speed', {
    value: 188.4,
    source: 'provider_guidance',
    provider: 'asec',
    configuration_fingerprint: 'old-fp',
  });
  const car = {...baseCar(), raw};
  const applied = activePerformanceCorrections(car);
  assert.equal(applied.active.ground_top_speed, undefined);
  assert.equal(applied.stale.ground_top_speed.value, 188.4);
  assert.equal(readPerformanceCorrections(car).entries.ground_top_speed.value, 188.4);
});

test('entries without a configuration fingerprint stay stale', () => {
  const car = baseCar();
  const raw = {
    ...car.raw,
    performance_corrections: {
      schema: 'garageledger-perf-corrections-1',
      entries: {
        maximum_air_speed: {
          value: 300,
          source: 'manual_entry',
          unit: 'mph',
          configuration_fingerprint: null,
        },
      },
    },
  };
  const applied = activePerformanceCorrections({...car, raw});
  assert.equal(applied.active.maximum_air_speed, undefined);
  assert.equal(applied.stale.maximum_air_speed.value, 300);
});

test('reset removes only the named metric', () => {
  const fp = configurationFingerprint(baseCar());
  let raw = setPerformanceCorrection(baseCar().raw, 'nitro_basic', {
    value: 55, source: 'manual_entry', configuration_fingerprint: fp,
  });
  raw = setPerformanceCorrection(raw, 'handling', {
    value: 51.97, source: 'manual_entry', configuration_fingerprint: fp,
  });
  raw = resetPerformanceCorrection(raw, 'nitro_basic');
  const store = readPerformanceCorrections({raw});
  assert.equal(store.entries.nitro_basic, undefined);
  assert.equal(store.entries.handling.value, 51.97);
});

test('unknown stays distinct from zero — zero must be explicit finite override', () => {
  const fp = configurationFingerprint(baseCar());
  const raw = setPerformanceCorrection(baseCar().raw, 'air_acceleration', {
    value: 0,
    source: 'manual_entry',
    configuration_fingerprint: fp,
  });
  assert.equal(readPerformanceCorrections({raw}).entries.air_acceleration.value, 0);
  assert.throws(() => setPerformanceCorrection(baseCar().raw, 'handling', {
    value: null, source: 'manual_entry', configuration_fingerprint: fp,
  }));
});

test('draft apply clears an active correction, keeps a stale one, and does not set Manual mode', () => {
  const car = baseCar();
  const fp = configurationFingerprint(car);
  let raw = setPerformanceCorrection(car.raw, 'maximum_air_speed', {
    value: 240, source: 'manual_entry', configuration_fingerprint: fp,
  });
  raw = setPerformanceCorrection(raw, 'rank', {
    value: 2500, source: 'manual_entry', configuration_fingerprint: 'old',
  });
  const next = buildCorrectionRaw({...car, raw}, {
    maximum_air_speed: {text: ''},
    rank: {text: ''},
    handling: {text: '51.97', source: 'provider_guidance', provider: 'asec', note: 'gold-max reference package'},
  }, {recorded_at: '2026-12-14T00:00:00.000Z'});
  const store = readPerformanceCorrections({raw: next});
  assert.equal(store.entries.maximum_air_speed, undefined);
  assert.equal(store.entries.rank.value, 2500);
  assert.equal(store.entries.handling.value, 51.97);
  assert.equal(store.entries.handling.source, 'provider_guidance');
  assert.equal(store.entries.handling.provider, 'asec');
  assert.equal(next.performance_source, undefined);
  const cleared = buildCorrectionRaw({...car, raw: next}, {
    rank: {text: '', reset: true},
  });
  assert.equal(readPerformanceCorrections({raw: cleared}).entries.rank, undefined);
  assert.throws(() => buildCorrectionRaw(car, {handling: {text: 'nope'}}));
});

test('commit writes corrections onto the working garage without forcing Manual mode', () => {
  const car = baseCar();
  const state = {schema: 'garageledger-1', cars: [car], imports: [], catalog: {}};
  const raw = setPerformanceCorrection(car.raw, 'maximum_air_speed', {
    value: 210,
    source: 'manual_entry',
    configuration_fingerprint: configurationFingerprint(car),
  });
  const next = commitPerformanceCorrections(state, 'test-car', raw);
  assert.equal(next.cars[0].raw.performance_corrections.entries.maximum_air_speed.value, 210);
  assert.equal(next.cars[0].raw.performance_source, undefined);
  assert.equal(state.cars[0].raw.performance_corrections, undefined);
});
