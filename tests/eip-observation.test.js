import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateEipObservation, EIP_OBSERVATION_SCHEMA, summarizeEipEffectCoverage} from '../src/eip-observation.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const perf = {rank: 1000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60};

const record = (over = {}) => ({
  schema: EIP_OBSERVATION_SCHEMA,
  car_id: 'lotus-e-r9',
  owned_stars: 5,
  attribute: 'handling',
  eip_before: 0,
  eip_after: 1,
  performance_before: perf,
  performance_after: {...perf, rank: 1007, handling: 71},
  attestation: {
    no_unrelated_configuration_change: true,
    observed_in_game: true,
  },
  modifiers_inactive: true,
  units: {top_speed: 'mph'},
  game_version: '2026.12',
  observed_at: '2026-12-11T18:00:00.000Z',
  screenshot_ref: null,
  notes: null,
  ...over,
});

const messages = (result) => result.errors.join('\n');

test('valid EIP observation is accepted and stays experimental', () => {
  const result = validateEipObservation(record());
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.validated, false);
  assert.equal(result.experimental, true);
  assert.equal(result.productionUse, false);
  const omitted = record();
  delete omitted.screenshot_ref;
  delete omitted.notes;
  omitted.game_version = null;
  assert.equal(validateEipObservation(omitted).ok, true);
});

test('missing or false attestation is rejected', () => {
  const missing = record();
  delete missing.attestation;
  const a = validateEipObservation(missing);
  assert.equal(a.ok, false);
  assert.match(messages(a), /attestation/);
  const unrelated = validateEipObservation(record({
    attestation: {no_unrelated_configuration_change: false, observed_in_game: true},
  }));
  assert.equal(unrelated.ok, false);
  assert.match(messages(unrelated), /no_unrelated_configuration_change/);
  const inGame = validateEipObservation(record({
    attestation: {no_unrelated_configuration_change: true, observed_in_game: false},
  }));
  assert.equal(inGame.ok, false);
  assert.match(messages(inGame), /observed_in_game/);
});

test('bad attribute, identity, stars, and schema are rejected', () => {
  assert.match(messages(validateEipObservation(record({attribute: 'speed'}))), /attribute/);
  assert.match(messages(validateEipObservation(record({attribute: 'nitrous'}))), /attribute/);
  assert.match(messages(validateEipObservation(record({car_id: 'Lotus E R9'}))), /car_id/);
  assert.match(messages(validateEipObservation(record({car_id: ''}))), /car_id/);
  assert.match(messages(validateEipObservation(record({owned_stars: 0}))), /owned_stars/);
  assert.match(messages(validateEipObservation(record({owned_stars: 7}))), /owned_stars/);
  assert.match(messages(validateEipObservation(record({owned_stars: 4.5}))), /owned_stars/);
  assert.match(messages(validateEipObservation(record({schema: 'garageledger-effect-observation-1'}))), /schema/);
  assert.equal(validateEipObservation(record({
    owned_stars: 1,
    attribute: 'nitro',
    performance_after: {...perf, rank: 1007, nitro: 61},
  })).ok, true);
  assert.equal(validateEipObservation(record({owned_stars: 6})).ok, true);
});

test('negative or non-integer EIP counts are rejected', () => {
  assert.match(messages(validateEipObservation(record({eip_after: -1}))), /eip_after/);
  assert.match(messages(validateEipObservation(record({eip_before: -2}))), /eip_before/);
  assert.match(messages(validateEipObservation(record({eip_before: 1.5, eip_after: 2}))), /eip_before/);
  assert.match(messages(validateEipObservation(record({eip_before: 2, eip_after: 1}))), /eip_after/);
  assert.equal(validateEipObservation(record({eip_before: 0, eip_after: 0})).ok, true);
});

test('performance must be complete, same-attribute, and non-negative', () => {
  assert.match(messages(validateEipObservation(record({performance_after: {rank: 1007, handling: 71}}))), /Complete positive/);
  assert.match(messages(validateEipObservation(record({
    performance_after: {...perf, rank: 1007, handling: 71, nitro: 61},
  }))), /Other attributes/);
  assert.match(messages(validateEipObservation(record({
    performance_after: {...perf, rank: 990, handling: 71},
  }))), /Negative gain/);
  assert.match(messages(validateEipObservation(record({
    performance_after: {...perf, rank: 1007, handling: 69},
  }))), /Negative gain/);
});

