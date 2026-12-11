import test from 'node:test';
import assert from 'node:assert/strict';
import {unpackA9Lite} from '../src/a9-lite.js';
import {unpackA9Details} from '../src/a9-details.js';
import {parseAsecCarSingle} from '../src/asec-json.js';
import {buildCatalogViews} from '../src/catalog-policy.js';
import {mergeReferences} from '../src/catalog-merge.js';

const patterns = {unlock: 0, star2: 18, star3: 24, exp_star3: 600};
const lite = {v: 1, cars: [[42, 'Test', 'Key', 1, 3, 0, null, 'KEY / 18 / 24', 42]]};
const details = [{id: 42, bp_patterns: patterns}];

test('A9 lite normalizes the packed string and keeps the separate reported total', () => {
  const [row] = unpackA9Lite(lite);
  assert.deepEqual(row.blueprint_schedule?.unlock, {kind: 'key'});
  assert.deepEqual(row.blueprint_schedule.raw.a9, {bp_string: row.raw_lite.bp_string, bp_total: row.raw_lite.bp_total});
  assert.equal(row.blueprint_schedule.totalBp, 42);
});

test('A9 details reconciles joined lite KEY with zero in details and keeps both observations', () => {
  const [row] = unpackA9Details(details, lite);
  assert.deepEqual(row.blueprint_schedule?.unlock, {kind: 'key'});
  assert.deepEqual(row.blueprint_schedule.raw, {a9: {bp_string: 'KEY / 18 / 24', bp_total: 42, bp_patterns: patterns}});
  assert.deepEqual(row.raw_provider.bp_patterns, patterns);
  assert.deepEqual(row.blueprint_schedule.conflicts, []);
});

test('ASEC adapter retains the original pattern without treating zero as a free unlock', () => {
  const row = parseAsecCarSingle({
    brand: 'Mitsubishi', model: 'Lancer Evolution X', max_stars: 3, bp_patterns: patterns,
  }, {asecId: 1});
  assert.deepEqual(row.blueprint_schedule?.unlock, {kind: 'unknown'});
  assert.equal(row.blueprint_schedule.transitions[2], 18);
  assert.deepEqual(row.blueprint_schedule.raw, {asec: {bp_patterns: row.raw_provider.bp_patterns}});
});

test('policy merge accepts agreeing slots, discloses a dispute by slot, and keeps releases', () => {
  const [a9] = unpackA9Details(details, lite);
  // Pre-retention normalized ASEC documents already have the raw pattern.
  const asec = {car_id: a9.car_id, max_stars: 3, raw_provider: {bp_patterns: {...patterns, star3: 25}}};
  const views = buildCatalogViews(
    {provider: 'asec', version: 'a', cars: [asec]},
    {provider: 'a9garage-details', version: 'b', cars: [a9]},
  );
  const raw = views.merged[a9.car_id].raw;
  assert.deepEqual(raw.blueprint_schedule?.unlock, {kind: 'key'});
  assert.equal(raw.blueprint_schedule.transitions[2], 18);
  assert.equal(raw.blueprint_schedule.transitions[3], undefined);
  assert.equal(raw.blueprint_schedule.totalBp, null);
  assert.deepEqual(raw.blueprint_schedule.conflicts.map(c => c.path), ['star3']);
  assert.deepEqual(raw.blueprint_schedule.conflicts[0].values, {'asec.bp_patterns': 25, 'a9.bp_string': 24, 'a9.bp_patterns': 24});
  assert.deepEqual(raw.blueprint_schedule.provenance.releaseIds.sort(), ['a9garage-details:b', 'asec:a']);
  assert.equal(raw.calculation_blocked, false);
  assert.deepEqual(views.asec[a9.car_id].raw.blueprint_schedule.unlock, {kind: 'unknown'});
  assert.deepEqual(views.a9[a9.car_id].raw.blueprint_schedule.unlock, {kind: 'key'});
  assert.equal(views.asec[a9.car_id].raw.blueprint_schedule.transitions[3], 25);
  assert.equal(views.a9[a9.car_id].raw.blueprint_schedule.totalBp, 42);
});

test('published catalog rows reconcile legacy lite and details observations from their DB raw payload', () => {
  const rows = [
    {provider: 'a9garage-lite', release_id: 7, raw: {raw_lite: {bp_string: 'KEY / 18 / 24', bp_total: 42}}},
    {provider: 'a9garage-details', release_id: 8, raw: {raw_provider: {bp_patterns: patterns}}},
  ].map(row => ({car_id: 'test-key', max_stars: 3, ...row}));
  const schedule = mergeReferences(rows)[0].raw.blueprint_schedule;
  assert.deepEqual(schedule?.raw, {a9: {bp_string: 'KEY / 18 / 24', bp_total: 42, bp_patterns: patterns}});
  assert.equal(schedule.totalBp, 42);
  assert.deepEqual(schedule.provenance.sources, ['a9']);
  assert.deepEqual(schedule.provenance.releaseIds.sort(), ['7', '8']);
});

test('a later standalone lite release cannot silently replace a disagreeing joined lite observation', () => {
  const [detail] = unpackA9Details([{id: 42}], lite);
  const [standaloneLite] = unpackA9Lite({...lite, cars: [[42, 'Test', 'Key', 1, 3, 0, null, 'KEY / 19 / 24', 43]]});
  const rows = [
    {...standaloneLite, provider: 'a9garage-lite', release_id: 9},
    {...detail, provider: 'a9garage-details', release_id: 8},
  ];
  const schedule = mergeReferences(rows)[0].raw.blueprint_schedule;
  assert.deepEqual(schedule?.conflicts.map(c => c.path), ['star2']);
  assert.equal(schedule.transitions[2], undefined);
  assert.equal(schedule.transitions[3], 24);
  assert.deepEqual(Object.values(schedule.conflicts[0].values).sort(), [18, 19]);
  assert.deepEqual(mergeReferences(rows.reverse())[0].raw.blueprint_schedule, schedule);
});
