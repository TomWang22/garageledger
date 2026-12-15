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
