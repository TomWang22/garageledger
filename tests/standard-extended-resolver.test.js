/**
 * resolvePerformanceSnapshot + performanceGuidance Standard-extended overlay.
 * Synthetic fixtures only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performanceGuidance, resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {
  configurationFingerprint,
  setPerformanceCorrection,
} from '../src/performance-corrections.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {
  activateStandardExtendedDocument,
  clearStandardExtendedDocument,
} from '../src/standard-extended-loader.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/standard-extended/synthetic-cohort.json');
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KMH_PER_MPH = 1.609344;

function syntheticDoc() {
  return JSON.parse(readFileSync(FIXTURE, 'utf8'));
}

function upgradeCosts(maxStars) {
  return METRICS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= maxStars; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
      rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
      rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
    }
    rows.push({metric, kind: 'epic', slot: 1, required_stars: maxStars, credits: 5000});
    return rows;
  });
}

function ref(carId, {
  maxStars = 5,
  max = {rank: 4000, top_speed_mph: 400 / KMH_PER_MPH, acceleration: 80, handling: 60, nitro: 30},
  stock = {rank: 3000, top_speed_mph: 380 / KMH_PER_MPH, acceleration: 70, handling: 50, nitro: 20},
} = {}) {
  return {
    car_id: carId,
    class: 'S',
    max_stars: maxStars,
    stock_stats: stock,
    max_stats: max,
    raw: {
      max_stars: maxStars,
      stock_stats: stock,
      max_stats: max,
      upgrade_costs_complete: true,
      upgrade_costs: upgradeCosts(maxStars),
      star_profiles: {
        [maxStars]: {
          stage: maxStars,
          common: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          rare: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: max,
        },
      },
    },
  };
}

function zeros() {
  return Object.fromEntries(METRICS.map((m) => [m, {stage: 0, common: 0, rare: 0, epic: 0}]));
}

function goldCar(carId, reference, extra = {}) {
  const {raw: rawExtra, ...rest} = extra;
  return {
    raw: {carId, car: carId, star: reference.max_stars, evo: false, ...rawExtra},
    maxStars: reference.max_stars,
    parts: maxPartsFromReference(reference),
    class: 'S',
    ...rest,
  };
}

function stockCar(carId, reference) {
  return {
    raw: {carId, car: carId, star: 1, evo: false},
    maxStars: reference.max_stars,
    parts: zeros(),
    class: 'S',
  };
}

function partialCar(carId, reference) {
  return {
    raw: {carId, car: carId, star: 3, evo: false},
    maxStars: reference.max_stars,
    parts: {
      top_speed: {stage: 3, common: 2, rare: 1, epic: 0},
      acceleration: {stage: 3, common: 2, rare: 1, epic: 0},
      handling: {stage: 3, common: 2, rare: 1, epic: 0},
      nitro: {stage: 3, common: 2, rare: 1, epic: 0},
    },
    class: 'S',
  };
}

function snap(car, catalog, options = {}) {
  return resolvePerformanceSnapshot(car, catalog, {
    standardExtendedDocument: syntheticDoc(),
    ...options,
  });
}

test('gold-max Standard resolves published air + four nitro absolutes with reference_only provenance', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const car = goldCar(carId, reference);
  const s = snap(car, catalog);
  assert.equal(s.configuration, 'standard');
  assert.equal(s.metrics.maximumAirSpeed.availability, 'reference_only');
  assert.equal(s.metrics.maximumAirSpeed.provenance, 'standard_extended_published_absolute');
  assert.ok(Math.abs(s.metrics.maximumAirSpeed.valueKmh - 520) < 0.05);
  assert.deepEqual(s.metrics.nitroModes.map((r) => r.mode), ['nitro', 'explosive', 'perfect', 'shock']);
  for (const row of s.metrics.nitroModes) {
    assert.equal(row.availability, 'reference_only');
    assert.ok(Math.abs(row.absoluteKmh - 430) < 0.05 || Math.abs((row.absoluteMph * KMH_PER_MPH) - 430) < 0.2);
  }
  // No Lab formula — boost only when compatible; here gold ground matches synthetic 400
  assert.equal(s.publishedGoldMaxReference?.available, true);
  assert.equal(s.publishedGoldMaxReference.maximumAirSpeedKmh, 520);
  assert.match(s.disclosures.join(' '), /published|gold-max|Standard-extended/i);
});

test('stock package keeps actual extended unavailable and exposes separate published reference section', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const car = stockCar(carId, reference);
  const s = snap(car, catalog);
  assert.equal(s.metrics.maximumAirSpeed.availability, 'unavailable');
  assert.equal(s.metrics.maximumAirSpeed.valueMph, null);
  assert.equal(s.publishedGoldMaxReference?.available, true);
  assert.equal(s.publishedGoldMaxReference.maximumAirSpeedKmh, 520);
  assert.ok(s.metrics.nitroModes.every((r) => r.availability === 'unavailable' && r.absoluteMph == null));
});

test('partial package does not silently substitute published reference as installed performance', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const car = partialCar(carId, reference);
  const s = snap(car, catalog);
  assert.equal(s.metrics.maximumAirSpeed.availability, 'unavailable');
  assert.equal(s.publishedGoldMaxReference?.available, true);
  assert.match(s.disclosures.join(' '), /not interpolated|partial|published/i);
});

test('per-metric correction retains precedence over Standard-extended reference', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  let car = goldCar(carId, reference);
  const fp = configurationFingerprint(car);
  car = {
    ...car,
    raw: setPerformanceCorrection(car.raw, 'maximum_air_speed', {
      value: 200,
      unit: 'mph',
      source: 'manual_entry',
      configuration_fingerprint: fp,
    }),
  };
  const s = snap(car, catalog);
  assert.equal(s.metrics.maximumAirSpeed.availability, 'manual');
  assert.equal(s.metrics.maximumAirSpeed.valueMph, 200);
});

test('provider preference selects A9 values; strict agreement withholds disputed metrics', () => {
  const carId = 'synth-provider-conflict';
  const reference = ref(carId, {
    max: {rank: 3500, top_speed_mph: 350 / KMH_PER_MPH, acceleration: 75, handling: 55, nitro: 28},
  });
  const catalog = {[carId]: reference};
  const carA9 = goldCar(carId, reference, {raw: {compatible_endpoint_provider: 'a9garage'}});
  const prefer = snap(carA9, catalog, {workspaceEndpointPref: 'a9garage', standardExtendedAgreementMode: 'prefer_saved'});
  assert.ok(Math.abs(prefer.metrics.maximumAirSpeed.valueKmh - 480) < 0.05);

  const strictCar = goldCar(carId, reference, {raw: {compatible_endpoint_provider: 'a9garage'}});
  const strict = snap(strictCar, catalog, {
    workspaceEndpointPref: 'a9garage',
    standardExtendedAgreementMode: 'strict_agreement',
  });
  assert.equal(strict.metrics.maximumAirSpeed.availability, 'unavailable');
  assert.equal(strict.publishedGoldMaxReference?.withheldDueToDisagreement, true);
});

test('air-only vehicle resolves air and leaves nitro modes unavailable', () => {
  const carId = 'synth-air-only';
  const reference = ref(carId, {
    max: {rank: 4100, top_speed_mph: 410 / KMH_PER_MPH, acceleration: 78, handling: 58, nitro: 29},
  });
  const catalog = {[carId]: reference};
  const s = snap(goldCar(carId, reference), catalog);
  assert.equal(s.metrics.maximumAirSpeed.availability, 'reference_only');
  assert.ok(Math.abs(s.metrics.maximumAirSpeed.valueKmh - 555) < 0.05);
  assert.ok(s.metrics.nitroModes.every((r) => r.availability === 'unavailable'));
});

test('nismo-like anomaly preserves published values but suppresses boost over ground', () => {
  const carId = 'synth-nismo-anomaly';
  const reference = ref(carId, {
    max: {rank: 4200, top_speed_mph: 420 / KMH_PER_MPH, acceleration: 77, handling: 57, nitro: 27},
  });
  const catalog = {[carId]: reference};
  const s = snap(goldCar(carId, reference), catalog);
  assert.equal(s.metrics.maximumAirSpeed.availability, 'reference_only');
  const normal = s.metrics.nitroModes.find((r) => r.mode === 'nitro');
  assert.equal(normal.availability, 'reference_only');
  assert.equal(normal.boostOverGroundMph, null);
  assert.equal(s.publishedGoldMaxReference.boostCompatible, false);
  assert.match(s.disclosures.join(' '), /boost|incompatible|anomal/i);
});

test('without inject, Standard-extended stays inactive (authorized active coverage 0)', () => {
  clearStandardExtendedDocument();
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const s = resolvePerformanceSnapshot(goldCar(carId, reference), catalog, {});
  assert.equal(s.metrics.maximumAirSpeed.availability, 'unavailable');
  assert.equal(s.publishedGoldMaxReference?.available ?? false, false);
});

test('performanceGuidance fills extended chips from synthetic inject without EVO', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const catalogViews = {asec: {[carId]: reference}, a9: {[carId]: reference}};
  const car = goldCar(carId, reference);
  const g = performanceGuidance(car, catalog, {
    catalogViews,
    standardExtendedDocument: syntheticDoc(),
  });
  assert.ok(g.asec.values.maximum_air_speed);
  assert.ok(g.a9garage.values.maximum_air_speed);
  assert.ok(g.asec.values.nitro_mode_nitro);
  assert.equal(g.asec.unavailable?.maximum_air_speed, undefined);
});

test('stock Correct-values guidance does not inject gold-max extended chips as Use-provider fills', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const catalog = {[carId]: reference};
  const catalogViews = {asec: {[carId]: reference}, a9: {[carId]: reference}};
  const car = stockCar(carId, reference);
  const g = performanceGuidance(car, catalog, {
    catalogViews,
    standardExtendedDocument: syntheticDoc(),
  });
  assert.equal(g.asec.referencePackage, 'stock');
  assert.equal(g.asec.values.maximum_air_speed, undefined);
  assert.equal(g.a9garage.values.nitro_mode_nitro, undefined);
});

test('global synthetic activate + clear does not attest reuse', () => {
  clearStandardExtendedDocument();
  const doc = syntheticDoc();
  activateStandardExtendedDocument(doc, {syntheticTestInject: true});
  assert.equal(doc.reuse_attested, false);
  assert.equal(doc.reuse_authorized, false);
  clearStandardExtendedDocument();
});
