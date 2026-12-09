import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveIdentity, suggestIdentities, mapGarageIdentities, REVIEWED_ALIASES, buildIdentityRegistry, detectIdentityConflicts, indexIdentityMap} from '../src/identity-map.js';
import {decodeAsecPartPattern, parseAsecCarSingle} from '../src/asec-json.js';
import {normalizeAsecCaptureText} from '../src/asec-normalize.js';
import {parseAsec} from '../src/reference-ingest.js';
import {unpackA9Lite} from '../src/a9-lite.js';

test('exact ASEC and alias identity resolution', () => {
  assert.equal(resolveIdentity({asecId: 1}).match.canonicalId, 'mitsubishi-lancer-evolution-x');
  assert.equal(resolveIdentity({name: 'Mitsubishi Lancer X Evolution'}).match.canonicalId, 'mitsubishi-lancer-evolution-x');
  assert.equal(resolveIdentity({a9Slug: 'lotus-e-r9'}).match.asecId, 170);
  assert.equal(resolveIdentity({name: 'Lamborghini Manifesto'}).match.status, 'asec-only');
});

test('fuzzy suggestions do not auto-resolve', () => {
  const unresolved = resolveIdentity({name: 'Lotus Mystery Car'});
  assert.equal(unresolved.match, null);
  const suggestions = suggestIdentities('Lotus E R9');
  assert.ok(suggestions.some((s) => s.canonicalId === 'lotus-e-r9'));
  assert.ok(suggestions[0].score < 1 || suggestions[0].canonicalId === 'lotus-e-r9');
});

test('ASEC part pattern palindrome decode matches live Lotus layout', () => {
  assert.deepEqual(decodeAsecPartPattern([3, 3, 2, 0, 0, 0, 0]), {
    stage: 3,
    common: {top_speed: 3, acceleration: 2, handling: 2, nitro: 3},
    rare: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
  });
  assert.deepEqual(decodeAsecPartPattern([12, 8, 7, 5, 3, 1, 2]).epic, {
    top_speed: 1, acceleration: 2, handling: 2, nitro: 1,
  });
  assert.deepEqual(decodeAsecPartPattern([5, 0, 0, 0, 0, null, null]).epic, {
    top_speed: 0, acceleration: 0, handling: 0, nitro: 0,
  });
  assert.equal(decodeAsecPartPattern([null, null, null, null, null, null, null]), null);
});

test('live DOM capture whitespace normalizes for parseAsec', () => {
  const live = `Stock Stats\n\nRank: 100\n\nTop Speed: 160.9344\n\nAcceleration: 50\n\nHandling: 40\n\nNitro: 30\n\n★\n\nRank: 110\n\nTop Speed: 160.9344\n\nAcceleration: 50\n\nHandling: 40\n\nNitro: 30\n\nUpgrades\n\nStage: 1\n\nUncommon Parts:\n\n1 0 0 1\n\nRare Parts:\n\n0 0 0 0\n\nEpic Parts:\n\n0 0 0 0\n\nCost\n\nCumulative: 60\n\n★★\n\nRank: 120\n\nTop Speed: 160.9344\n\nAcceleration: 50\n\nHandling: 40\n\nNitro: 30\n\nUpgrades\n\nStage: 2\n\nUncommon Parts:\n\n1 2 0 1\n\nRare Parts:\n\n0 0 0 0\n\nEpic Parts:\n\n0 1 0 0\n\nCost\n\nCumulative: 190\n\nUpgrades Cost\n\nStage 1: 10\n\nStage 2: 20\n\nUncommon Import Part: 10\n\nRare Import Part: 15\n\nEpic Import Part: 30\n`;
  const text = normalizeAsecCaptureText(live);
  const parsed = parseAsec(text, {
    carId: 'fixture', name: 'Synthetic', carClass: 'B', maxStars: 2,
    sourceUrl: 'https://asec.tools/cars/123', speedUnit: 'km/h', orderConfirmed: true,
  });
  assert.equal(parsed.upgrade_costs_complete, true);
  assert.equal(parsed.star_profiles[1].common.top_speed, 1);
});

