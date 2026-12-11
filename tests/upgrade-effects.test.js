import test from 'node:test';
import assert from 'node:assert/strict';
import {
  effectRecord,
  deriveEpicPackageCandidates,
  calculateConfiguration,
  enumerateEipDistributions,
} from '../src/upgrade-effects.js';
import {preview, applyQuick} from '../src/quick-config.js';
import {validateCatalogEnvelope, withReleaseDefaults} from '../src/catalog-release.js';
import {buildIdentityRegistry, detectIdentityConflicts, REVIEWED_ALIASES} from '../src/identity-map.js';

const stock = {rank: 1000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60};
const full = {rank: 1200, top_speed_mph: 210, acceleration: 90, handling: 80, nitro: 70};
const noEip = {rank: 1100, top_speed_mph: 205, acceleration: 85, handling: 75, nitro: 65};

function car(overrides = {}) {
  return {active: true, revision: 1, status: 'verified', current: stock, raw: {carId: 'fixture-car', car: 'Fixture', star: 6, upgStar: 6, ...overrides}};
}

function ref(overrides = {}) {
  return {
    car_id: 'fixture-car',
    max_stars: 6,
    stock_stats: stock,
    no_eip_stats: noEip,
    star_profiles: {
      1: {stats: {...stock, rank: 1050}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      4: {stats: {...stock, rank: 1120}, epic: {top_speed: 0, acceleration: 1, handling: 1, nitro: 0}},
      5: {stats: {...stock, rank: 1160}, epic: {top_speed: 1, acceleration: 2, handling: 2, nitro: 1}},
      6: {stats: full, epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}},
    },
    raw: {
      game_version: 'patch-test',
      game_version_compatible: true,
      star_profiles: {
        1: {stats: {...stock, rank: 1050}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        4: {stats: {...stock, rank: 1120}, epic: {top_speed: 0, acceleration: 1, handling: 1, nitro: 0}},
        5: {stats: {...stock, rank: 1160}, epic: {top_speed: 1, acceleration: 2, handling: 2, nitro: 1}},
        6: {stats: full, epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}},
      },
      no_eip_stats: noEip,
      epic_effects: {},
    },
    ...overrides,
  };
}

test('slot-specific validated effects subtract only missing slots', () => {
  const effects = [1, 2].map((slot) => effectRecord({
    carId: 'fixture-car', gameVersion: 'patch-test', attribute: 'top_speed', profile: 6, slot,
    statContribution: slot === 2 ? 3 : 2, rankContribution: 10, statValidated: true, rankValidated: true,
  }));
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, 207);
  assert.equal(r.stats.rank, 1190);
  assert.equal(r.fieldStatus.top_speed_mph, 'resolved');
});

test('asymmetric EIP requirements reject over-allocation', () => {
  const r = preview(car({star: 4}), ref(), 4, {top_speed: 1});
  assert.ok(r.issues.some((x) => x.includes('Invalid missing count')));
  assert.equal(r.stats.top_speed_mph, null);
});

test('unknown effects keep performance null without inventing values', () => {
  const r = preview(car(), ref(), 6, {acceleration: 1});
  assert.equal(r.stats.acceleration, null);
  assert.ok(r.issues.some((x) => x.includes('Stat effect unavailable')));
});