test('modifier state, mph units, version, and timestamp are required', () => {
  assert.match(messages(validateEipObservation(record({modifiers_inactive: false}))), /modifiers_inactive/);
  const dropped = record();
  delete dropped.modifiers_inactive;
  assert.match(messages(validateEipObservation(dropped)), /modifiers_inactive/);
  assert.match(messages(validateEipObservation(record({units: {top_speed: 'km/h'}}))), /units/);
  const noUnits = record();
  delete noUnits.units;
  assert.match(messages(validateEipObservation(noUnits)), /units/);
  assert.match(messages(validateEipObservation(record({game_version: ''}))), /game_version/);
  assert.match(messages(validateEipObservation(record({game_version: 12}))), /game_version/);
  assert.match(messages(validateEipObservation(record({observed_at: 'not a date'}))), /observed_at/);
  assert.match(messages(validateEipObservation(record({screenshot_ref: ' '}))), /screenshot_ref/);
  assert.match(messages(validateEipObservation(record({notes: 4}))), /notes/);
  assert.equal(validateEipObservation(record({
    screenshot_ref: 'private/shots/lotus-handling.png',
    notes: 'one epic installed, no other parts touched',
  })).ok, true);
});

test('a record cannot mark itself validated for production', () => {
  const result = validateEipObservation(record({validated: true}));
  assert.equal(result.ok, false);
  assert.equal(result.validated, false);
  assert.match(messages(result), /self-validated/);
});

test('module does not promote observations into epic_effects', () => {
  const src = fs.readFileSync(path.join(root, 'src/eip-observation.js'), 'utf8');
  assert.doesNotMatch(src, /writeFile|promoteEpic|epic_effects\s*=/);
  assert.doesNotMatch(src, /export function promote/);
  const srcDir = path.join(root, 'src');
  const importsOf = (file) => [...fs.readFileSync(path.join(srcDir, file), 'utf8').matchAll(/from\s+'\.\/([\w-]+\.(?:js|jsx))'/g)].map((m) => m[1]);
  const closure = (entry) => {
    const seen = new Set();
    const walk = (f) => {
      if (seen.has(f)) return;
      seen.add(f);
      if (fs.existsSync(path.join(srcDir, f))) importsOf(f).forEach(walk);
    };
    walk(entry);
    return seen;
  };
  for (const entry of ['upgrade-effects.js', 'quick-config.js', 'refresh-candidates.js', 'catalog-merge.js']) {
    assert.ok(!closure(entry).has('eip-observation.js'), `${entry} reaches eip-observation.js`);
  }
});

test('coverage summary counts cars, validated flags, and EIP below max', () => {
  const summary = summarizeEipEffectCoverage({
    cars: [
      {
        car_id: 'below',
        max_stars: 4,
        star_profiles: {
          3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}},
          4: {epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}},
        },
      },
      {
        car_id: 'max-only',
        max_stars: 5,
        star_profiles: {5: {epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}}},
      },
      {
        car_id: 'validated',
        max_stars: 3,
        epic_effects: {
          top_speed: {stat_gain: 1, stat_validated: true, rank_gain: 2, rank_validated: false},
          nitro: {stat_gain: 1, stat_validated: false, rank_gain: 4, rank_validated: true},
        },
      },
      {car_id: 'empty-effects', max_stars: 3, epic_effects: {}},
      {car_id: 'none', max_stars: 3},
    ],
  });
  assert.equal(summary.totalCars, 5);
  assert.equal(summary.withEpicEffects, 1);
  assert.equal(summary.validatedStat, 1);
  assert.equal(summary.validatedRank, 1);
  assert.equal(summary.eipBelowMax, 1);
  assert.deepEqual(summary.samples.eipBelowMax, ['below']);
});

test('coverage CLI prints a JSON summary for a catalog path', () => {
  const file = path.join(os.tmpdir(), `eip-cov-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify({
    cars: [{
      car_id: 'a',
      max_stars: 4,
      star_profiles: {3: {epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}}},
    }],
  }));
  const res = spawnSync(process.execPath, ['tools/eip_effect_coverage_audit.mjs', file], {encoding: 'utf8', cwd: root});
  fs.unlinkSync(file);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.totalCars, 1);
  assert.equal(out.withEpicEffects, 0);
  assert.equal(out.validatedStat, 0);
  assert.equal(out.validatedRank, 0);
  assert.equal(out.eipBelowMax, 1);
  assert.deepEqual(out.samples.eipBelowMax, ['a']);
});

test('current private cohort has zero validated epic effects', () => {
  const file = path.join(root, 'private/asec-cohort-normalized.json');
  if (!fs.existsSync(file)) return;
  const summary = summarizeEipEffectCoverage(JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.equal(summary.totalCars, 277);
  assert.equal(summary.withEpicEffects, 0);
  assert.equal(summary.validatedStat, 0);
  assert.equal(summary.validatedRank, 0);
  assert.equal(summary.eipBelowMax, 179);
  assert.equal(summary.samples.eipBelowMax.length > 0, true);
  assert.equal(summary.samples.eipBelowMax.length <= 8, true);
});
