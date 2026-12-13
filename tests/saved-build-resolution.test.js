/**
 * PR #58 derive-at-read saved-build resolver.
 * Sanitized Kimera fixture only — no tw5126 / Postgres mutation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  catalogFingerprint,
  configurationFingerprint,
  resolveSavedBuild,
} from '../src/saved-build-resolution.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS_2021 = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const REGULAR = {stage: 12, common: 8, rare: 4};

function reference() {
  return structuredClone(FIXTURE.catalog_reference);
}

function parts(epics) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: REGULAR.stage,
    common: REGULAR.common,
    rare: REGULAR.rare,
    epic: epics[attribute],
  }]));
}

function kimeraCar(epics, extras = {}) {
  return {
    revision: extras.revision ?? 1,
    raw: {
      carId: 'kimera-evo37',
      car: 'Kimera EVO37',
      star: 5,
      upgStar: 5,
      manualRank: 3064,
      evo: extras.evo === true,
      oc: extras.oc === true,
      ...(extras.raw || {}),
    },
    parts: parts(epics),
    maxStars: 5,
    ...extras.car,
  };
}

test('Kimera 2/0/2/1 estimates on: rank 3064 and supported stats', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021), catalog, {estimateEnabled: true});
  assert.equal(result.ok, true);
  assert.equal(result.rank?.value, 3064);
  assert.equal(result.rank?.basis, 'saved_build_calculated');
  assert.equal(result.rank?.rankValidated, false);
  assert.equal(Number(result.metrics.top_speed_mph.value.toFixed(1)), 185);
  assert.equal(result.metrics.top_speed_mph.estimated, false);
  assert.equal(result.metrics.acceleration.value, 80.18);
  assert.equal(result.metrics.handling.value, 78.18);
  assert.equal(result.metrics.nitro.value, 56.41);
  assert.equal(result.metrics.nitro.estimated, true);
  assert.equal(result.metrics.nitro.basis, 'saved_build_estimated');
  assert.equal(result.remaining?.credits, 540_000);
  assert.equal(result.remaining?.parts?.epic, 3);
  assert.ok(result.fingerprints.configuration);
  assert.ok(result.fingerprints.catalog);
});

test('Kimera +1 accel EIP: 3081 / 80.58 estimated / 360k', () => {
  const catalog = {'kimera-evo37': reference()};
  const next = {...EPICS_2021, acceleration: 1};
  const result = resolveSavedBuild(kimeraCar(next), catalog, {estimateEnabled: true});
  assert.equal(result.rank?.value, 3081);
  assert.equal(Number(result.metrics.acceleration.value.toFixed(2)), 80.58);
  assert.equal(result.metrics.acceleration.estimated, true);
  assert.equal(result.remaining?.credits, 360_000);
  assert.equal(result.remaining?.parts?.epic, 2);
});

test('estimates off: nitro unsupported while endpoints remain', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021), catalog, {estimateEnabled: false});
  assert.equal(result.metrics.top_speed_mph.value != null, true);
  assert.equal(result.metrics.nitro.value, null);
  assert.equal(result.metrics.nitro.basis, 'unavailable');
  assert.equal(result.rank?.value, 3064);
});

test('EVO modifier is unsupported', () => {
  const catalog = {'kimera-evo37': reference()};
  const result = resolveSavedBuild(kimeraCar(EPICS_2021, {evo: true}), catalog, {estimateEnabled: true});
  assert.equal(result.ok, false);
  assert.ok(result.unsupportedReasons.includes('modifier_configuration'));
  assert.equal(result.rank, null);
});

test('incomplete parts: missing metric does not invent values', () => {
  const catalog = {'kimera-evo37': reference()};
  const car = kimeraCar(EPICS_2021);
  car.parts.acceleration = {stage: null, common: null, rare: null, epic: null};
  const result = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(result.metrics.acceleration.value, null);
});

test('fingerprints change when parts or catalog release change', () => {
  const ref = reference();
  const catalog = {'kimera-evo37': ref};
  const a = configurationFingerprint(kimeraCar(EPICS_2021));
  const b = configurationFingerprint(kimeraCar({...EPICS_2021, acceleration: 1}));
  assert.notEqual(a, b);
  const c1 = catalogFingerprint(ref);
  ref.release_id = 'changed-release';
  assert.notEqual(c1, catalogFingerprint(ref));
});

test('same resolve result object can be reused (identity cache by fingerprint)', () => {
  const catalog = {'kimera-evo37': reference()};
  const car = kimeraCar(EPICS_2021);
  const first = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  const second = resolveSavedBuild(car, catalog, {estimateEnabled: true});
  assert.equal(first, second);
  const third = resolveSavedBuild(car, catalog, {estimateEnabled: false});
  assert.notEqual(first, third);
});
