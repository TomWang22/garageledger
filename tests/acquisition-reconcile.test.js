import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, save} from '../src/model.js';
import {
  makeAcquisitionCandidate,
  compareCandidateToRecord,
  applyAcquisitionCandidates,
  detectDuplicateCandidates,
  reconcileJsonImport,
} from '../src/acquisition-reconcile.js';

const stats = {rank: 2000, top_speed_mph: 210, acceleration: 80, handling: 50, nitro: 40};

function car(overrides = {}) {
  return {
    raw: {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false, star: 3, upgStar: 0, evo: false, oc: false, noEip: false},
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    class: 'B',
    maxStars: 6,
    build: 'Unknown',
    parts: {},
    evoParts: {},
    active: true,
    ...overrides,
  };
}

test('makeAcquisitionCandidate rejects unknown source/kind', () => {
  assert.throws(() => makeAcquisitionCandidate({carId: 'x', source: 'nope', kind: 'calculated_candidate'}));
  assert.throws(() => makeAcquisitionCandidate({carId: 'x', source: 'manual', kind: 'invented'}));
});

test('idempotent reimport of calculated candidates does not overwrite verified observations', () => {
  let state = empty();
  state.cars = [car()];
  state = save(state, 'lotus-e-r9', {...stats, stars: 3, class: 'B'}, true);
  const verified = structuredClone(state.cars[0].current);
  const cand = makeAcquisitionCandidate({
    carId: 'lotus-e-r9',
    source: 'quick_config',
    kind: 'calculated_candidate',
    stats: {...stats, rank: 9999},
    revision: state.cars[0].revision,
  });
  const first = applyAcquisitionCandidates(state, [cand]);
  const second = applyAcquisitionCandidates(first.state, [cand]);
  assert.deepEqual(second.state.cars[0].current, verified);
  assert.equal(second.state.cars[0].status, 'verified');
  assert.equal(second.state.cars[0].importCandidate.stats.rank, 9999);
  assert.equal(second.applied.length, 1);
});

test('configuration revision mismatch skips application', () => {
  const state = empty();
  state.cars = [car({revision: 4, status: 'draft', current: {...stats, recorded: 't', source: 'manual draft', mode: 'Normal'}})];
  const cand = makeAcquisitionCandidate({
    carId: 'lotus-e-r9',
    source: 'json_import',
    kind: 'manual_observation',
    stats,
    revision: 1,
  });
  const result = applyAcquisitionCandidates(state, [cand]);
  assert.deepEqual(result.skipped, [{carId: 'lotus-e-r9', reason: 'configuration revision mismatch'}]);
  assert.equal(result.state.cars[0].current.rank, stats.rank);
});

test('partial field availability preserves known observations mixed provenance', () => {
  const state = empty();
  state.cars = [car({status: 'draft', current: {rank: 2000, top_speed_mph: null, acceleration: null, handling: null, nitro: null, recorded: 't', source: 'manual draft', mode: 'Normal'}})];
  const cand = makeAcquisitionCandidate({
    carId: 'lotus-e-r9',
    source: 'screenshot_ocr',
    kind: 'game_screenshot_observation',
    stats: {rank: null, top_speed_mph: 211, acceleration: 81, handling: 51, nitro: 41},
    revision: 1,
  });
  const result = applyAcquisitionCandidates(state, [cand]);
  assert.equal(result.state.cars[0].current.top_speed_mph, 211);
  assert.equal(result.state.cars[0].status, 'draft');
  assert.equal(result.state.cars[0].acquisitionCandidate.source, 'screenshot_ocr');
});

test('compareCandidateToRecord flags protected verified conflicts', () => {
  const c = car({status: 'verified', current: {...stats, recorded: 't', source: 'manual', mode: 'Normal'}});
  const cand = makeAcquisitionCandidate({
    carId: 'lotus-e-r9',
    source: 'batch',
    kind: 'calculated_candidate',
    stats: {...stats, nitro: 99},
  });
  const cmp = compareCandidateToRecord(c, cand);
  assert.equal(cmp.exists, true);
  assert.ok(cmp.conflicts.some((x) => x.field === 'nitro' && x.protected));
});

test('detectDuplicateCandidates reports colliding sources', () => {
  const a = makeAcquisitionCandidate({carId: 'a', source: 'manual', kind: 'manual_observation'});
  const b = makeAcquisitionCandidate({carId: 'a', source: 'json_import', kind: 'tracker_displayed_value'});
  assert.deepEqual(detectDuplicateCandidates([a, b]), [{carId: 'a', sources: ['manual', 'json_import']}]);
});

test('reconcileJsonImport marks verifiedIntact for empty garage', () => {
  const r = reconcileJsonImport(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'x', car: 'X', locked: false, star: 1, upgStar: 0, evo: false, oc: false}],
  });
  assert.equal(r.verifiedIntact, true);
  assert.equal(r.idempotent, true);
  assert.equal(r.active, 1);
});

test('no-EIP calculated path stays non-verified; unknown EIP stays candidate-only', () => {
  const state = empty();
  const base = car();
  state.cars = [car({raw: {...base.raw, noEip: true}})];
  const cand = makeAcquisitionCandidate({
    carId: 'lotus-e-r9',
    name: 'Lotus E-R9',
    source: 'quick_config',
    kind: 'calculated_candidate',
    missing: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    stats,
    revision: 1,
    fieldStatus: {rank: 'calculated', top_speed_mph: 'calculated', acceleration: 'calculated', handling: 'calculated', nitro: 'calculated'},
    issues: ['unknown_eip_limits'],
  });
  const result = applyAcquisitionCandidates(state, [cand]);
  assert.equal(result.skipped.length, 0);
  assert.equal(result.state.cars[0].status, 'missing');
  assert.ok(result.state.cars[0].quickCandidate, 'calculated stats should land in quickCandidate');
  assert.equal(result.state.cars[0].quickCandidate.stats.rank, stats.rank);
  assert.equal(result.state.cars[0].current, null);
});

test('reference change after confirmation leaves verified observation intact', () => {
  let state = empty();
  state.cars = [car()];
  state = save(state, 'lotus-e-r9', {...stats, stars: 3, class: 'B'}, true);
  state.catalog = {['lotus-e-r9']: {car_id: 'lotus-e-r9', release_id: 'old', raw: {}}};
  const afterRelease = applyAcquisitionCandidates(state, [
    makeAcquisitionCandidate({
      carId: 'lotus-e-r9',
      source: 'catalog_build',
      kind: 'published_reference',
      stats: {...stats, rank: 1},
      releaseId: 'new-release',
      revision: state.cars[0].revision,
    }),
  ]);
  assert.equal(afterRelease.state.cars[0].status, 'verified');
  assert.equal(afterRelease.state.cars[0].current.rank, stats.rank);
  assert.equal(afterRelease.state.cars[0].importCandidate.stats.rank, 1);
});
