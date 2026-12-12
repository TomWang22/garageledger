import test from 'node:test';
import assert from 'node:assert/strict';
import {parseA9RankRecord, validPr, validRk} from '../src/a9-rank.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {buildPerformanceRows, rankReferenceDisplay} from '../src/custom-build-view.js';

const kimeraPr = [
  [15, 23, 31],
  [9, 13, 17],
  [6, 8, 11],
  [5, 8, 10],
];
const kimeraRk = Array.from({length: 10}, () => [1, 1, 1, 1]);

test('validPr and validRk accept api_rank shapes', () => {
  assert.equal(validPr(kimeraPr), true);
  assert.equal(validRk(kimeraRk), true);
  assert.equal(validPr([[1, 2]]), false);
});

test('parseA9RankRecord marks endpoint_reconciled when no_eip + Σ pr_epic×cap equals gold', () => {
  const car = parseA9RankRecord({pr: kimeraPr, rk: kimeraRk}, {
    carId: 'kimera-evo37',
    name: 'Kimera EVO37',
    sourceUrl: 'https://a9garage.pages.dev/car/kimera-evo37',
    providerCarId: 43,
    noEipRank: 2970,
    goldRank: 3108,
    maxEpicByAttr: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
  });
  assert.equal(car.endpoint_reconcile, 'exact');
  assert.equal(car.rank_reference.top_speed.epic.value, 31);
  assert.equal(car.rank_reference.top_speed.epic.provenance, 'endpoint_reconciled');
  assert.equal(car.rank_reference.top_speed.epic.rank_validated, false);
  assert.equal(car.rank_effects.acceleration.epic, 17);
  assert.equal(car.epic_effects, undefined);
});

test('parseA9RankRecord stays source_reported when endpoints are missing or disagree', () => {
  const missing = parseA9RankRecord({pr: kimeraPr, rk: kimeraRk}, {
    carId: 'kimera-evo37',
    name: 'Kimera EVO37',
    sourceUrl: 'https://a9garage.pages.dev/car/kimera-evo37',
    providerCarId: 43,
  });
  assert.equal(missing.endpoint_reconcile, 'insufficient');
  assert.equal(missing.rank_reference.nitro.epic.provenance, 'source_reported');

  const mismatch = parseA9RankRecord({pr: kimeraPr, rk: kimeraRk}, {
    carId: 'kimera-evo37',
    name: 'Kimera EVO37',
    sourceUrl: 'https://a9garage.pages.dev/car/kimera-evo37',
    providerCarId: 43,
    noEipRank: 2970,
    goldRank: 9999,
    maxEpicByAttr: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
  });
  assert.equal(mismatch.endpoint_reconcile, 'mismatch');
  assert.equal(mismatch.rank_reference.nitro.epic.provenance, 'source_reported');
});

test('catalog merge keeps rank_reference and never invents rank_validated', () => {
  const car = parseA9RankRecord({pr: kimeraPr, rk: kimeraRk}, {
    carId: 'kimera-evo37',
    name: 'Kimera EVO37',
    sourceUrl: 'https://a9garage.pages.dev/car/kimera-evo37',
    providerCarId: 43,
    noEipRank: 2970,
    goldRank: 3108,
    maxEpicByAttr: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
  });
  const [merged] = mergeReferences([{
    ...car,
    provider: 'a9garage-rank',
    release_id: 'a9garage-rank:test',
    raw: car,
  }]);
  assert.equal(merged.raw.rank_reference.top_speed.epic.value, 31);
  assert.equal(merged.raw.rank_reference.top_speed.epic.rank_validated, false);
  assert.ok(Array.isArray(merged.raw.rank_stages));
  assert.equal(merged.raw.rank_stages.length, kimeraRk.length);
  assert.deepEqual(merged.raw.rank_stages[0], kimeraRk[0]);
});

test('buildPerformanceRows exposes informational rank references in primary rows', () => {
  const rankReference = {
    top_speed: {epic: {value: 31, provenance: 'endpoint_reconciled', rank_validated: false}},
    acceleration: {epic: {value: 17, provenance: 'endpoint_reconciled', rank_validated: false}},
    handling: {epic: {value: 11, provenance: 'endpoint_reconciled', rank_validated: false}},
    nitro: {epic: {value: 10, provenance: 'endpoint_reconciled', rank_validated: false}},
  };
  const limits = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [
    a, {stage: 12, common: 8, rare: 4, epic: a === 'handling' ? 0 : 2},
  ]));
  const draft = {
    profile: 5,
    values: Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [
      a, {stage: '', common: '', rare: '', epic: ''},
    ])),
  };
  const rows = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}},
    reference: {max_stars: 5, raw: {rank_reference: rankReference}},
  });
  assert.equal(rows[0].rankReference.value, 31);
  assert.match(rows[0].rankReference.label, /Endpoint-reconciled/);
  assert.equal(rows[2].rankReference, null, 'zero slots stay N/A for rank ref');
  assert.equal(rankReferenceDisplay(rankReference, 'handling', 0), null);
});
