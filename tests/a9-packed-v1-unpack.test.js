import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  expandPackedV1Details,
  expandPackedV1Car,
  unpackA9Details,
  parseA9DetailsCar,
} from '../src/a9-details.js';

const FIX = new URL('./fixtures/a9-packed-v1/', import.meta.url);
const load = (name) => JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));

test('expandPackedV1Details yields star_5 nitro 41.09 for Venom', () => {
  const expanded = expandPackedV1Details(load('venom-packed-v1-snippet.json'));
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].id, 301);
  assert.equal(expanded[0].stars.star_5.stats[3], 41.09);
  assert.equal(expanded[0].stars.star_5.rank, 4889);
});

test('unpack packed Venom matches list nitro / max / lite no-EIP', () => {
  const liteDoc = load('venom-lite-row.json');
  const liteRow = liteDoc.cars[0];
  const packed = unpackA9Details(load('venom-packed-v1-snippet.json'), liteDoc);
  const listDetail = load('venom-list-detail.json');
  const list = parseA9DetailsCar(listDetail, {
    brand: liteRow[1],
    model: liteRow[2],
    classIndex: liteRow[3],
    maxStars: liteRow[4],
    flags: liteRow[5],
    bp_string: liteRow[7],
    bp_total: liteRow[8],
    stockArr: liteRow[9],
    noEipArr: liteRow[10],
  });
  assert.equal(packed[0].star_profiles[5].stats.nitro, 41.09);
  assert.equal(list.star_profiles[5].stats.nitro, 41.09);
  assert.equal(packed[0].star_profiles[6].stats.nitro, 45.61);
  assert.equal(packed[0].no_eip_stats.nitro, list.no_eip_stats.nitro);
  assert.ok(Math.abs(packed[0].no_eip_stats.nitro - 41.77) < 1e-9);
});

test('legacy list unpack still works', () => {
  const liteDoc = load('venom-lite-row.json');
  const out = unpackA9Details([load('venom-list-detail.json')], liteDoc);
  assert.equal(out[0].star_profiles[5].stats.nitro, 41.09);
});

test('packed schedule indices without tables fail closed', () => {
  const packed = load('venom-packed-v1-snippet.json');
  // Synthetic fixture has empty tables; add fake indices so expansion must refuse.
  packed.cars[0][4] = 0;
  packed.cars[0][5] = 0;
  packed.cars[0][6] = 0;
  packed.cars[0][9] = 0;
  packed.bp_tables = undefined;
  assert.throws(() => expandPackedV1Details(packed), /missing bp_tables|schedule table indices present|tables missing/);
});

test('packed malformed bp/cd and non-finite stats fail closed', () => {
  const tables = {
    bp_tables: [[1, 2]], // too short
    upg_tables: [[[1, 0, 0, 0, 0, 0, 0]]],
    cost_tables: [[[1], [2]]],
    exp_tables: [[]],
    sum_tables: [[]],
    cd_tables: [[]],
  };
  const baseTuple = [
    1, 0,
    [[100, 200, 40, 40, 40]],
    null,
    0, 0, 0, 0, 0, 0,
  ];
  assert.throws(() => expandPackedV1Car(baseTuple, tables), /bp_tables entry malformed/);

  tables.bp_tables = [[1, 2, 3, 4, 5, 6]];
  tables.cd_tables = ['not-array'];
  assert.throws(() => expandPackedV1Car(baseTuple, tables), /cd_tables entry malformed/);

  tables.cd_tables = [[]];
  const badStats = [
    1, 0,
    [[100, 'x', 'y', 'z', 'n']],
    null,
    null, null, null, null, null, null,
  ];
  assert.throws(() => expandPackedV1Car(badStats, tables), /stats must be finite/);
});

test('packed exp/sum table indices are range-checked', () => {
  const tables = {
    bp_tables: [[1, 2, 3, 4, 5, 6]],
    upg_tables: [[[1, 0, 0, 0, 0, 0, 0]]],
    cost_tables: [[[1], [2]]],
    exp_tables: [[]],
    sum_tables: [[]],
    cd_tables: [[]],
  };
  const tuple = [
    1, 0,
    [[100, 200, 40, 40, 40]],
    null,
    0, 0, 0, 99, 0, 0,
  ];
  assert.throws(() => expandPackedV1Car(tuple, tables), /exp_tables index 99 out of range/);
});

test('packed non-integer schedule indices fail closed (no silent stats-only drop)', () => {
  const tables = {
    bp_tables: [[1, 2, 3, 4, 5, 6]],
    upg_tables: [[[1, 0, 0, 0, 0, 0, 0]]],
    cost_tables: [[[1], [2]]],
    exp_tables: [[]],
    sum_tables: [[]],
    cd_tables: [[]],
  };
  const stringIdx = [
    1, 0,
    [[100, 200, 40, 40, 40]],
    null,
    '0', 0, 0, 0, 0, 0,
  ];
  assert.throws(() => expandPackedV1Car(stringIdx, tables), /bp_tables index must be a non-negative integer/);

  const floatIdx = [
    1, 0,
    [[100, 200, 40, 40, 40]],
    null,
    0.5, 0, 0, 0, 0, 0,
  ];
  assert.throws(() => expandPackedV1Car(floatIdx, tables), /bp_tables index must be a non-negative integer/);
});
