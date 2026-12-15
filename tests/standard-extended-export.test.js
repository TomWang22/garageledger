/**
 * Export separates configured extended metrics from published gold-max reference.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildExportVehicle} from '../src/garage-export.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/standard-extended/synthetic-cohort.json');
const KMH_PER_MPH = 1.609344;
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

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

function ref(carId) {
  const maxStars = 5;
  const max = {rank: 4000, top_speed_mph: 400 / KMH_PER_MPH, acceleration: 80, handling: 60, nitro: 30};
  const stock = {rank: 3000, top_speed_mph: 380 / KMH_PER_MPH, acceleration: 70, handling: 50, nitro: 20};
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

test('export keeps configured extended and published_gold_max_reference separate', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const car = {
    raw: {carId, car: 'Synthetic Goldmax', star: 5, evo: false, locked: false},
    maxStars: 5,
    parts: maxPartsFromReference(reference),
    class: 'S',
    active: true,
  };
  const vehicle = buildExportVehicle(car, {[carId]: reference}, {
    includeExtended: true,
    standardExtendedDocument: syntheticDoc(),
  });
  assert.equal(vehicle.extended.maximum_air_speed.availability, 'reference_only');
  assert.ok(vehicle.published_gold_max_reference);
  assert.equal(vehicle.published_gold_max_reference.available, true);
  assert.equal(vehicle.published_gold_max_reference.maximum_air_speed_kmh, 520);
  assert.equal(vehicle.published_gold_max_reference.package_context, 'gold_max_published_reference');
  assert.ok(Array.isArray(vehicle.published_gold_max_reference.nitro_modes));
  assert.equal(vehicle.published_gold_max_reference.nitro_modes.length, 4);
});

test('stock export leaves configured air unavailable but still exports published reference block', () => {
  const carId = 'synth-goldmax-agree';
  const reference = ref(carId);
  const car = {
    raw: {carId, car: 'Synthetic Stock', star: 1, evo: false, locked: false},
    maxStars: 5,
    parts: Object.fromEntries(METRICS.map((m) => [m, {stage: 0, common: 0, rare: 0, epic: 0}])),
    class: 'S',
    active: true,
  };
  const vehicle = buildExportVehicle(car, {[carId]: reference}, {
    includeExtended: true,
    standardExtendedDocument: syntheticDoc(),
  });
  assert.equal(vehicle.extended.maximum_air_speed.availability, 'unavailable');
  assert.equal(vehicle.extended.maximum_air_speed.value_mph, null);
  assert.equal(vehicle.published_gold_max_reference.available, true);
  assert.equal(vehicle.published_gold_max_reference.maximum_air_speed_kmh, 520);
});
