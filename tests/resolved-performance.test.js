/**
 * Shared read-only resolved-performance snapshot (Standard + EVO).
 * Reuses the Shelby ASEC fixture shared with the Stage D / Priority F tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {clearSavedBuildResolutionCache} from '../src/saved-build-resolution.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {buildEvoReferenceDocument, normalizeA9EvoDocument, normalizeAsecEvoDocument} from '../src/evo-reference.js';
import {
  ALL_GATES_OFF,
  ALL_GATES_ON,
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyRaw,
} from './helpers/evo-shelby-fixture.js';

function withIndex(index, fn) {
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  try {
    return fn();
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
}

function a9ShelbyIndex({boost = 15.4} = {}) {
  const doc = structuredClone(shelbyRaw());
  doc.parts.nitroSys[1].effects = {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': boost};
  const a9 = normalizeA9EvoDocument(doc, {displayName: 'Ford Shelby GT350R', acquiredAt: 'fixture-t0'});
  const built = buildEvoReferenceDocument({a9Vehicles: [a9], acquiredAt: 'fixture-t0'});
  return {[SHELBY_ID]: built.vehicles[0]};
}

function snapshot(car, options = {}) {
  return resolvePerformanceSnapshot(car, shelbyCatalog(), {evoGate: ALL_GATES_ON, ...options});
}

const MODES = ['nitro', 'explosive', 'perfect', 'shock'];

test('Shelby ASEC EVO: ground / max air / corrected real air are distinct; nitro modes calculated', () => {
  withIndex(shelbyEvoIndex(), () => {
    const snap = snapshot(shelbyCar());
    assert.equal(snap.configuration, 'evo');
    assert.equal(snap.unitPreference, 'mph');
    assert.equal(snap.provider, 'asec');
    assert.equal(snap.encoding, 'additive_boost');
    assert.ok(snap.speedBreakdown);

    const {groundTopSpeed: ground, maximumAirSpeed: air, correctedRealAir: real} = snap.metrics;
    for (const metric of [ground, air, real]) {
      assert.equal(metric.availability, 'calculated');
      assert.equal(typeof metric.valueMph, 'number');
      assert.equal(typeof metric.valueKmh, 'number');
      assert.equal(typeof metric.baselineMph, 'number');
      assert.equal(typeof metric.deltaMph, 'number');
    }
    // Cast Iron: ground 299.9 + 3.3 km/h, air 387 + 3.27 km/h
    assert.equal(ground.valueKmh, 303.2);
    assert.equal(air.valueKmh, 390.27);
    assert.notEqual(ground.valueMph, air.valueMph);
    assert.notEqual(air.valueMph, real.valueMph);
    assert.notEqual(ground.valueMph, real.valueMph);
    assert.ok(ground.valueMph > ground.baselineMph);

    assert.deepEqual(snap.metrics.nitroModes.map((row) => row.mode), MODES);
    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.availability, 'calculated');
      assert.equal(row.absoluteMph, row.tunedMph);
      assert.ok(row.absoluteMph > ground.valueMph);
      assert.ok(row.boostOverGroundMph > 0);
      // boost-over-ground is not the EVO vs gold-max delta
      assert.ok(Math.abs(row.evoDeltaMph - ground.deltaMph) < 0.11);
      assert.notEqual(row.boostOverGroundMph, row.evoDeltaMph);
      assert.ok(row.goldMaxMph < row.absoluteMph);
    }
    assert.deepEqual(
      snap.metrics.nitroModes.map((row) => row.label),
      ['Normal', 'Triple-tap', 'Perfect', 'Shockwave'],
    );
    assert.equal(snap.source, 'calculated');
  });
});

test('Shelby ASEC EVO: dynamics rows carry baseline/delta; air accel always unavailable', () => {
  withIndex(shelbyEvoIndex(), () => {
    const snap = snapshot(shelbyCar());
    const byKey = Object.fromEntries(snap.metrics.dynamics.map((row) => [row.key, row]));
    assert.equal(byKey.rank.value, 2698);
    assert.equal(byKey.rank.baseline, 2548);
    assert.equal(byKey.rank.delta, 150);
    assert.equal(byKey.handling.value, 51.97);
    assert.equal(byKey.weight.availability, 'calculated');
    assert.equal(byKey.archetype.availability, 'calculated');
    assert.equal(typeof byKey.archetype.value, 'string');
    assert.equal(byKey.nitro_basic.availability, 'calculated');
    assert.equal(byKey.nitro_speed_gain.availability, 'calculated');
    assert.ok(byKey.nitro_speed_gain.value > 0);
    assert.equal(byKey.acceleration_air.value, null);
    assert.equal(byKey.acceleration_air.availability, 'unavailable');
    assert.match(byKey.acceleration_air.note, /not invented|not published/);
  });
});

test('snapshot is deeply frozen and read-only', () => {
  withIndex(shelbyEvoIndex(), () => {
    const snap = snapshot(shelbyCar());
    assert.ok(Object.isFrozen(snap));
    assert.ok(Object.isFrozen(snap.metrics));
    assert.ok(Object.isFrozen(snap.metrics.groundTopSpeed));
    assert.ok(Object.isFrozen(snap.metrics.nitroModes));
    assert.ok(Object.isFrozen(snap.metrics.nitroModes[0]));
    assert.ok(Object.isFrozen(snap.metrics.dynamics[0]));
    assert.ok(Object.isFrozen(snap.disclosures));
    assert.throws(() => {
      'use strict';
      snap.metrics.groundTopSpeed.valueMph = 1;
    }, TypeError);
  });
});

test('resolving does not mutate the car or its EVO configuration', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar();
    const before = JSON.stringify(car);
    snapshot(car);
    assert.equal(JSON.stringify(car), before);
  });
});

test('partial EVO configuration withholds tuned values — no gold-max substitution', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({
      equipped: {...CAST_IRON_EQUIPPED, engine: null},
    })});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'evo');
    assert.equal(snap.speedBreakdown, null);
    for (const metric of [snap.metrics.groundTopSpeed, snap.metrics.maximumAirSpeed, snap.metrics.correctedRealAir]) {
      assert.equal(metric.valueMph, null);
      assert.equal(metric.valueKmh, null);
      assert.equal(metric.baselineMph, null);
      assert.equal(metric.availability, 'unavailable');
    }
    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.absoluteMph, null);
      assert.equal(row.goldMaxMph, null);
      assert.equal(row.tunedMph, null);
      assert.equal(row.availability, 'unavailable');
    }
    assert.equal(snap.source, 'unavailable');
    assert.ok(snap.disclosures.some((line) => /withheld/i.test(line)));
    assert.ok(snap.metrics.dynamics.every((row) => row.value == null));
  });
});

test('EVO gate off withholds absolute values instead of falling back to Standard/gold-max', () => {
  withIndex(shelbyEvoIndex(), () => {
    const snap = snapshot(shelbyCar(), {evoGate: ALL_GATES_OFF});
    assert.equal(snap.configuration, 'evo');
    assert.equal(snap.metrics.groundTopSpeed.valueMph, null);
    assert.equal(snap.metrics.nitroModes.every((row) => row.absoluteMph == null), true);
    assert.equal(snap.source, 'unavailable');
  });
});

test('tuned nitro absolutes are never the gold-max reading', () => {
  withIndex(shelbyEvoIndex(), () => {
    const snap = snapshot(shelbyCar());
    assert.ok(snap.speedBreakdown.nitroModes.every((row) => row.goldMax.absoluteKmh != null));
    for (const row of snap.metrics.nitroModes) {
      assert.notEqual(row.absoluteMph, row.goldMaxMph);
    }
  });
});

test('reference without ground top speed: no ground / nitro absolute is invented', () => {
  const raw = structuredClone(shelbyRaw());
  delete raw.stock.topSpeed.ground;
  const bundle = normalizeAsecEvoDocument(raw, {asecId: 21, acquiredAt: 'fixture-t0'});
  const doc = buildEvoReferenceDocument({asecVehicles: [bundle], a9Vehicles: [], acquiredAt: 'fixture-t0'});
  withIndex({[SHELBY_ID]: doc.vehicles[0]}, () => {
    const snap = snapshot(shelbyCar());
    assert.equal(snap.metrics.groundTopSpeed.valueMph, null);
    assert.equal(snap.metrics.groundTopSpeed.availability, 'unavailable');
    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.absoluteMph, null);
      assert.equal(row.tunedMph, null);
      assert.notEqual(row.availability, 'calculated');
    }
  });
});

test('A9Garage encoding: nitro absolutes and corrected real air are reference_only', () => {
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'evo');
    assert.equal(snap.provider, 'a9garage');
    assert.equal(snap.encoding, 'a9_lab_unproductized');

    // Ground and max air remain calculated catalog leaves.
    assert.equal(snap.metrics.groundTopSpeed.availability, 'calculated');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');

    assert.equal(snap.metrics.correctedRealAir.availability, 'reference_only');
    assert.equal(snap.metrics.correctedRealAir.valueMph, null);
    assert.equal(snap.metrics.correctedRealAir.valueKmh, null);
    assert.equal(snap.metrics.correctedRealAir.baselineMph, null);

    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.availability, 'reference_only');
      assert.equal(row.absoluteMph, null);
      assert.equal(row.boostOverGroundMph, null);
      assert.equal(row.goldMaxMph, null);
      assert.equal(row.tunedMph, null);
      assert.equal(row.evoDeltaMph, null);
    }
    const gain = snap.metrics.dynamics.find((row) => row.key === 'nitro_speed_gain');
    assert.equal(gain.value, null);
    assert.equal(gain.availability, 'unavailable');
    assert.ok(snap.disclosures.some((line) => /not productized/.test(line)));
    assert.equal(snap.source, 'mixed');
  });
});

test('provider is never switched to recover metrics (A9 selection stays A9 even with ASEC present)', () => {
  const asecIndex = shelbyEvoIndex();
  const a9Index = a9ShelbyIndex();
  const both = buildEvoReferenceDocument({
    asecVehicles: [asecIndex[SHELBY_ID].bundles.asec],
    a9Vehicles: [a9Index[SHELBY_ID].bundles.a9garage],
    acquiredAt: 'fixture-t0',
  });
  withIndex({[SHELBY_ID]: both.vehicles[0]}, () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
    const snap = snapshot(car);
    assert.equal(snap.provider, 'a9garage');
    assert.equal(snap.metrics.nitroModes.every((row) => row.availability === 'reference_only'), true);
    const asecCar = shelbyCar();
    assert.equal(snapshot(asecCar).provider, 'asec');
  });
});

test('Standard car, no selected reference bundle: configured ground only; air/nitro unavailable', () => {
  withIndex(null, () => {
    const car = shelbyCar({evoConfiguration: null, raw: {evo: false}});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'standard');
    assert.equal(snap.provider, null);
    assert.equal(snap.encoding, null);
    assert.equal(snap.speedBreakdown, null);
    const ground = snap.metrics.groundTopSpeed;
    assert.equal(ground.availability, 'calculated');
    assert.equal(ground.valueMph, 186);
    assert.equal(ground.valueKmh, 299.3);
    assert.equal(ground.baselineMph, null);
    assert.equal(ground.deltaMph, null);
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'unavailable');
    assert.equal(snap.metrics.correctedRealAir.availability, 'unavailable');
    assert.deepEqual(snap.metrics.nitroModes.map((row) => row.mode), MODES);
    assert.ok(snap.metrics.nitroModes.every((row) => row.availability === 'unavailable' && row.absoluteMph == null));
    const byKey = Object.fromEntries(snap.metrics.dynamics.map((row) => [row.key, row]));
    assert.equal(byKey.acceleration_air.availability, 'unavailable');
    assert.equal(byKey.handling.value, 58.97);
    assert.equal(byKey.weight.availability, 'unavailable');
    assert.equal(snap.source, 'calculated');
  });
});

test('Standard gold-max car with selected ASEC bundle: air + nitro modes from reference evaluation', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard'})});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'standard');
    assert.equal(snap.provider, 'asec');
    assert.equal(snap.metrics.groundTopSpeed.valueMph, 186);
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');
    assert.equal(snap.metrics.maximumAirSpeed.valueKmh, 387);
    assert.equal(snap.metrics.maximumAirSpeed.baselineMph, null);
    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.availability, 'calculated');
      assert.equal(row.absoluteMph, 194.5); // (299.9 + 13.1) km/h
      assert.equal(row.goldMaxMph, null);
      assert.equal(row.tunedMph, null);
      assert.equal(row.evoDeltaMph, null);
    }
    assert.ok(snap.disclosures.some((line) => /gold-max reference package/.test(line)));
  });
});

test('Standard non-gold-max parts with selected bundle: no air/nitro absolutes', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({gold: false, evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard'})});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'standard');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'unavailable');
    assert.ok(snap.metrics.nitroModes.every((row) => row.availability === 'unavailable'));
  });
});

test('Standard car with A9 selection keeps nitro reference_only (no provider switch)', () => {
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard', provider: 'a9garage'})});
    const snap = snapshot(car);
    assert.equal(snap.provider, 'a9garage');
    assert.ok(snap.metrics.nitroModes.every((row) => row.availability === 'reference_only' && row.absoluteMph == null));
    assert.equal(snap.metrics.correctedRealAir.availability, 'reference_only');
  });
});

test('air acceleration is unavailable on every path', () => {
  const cases = [
    () => withIndex(shelbyEvoIndex(), () => snapshot(shelbyCar())),
    () => withIndex(a9ShelbyIndex(), () => snapshot(shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})}))),
    () => withIndex(null, () => snapshot(shelbyCar({evoConfiguration: null, raw: {evo: false}}))),
    () => withIndex(shelbyEvoIndex(), () => snapshot(shelbyCar(), {evoGate: ALL_GATES_OFF})),
  ];
  for (const run of cases) {
    const snap = run();
    const row = snap.metrics.dynamics.find((entry) => entry.key === 'acceleration_air');
    assert.ok(row);
    assert.equal(row.value, null);
    assert.equal(row.availability, 'unavailable');
    assert.ok(snap.disclosures.some((line) => /Air acceleration unavailable/.test(line)));
  }
});

test('workspaceEndpointPref is accepted and leaves configured ground intact', () => {
  withIndex(null, () => {
    const car = shelbyCar({evoConfiguration: null, raw: {evo: false}});
    const withheld = snapshot(car, {workspaceEndpointPref: null});
    const preferred = snapshot(car, {workspaceEndpointPref: 'asec'});
    assert.equal(withheld.configuration, 'standard');
    assert.equal(preferred.configuration, 'standard');
    assert.equal(typeof preferred.metrics.groundTopSpeed.valueMph, 'number');
  });
});
