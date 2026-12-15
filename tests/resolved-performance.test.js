/**
 * Shared read-only resolved-performance snapshot (Standard + EVO).
 * Reuses the Shelby ASEC fixture shared with the Stage D / Priority F tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceGuidance, resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {
  configurationFingerprint,
  setPerformanceCorrection,
} from '../src/performance-corrections.js';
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

test('A9Garage Lab: Cast Iron nitro is calculated at 198 mph; corrected real air stays reference-only', () => {
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
    const snap = snapshot(car);
    assert.equal(snap.configuration, 'evo');
    assert.equal(snap.provider, 'a9garage');
    assert.equal(snap.encoding, 'a9_lab_corrected');

    assert.equal(snap.metrics.groundTopSpeed.availability, 'calculated');
    assert.equal(snap.metrics.groundTopSpeed.valueKmh, 303.2);
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');

    assert.equal(snap.metrics.correctedRealAir.availability, 'reference_only');
    assert.equal(snap.metrics.correctedRealAir.valueMph, null);
    assert.equal(snap.metrics.correctedRealAir.valueKmh, null);
    assert.equal(snap.metrics.correctedRealAir.baselineMph, null);

    for (const row of snap.metrics.nitroModes) {
      assert.equal(row.availability, 'calculated');
      assert.equal(row.absoluteMph, 198);
      assert.equal(row.tunedMph, 198);
      assert.equal(row.goldMaxMph, 194.5);
      assert.ok(row.boostOverGroundMph > 0);
      assert.notEqual(row.absoluteMph, row.goldMaxMph);
    }
    const gain = snap.metrics.dynamics.find((row) => row.key === 'nitro_speed_gain');
    assert.equal(gain.availability, 'calculated');
    assert.ok(gain.value > 0);
    assert.ok(snap.disclosures.some((line) => /0\.72/.test(line) && /B_stored/.test(line)));
    assert.ok(snap.disclosures.some((line) => /reference-only/.test(line)));
    assert.equal(snap.source, 'mixed');
    assert.equal(car.raw.performance_source, undefined);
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
    const snap = snapshot(car, {workspaceEndpointPref: 'asec'});
    assert.equal(snap.provider, 'a9garage');
    assert.equal(snap.encoding, 'a9_lab_corrected');
    assert.equal(snap.metrics.nitroModes[0].absoluteMph, 198);
    const asecCar = shelbyCar();
    const asec = snapshot(asecCar, {workspaceEndpointPref: 'a9garage'});
    assert.equal(asec.provider, 'asec');
    assert.equal(asec.encoding, 'additive_boost');
    assert.equal(asec.metrics.nitroModes[0].absoluteMph, 196.5);
    assert.notEqual(snap.metrics.nitroModes[0].absoluteMph, asec.metrics.nitroModes[0].absoluteMph);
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

test('Standard gold-max A9 selection calculates Lab nitro and keeps corrected real air reference-only', () => {
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard', provider: 'a9garage'})});
    const snap = snapshot(car, {workspaceEndpointPref: 'asec'});
    assert.equal(snap.provider, 'a9garage');
    assert.equal(snap.encoding, 'a9_lab_corrected');
    assert.equal(snap.referencePackage, 'gold-max');
    // Ground equals stock, so the 0.72 term is zero and the absolute matches additive 194.5 mph.
    assert.ok(snap.metrics.nitroModes.every((row) => row.availability === 'calculated' && row.absoluteMph === 194.5));
    assert.equal(snap.metrics.correctedRealAir.availability, 'reference_only');
    assert.equal(snap.metrics.correctedRealAir.valueMph, null);
    assert.ok(snap.disclosures.some((line) => /gold-max reference package/.test(line)));
  });
});

test('Standard gold-max without an EVO selection uses the saved endpoint provider', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({
      evoConfiguration: null,
      raw: {evo: false, compatible_endpoint_provider: 'asec'},
    });
    const snap = snapshot(car, {workspaceEndpointPref: 'a9garage'});
    assert.equal(snap.configuration, 'standard');
    assert.equal(snap.provider, 'asec');
    assert.equal(snap.referencePackage, 'gold-max');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');
    assert.equal(snap.metrics.maximumAirSpeed.valueKmh, 387);
    assert.ok(snap.metrics.nitroModes.every((row) => row.availability === 'calculated' && row.absoluteMph === 194.5));
    assert.ok(snap.disclosures.some((line) => /gold-max reference package/.test(line)));
    assert.equal(car.raw.performance_source, undefined);
  });
});

test('workspace endpoint preference supplies the gold-max reference when the car has no saved provider', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({evoConfiguration: null, raw: {evo: false}});
    const snap = snapshot(car, {workspaceEndpointPref: 'asec'});
    assert.equal(snap.provider, 'asec');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');
    assert.equal(snap.metrics.nitroModes[0].absoluteMph, 194.5);
  });
});

test('a missing preferred bundle does not switch to the other provider', () => {
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({
      evoConfiguration: null,
      raw: {evo: false, compatible_endpoint_provider: 'asec'},
    });
    const snap = snapshot(car);
    assert.equal(snap.provider, 'asec');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'unavailable');
    assert.ok(snap.metrics.nitroModes.every((row) => row.absoluteMph == null && row.availability === 'unavailable'));
    assert.ok(snap.disclosures.some((line) => /not substituted/.test(line)));
  });
});

test('corrected nitro and air clear stale EVO deltas and stay exportable as manual', async () => {
  const {buildExportVehicle} = await import('../src/garage-export.js');
  withIndex(a9ShelbyIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
    const fp = configurationFingerprint(car);
    let raw = setPerformanceCorrection(car.raw, 'maximum_air_speed', {
      value: 333.3, source: 'manual_entry', configuration_fingerprint: fp,
    });
    raw = setPerformanceCorrection(raw, 'nitro_mode_nitro', {
      value: 210.5, source: 'manual_entry', configuration_fingerprint: fp,
    });
    const corrected = {...car, raw};
    const snap = snapshot(corrected);
    assert.equal(snap.metrics.maximumAirSpeed.deltaMph, null);
    assert.equal(snap.metrics.nitroModes.find((r) => r.mode === 'nitro').evoDeltaMph, null);
    assert.equal(snap.metrics.nitroModes.find((r) => r.mode === 'nitro').availability, 'manual');
    const exported = buildExportVehicle(corrected, shelbyCatalog(), {
      estimateEnabled: false, includeExtended: true,
    });
    const normal = exported.extended.nitro_modes.find((r) => r.mode === 'nitro');
    assert.equal(normal.absolute_mph, 210.5);
    assert.equal(normal.availability, 'manual');
    assert.equal(exported.extended.maximum_air_speed.value_mph, 333.3);
  });
});

test('active correction overlays one metric and recomputes boost without Manual mode', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar();
    const before = snapshot(car);
    const ground = before.metrics.groundTopSpeed.valueMph;
    const raw = setPerformanceCorrection(car.raw, 'nitro_mode_nitro', {
      value: ground + 12.5,
      source: 'manual_entry',
      configuration_fingerprint: configurationFingerprint(car),
    });
    assert.equal(raw.performance_source, undefined);
    const snap = snapshot({...car, raw});
    const normal = snap.metrics.nitroModes.find((row) => row.mode === 'nitro');
    assert.equal(normal.absoluteMph, ground + 12.5);
    assert.equal(normal.boostOverGroundMph, 12.5);
    assert.equal(normal.availability, 'manual');
    assert.equal(normal.provenance, 'manual_entry');
    const explosive = snap.metrics.nitroModes.find((row) => row.mode === 'explosive');
    assert.equal(explosive.availability, 'calculated');
    assert.notEqual(explosive.absoluteMph, ground + 12.5);
    const gain = snap.metrics.dynamics.find((row) => row.key === 'nitro_speed_gain');
    assert.equal(gain.value, 12.5);
    assert.equal(gain.availability, 'manual');
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'calculated');
    assert.notEqual(snap.metrics.maximumAirSpeed.valueMph, 0);
    assert.equal(raw.performance_source, undefined);
  });
});

test('provider guidance correction is provenance-tagged and stale corrections are not applied', () => {
  withIndex(null, () => {
    const car = shelbyCar({evoConfiguration: null, raw: {evo: false}});
    const fp = configurationFingerprint(car);
    let raw = setPerformanceCorrection(car.raw, 'maximum_air_speed', {
      value: 240.5,
      source: 'provider_guidance',
      provider: 'asec',
      configuration_fingerprint: fp,
      note: 'gold-max reference package',
    });
    raw = setPerformanceCorrection(raw, 'rank', {
      value: 2700,
      source: 'manual_entry',
      configuration_fingerprint: 'previous-configuration',
    });
    const snap = snapshot({...car, raw});
    assert.equal(snap.metrics.maximumAirSpeed.valueMph, 240.5);
    assert.equal(snap.metrics.maximumAirSpeed.availability, 'manual');
    assert.equal(snap.metrics.maximumAirSpeed.provenance, 'provider_guidance');
    assert.match(snap.metrics.maximumAirSpeed.note, /ASEC guidance/);
    const rank = snap.metrics.dynamics.find((row) => row.key === 'rank');
    assert.notEqual(rank.value, 2700);
    assert.ok(snap.disclosures.some((line) => /previous configuration/.test(line) && /not applied/.test(line)));
    assert.equal(raw.performance_source, undefined);
    assert.equal(snap.metrics.correctedRealAir.valueMph, null);
  });
});

test('A9 and ASEC guidance stay separate and do not change the snapshot provider', () => {
  const both = buildEvoReferenceDocument({
    asecVehicles: [shelbyEvoIndex()[SHELBY_ID].bundles.asec],
    a9Vehicles: [a9ShelbyIndex()[SHELBY_ID].bundles.a9garage],
    acquiredAt: 'fixture-t0',
  });
  withIndex({[SHELBY_ID]: both.vehicles[0]}, () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
    const before = JSON.stringify(car);
    const snap = snapshot(car);
    const guidance = performanceGuidance(car, shelbyCatalog(), {evoGate: ALL_GATES_ON});
    assert.equal(JSON.stringify(car), before);
    assert.equal(snap.provider, 'a9garage');
    assert.equal(guidance.a9garage.values.nitro_mode_nitro, 198);
    assert.equal(guidance.asec.values.nitro_mode_nitro, 196.5);
    assert.equal(guidance.a9garage.values.corrected_real_air, undefined);
    assert.equal(typeof guidance.asec.values.corrected_real_air, 'number');
    assert.equal(guidance.a9garage.referencePackage, null);
    assert.equal(guidance.asec.referencePackage, null);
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