test('derived package averages stay unvalidated candidates', () => {
  const derived = deriveEpicPackageCandidates(ref());
  assert.equal(derived.status, 'unvalidated_candidates');
  assert.ok(derived.effects.every((e) => e.validated === false));
  const r = calculateConfiguration(car(), ref(), 6, {nitro: 1}, {effects: derived.effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.nitro, null);
  assert.ok(r.candidates.length > 0);
});

test('game version incompatibility blocks calculation', () => {
  const blocked = ref({raw: {...ref().raw, game_version_compatible: false}});
  const r = calculateConfiguration(car(), blocked, 0, {});
  assert.ok(r.blockers.some((x) => /incompatible/i.test(x)));
  assert.equal(r.stats.rank, null);
});

test('total EIP count enumerates distributions instead of allocating', () => {
  const r = calculateConfiguration(car(), ref(), 5, {}, {totalEipCount: 2});
  assert.ok(r.blockers.some((x) => /ambiguous/i.test(x)));
  assert.ok(enumerateEipDistributions(ref(), 5, 2).length > 1);
  assert.equal(r.stats.rank, null);
});

test('EVO separation bypasses reference calculation', () => {
  const r = preview(car({evo: true}), ref(), 0, {});
  assert.equal(r.stats.rank, null);
  assert.ok(r.issues.some((x) => /EVO/i.test(x)));
});

test('locked future slots reported relative to owned stars', () => {
  const r = preview(car({star: 4}), ref(), 4, {});
  assert.equal(r.lockedSlots.top_speed, 2);
  assert.equal(r.lockedSlots.acceleration, 1);
});

test('no-EIP endpoint used when all slots missing at max', () => {
  const r = preview(car(), ref(), 6, {top_speed: 2, acceleration: 2, handling: 2, nitro: 2});
  assert.equal(r.stats.rank, 1100);
  assert.equal(r.stats.acceleration, 85);
});

test('observation preserved when reference candidate saved', () => {
  const c = car();
  c.current = {...stock, rank: 9999};
  const state = {cars: [c], catalog: { 'fixture-car': ref() }};
  const next = applyQuick(state, 'fixture-car', 6, {});
  assert.equal(next.cars[0].current.rank, 9999);
  assert.equal(next.cars[0].raw.carId, 'fixture-car');
  assert.equal(next.cars[0].quickCandidate.stats.rank, 1200);
});

test('catalog envelope rejects unknown game version marked compatible', () => {
  assert.throws(() => validateCatalogEnvelope(withReleaseDefaults({
    provider: 'asec', version: 't', source_url: 'https://asec.tools/', cars: [{car_id: 'x'}],
    game_version: 'unknown', game_version_compatible: true, reuse_authorized: true,
  })), /Unknown game versions/);
});

test('redistribution requires reuse authorization', () => {
  assert.throws(() => validateCatalogEnvelope(withReleaseDefaults({
    provider: 'asec', version: 't', source_url: 'https://asec.tools/', cars: [{car_id: 'x'}],
    reuse_authorized: false, redistribution_authorized: true,
  })), /redistribution_authorized requires reuse_authorized/);
});

test('identity registry reports conflict-free reviewed aliases', () => {
  const registry = buildIdentityRegistry();
  assert.equal(registry.conflictFree, true);
  assert.ok(registry.count >= 9);
  assert.deepEqual(detectIdentityConflicts([
    ...REVIEWED_ALIASES,
    {canonicalId: 'dup', displayName: 'Lotus E-R9', asecId: 999, a9Slug: 'dup', aliases: ['Lotus E-R9'], status: 'exact'},
  ]).some((c) => c.type === 'ambiguous_alias'), true);
});

test('synthetic Camaro-style zero EIP profile calculates stock and max', () => {
  const zero = {
    car_id: 'chevrolet-camaro-lt',
    max_stars: 3,
    stock_stats: {rank: 556, top_speed_mph: 164.66, acceleration: 51.4, handling: 41.17, nitro: 48.53},
    raw: {
      game_version_compatible: true,
      game_version: 'patch-test',
      star_profiles: {
        1: {stats: {rank: 910, top_speed_mph: 170, acceleration: 55, handling: 44, nitro: 52}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        3: {stats: {rank: 1546, top_speed_mph: 176.53, acceleration: 64.81, handling: 48.39, nitro: 63.29}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  };
  const owned = {raw: {carId: 'chevrolet-camaro-lt', star: 3, upgStar: 3}};
  assert.equal(preview(owned, zero, 0, {}).stats.rank, 556);
  assert.equal(preview(owned, zero, 3, {}).stats.rank, 1546);
});

function slotEffects(overrides = {}) {
  return [1, 2].map((slot) => effectRecord({
    carId: 'fixture-car', gameVersion: 'patch-test', attribute: 'top_speed', profile: 6, slot,
    statContribution: 2, rankContribution: 10, ...overrides,
  }));
}

test('stat-validated effects without rank validation resolve stats but leave rank unknown', () => {
  const effects = slotEffects({statValidated: true, rankValidated: false});
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, 208);
  assert.equal(r.fieldStatus.top_speed_mph, 'resolved');
  assert.equal(r.stats.rank, null);
  assert.equal(r.fieldStatus.rank, 'unknown');
  assert.ok(r.blockers.some((x) => x.includes('Rank effect unavailable')));
});

test('legacy validated flag means stat validation only and never authorizes rank', () => {
  const effects = slotEffects({validated: true});
  assert.ok(effects.every((e) => e.statValidated === true && e.rankValidated === false));
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, 208);
  assert.equal(r.stats.rank, null);
});

test('stat and rank validated effects subtract both', () => {
  const effects = slotEffects({statValidated: true, rankValidated: true});
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, 208);
  assert.equal(r.stats.rank, 1190);
  assert.equal(r.fieldStatus.rank, 'resolved');
});

test('rank validated alone never confirms stats or rank', () => {
  const effects = slotEffects({statValidated: false, rankValidated: true});
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, null);
  assert.equal(r.stats.rank, null);
});

test('unvalidated effects confirm neither stats nor rank', () => {
  const effects = slotEffects({});
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 1}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, null);
  assert.equal(r.stats.rank, null);
  assert.equal(r.candidates.length, 2);
});

test('rank validation requires every applied effect to carry integer rank', () => {
  const effects = [
    effectRecord({carId: 'fixture-car', gameVersion: 'patch-test', attribute: 'top_speed', profile: 6, slot: 1, statContribution: 2, rankContribution: 10, statValidated: true, rankValidated: true}),
    effectRecord({carId: 'fixture-car', gameVersion: 'patch-test', attribute: 'top_speed', profile: 6, slot: 2, statContribution: 2, rankContribution: null, statValidated: true, rankValidated: false}),
  ];
  const r = calculateConfiguration(car(), ref(), 6, {top_speed: 2}, {effects, gameVersion: 'patch-test'});
  assert.equal(r.stats.top_speed_mph, 206);
  assert.equal(r.stats.rank, null);
});

test('rank validated requires an integer rank contribution', () => {
  assert.throws(() => effectRecord({
    carId: 'fixture-car', attribute: 'top_speed', profile: 6, slot: 1,
    statContribution: 2, rankContribution: null, statValidated: true, rankValidated: true,
  }), /rank contribution/i);
});

test('derived package candidates are never stat or rank validated', () => {
  const derived = deriveEpicPackageCandidates(ref());
  assert.ok(derived.effects.every((e) => e.statValidated === false && e.rankValidated === false));
});

test('exact endpoints still publish endpoint rank without effect validation', () => {
  const stockRank = calculateConfiguration(car(), ref(), 0, {});
  assert.equal(stockRank.stats.rank, 1000);
  const profileRank = calculateConfiguration(car(), ref(), 5, {});
  assert.equal(profileRank.stats.rank, 1160);
  const noEipRank = calculateConfiguration(car(), ref(), 6, {top_speed: 2, acceleration: 2, handling: 2, nitro: 2});
  assert.equal(noEipRank.stats.rank, 1100);
  assert.equal(noEipRank.fieldStatus.rank, 'resolved');
});