test('A9 lite unpack preserves stock endpoint units as mph', () => {
  const cars = unpackA9Lite({
    v: 1,
    img_base: 'https://example.invalid/',
    cars: [[42, 'Devel', 'Sixteen', 4, 6, 0, null, '1 / 2', 3, [4071, 552, 75.7, 45.52, 25.65], [5043, 555.7, 80.38, 54.46, 36.19], null, null, null, null, null, null]],
  });
  assert.equal(cars[0].car_id, 'devel-sixteen');
  assert.equal(cars[0].stock_stats.rank, 4071);
  assert.ok(Math.abs(cars[0].stock_stats.top_speed_mph - 552 / 1.609344) < 1e-6);
});

test('reviewed alias table covers v0.8.4 cohort', () => {
  const ids = REVIEWED_ALIASES.map((e) => e.canonicalId);
  for (const need of ['lotus-e-r9', 'lamborghini-temerario', 'devel-sixteen', 'mitsubishi-lancer-evolution-x', 'lamborghini-sesto-elemento', 'lamborghini-manifesto', 'aston-martin-victor', 'arash-af10', 'chevrolet-camaro-lt']) {
    assert.ok(ids.includes(need), need);
  }
});

test('post-RC1 naming and A9-gap aliases resolve without fabricating A9 presence', () => {
  assert.equal(resolveIdentity({canonicalId: 'bentley-mulliner-batur'}).match.asecId, 353);
  assert.equal(resolveIdentity({name: 'Bentley Batur'}).match.canonicalId, 'bentley-mulliner-batur');
  assert.equal(resolveIdentity({a9Slug: 'ferrari-849-testarossa'}).match.asecId, 354);
  assert.equal(resolveIdentity({a9Slug: 'ferrari-f80'}).match.asecId, 355);
  assert.equal(resolveIdentity({asecId: 350}).match.canonicalId, 'mitsubishi-lancer-evolution-x-tekken-ed');
  assert.equal(resolveIdentity({name: 'Infinity Project Black S'}).match.canonicalId, 'infiniti-project-black-s');
  assert.equal(buildIdentityRegistry().conflictFree, true);
});

test('garage identity mapping reports unresolved distinctly', () => {
  const rows = mapGarageIdentities([
    {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false},
    {carId: 'mystery-car', car: 'Mystery Car ZZ', locked: false},
  ]);
  assert.equal(rows[0].resolved, true);
  assert.equal(rows[1].resolved, false);
  assert.ok(Array.isArray(rows[1].suggestions));
});

test('reviewed registry detects duplicate ASEC ids and keeps variants separate', () => {
  assert.equal(buildIdentityRegistry().conflictFree, true);
  const evo = REVIEWED_ALIASES.find((e) => e.canonicalId === 'mitsubishi-lancer-evolution-x');
  const tekken = REVIEWED_ALIASES.find((e) => e.canonicalId === 'mitsubishi-lancer-evolution-x-tekken-ed');
  assert.notEqual(evo.asecId, tekken.asecId);
  const conflicts = detectIdentityConflicts([
    evo,
    {...tekken, asecId: evo.asecId},
  ]);
  assert.ok(conflicts.some((c) => c.type === 'duplicate_asec_id'));
});

test('parseAsecCarSingle accepts optional reviewed identity overlay', () => {
  const overlay = [{
    canonicalId: 'fixture-overlay-car',
    displayName: 'Fixture Overlay Car',
    asecId: 999001,
    a9Slug: null,
    aliases: ['Fixture Overlay Car'],
    status: 'exact',
  }];
  const parsed = parseAsecCarSingle({
    brand: 'Fixture',
    model: 'Overlay Car',
    car_class: 'D',
    max_stars: 1,
    evo: false,
    stock: {rank: 100, stats: [160.9344, 50, 40, 30]},
    no_eip: {rank: 100, stats: [160.9344, 50, 40, 30]},
    stars: {star_1: {rank: 110, stats: [160.9344, 50, 40, 30]}},
    upg_patterns: {stars: {star_1: [1, 0, 0, 0, 0, 0, 0]}},
    upg_cost: {lvl_cost: [10], parts_cost: [1, 2, null]},
  }, {asecId: 999001, identityEntries: [...REVIEWED_ALIASES, ...overlay]});
  assert.equal(parsed.car_id, 'fixture-overlay-car');
  assert.equal(parsed.star_profiles[1].stats.rank, 110);
  assert.ok(indexIdentityMap([...REVIEWED_ALIASES, ...overlay]).byAsec.has(999001));
});
