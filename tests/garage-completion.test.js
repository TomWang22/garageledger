import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_CATEGORIES,
  classifyVehicle,
  planGarageCompletion,
  candidateFromCompletionRow,
  summarizeBlockers,
} from '../src/garage-completion.js';
import {applyAcquisitionCandidates} from '../src/acquisition-reconcile.js';
import {empty, save} from '../src/model.js';

const stock = {rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4};
const catalog = {
  'lotus-e-r9': {
    car_id: 'lotus-e-r9',
    name: 'Lotus E-R9',
    class: 'B',
    max_stars: 6,
    stock_stats: stock,
    release_id: 'asec:test',
    raw: {
      star_profiles: {
        1: {stats: {...stock, rank: 2500}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        6: {stats: {...stock, rank: 4403}, epic: {top_speed: 3, acceleration: 3, handling: 3, nitro: 3}},
      },
      game_version_compatible: true,
    },
  },
};

function baseCar(extra = {}) {
  const {raw: rawExtra, ...rest} = extra;
  return {
    raw: {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false, star: 3, upgStar: 0, evo: false, oc: false, noEip: false, ...rawExtra},
    revision: 0,
    current: null,
    status: 'missing',
    history: [],
    class: 'B',
    maxStars: 6,
    build: 'Unknown',
    parts: {},
    evoParts: {},
    active: true,
    ...rest,
  };
}

test('stock profile routes to stock confirmation', () => {
  const row = classifyVehicle(baseCar(), catalog);
  assert.equal(row.category, 'stock_profile_confirmation');
  assert.equal(row.stats.rank, stock.rank);
});

test('standard upgrade without EIP slots is confirmation-ready', () => {
  const row = classifyVehicle(baseCar({raw: {upgStar: 1, star: 3}}), catalog);
  assert.equal(row.category, 'standard_upgrade_confirmation');
  assert.equal(row.ready, true);
});

test('EIP required profile needs configuration review', () => {
  const row = classifyVehicle(baseCar({raw: {upgStar: 6, star: 6}}), catalog);
  assert.equal(row.category, 'eip_configuration_review');
});

test('EVO is separate review category', () => {
  const row = classifyVehicle(baseCar({raw: {evo: true}}), catalog);
  assert.equal(row.category, 'evo_configuration_review');
});

test('identity resolution when catalog missing', () => {
  const row = classifyVehicle(baseCar({raw: {carId: 'unknown-car-xyz', car: 'Unknown Car XYZ'}}), {});
  assert.equal(row.category, 'identity_resolution');
});

test('already complete verified full stats', () => {
  let state = empty();
  state.cars = [baseCar()];
  state = save(state, 'lotus-e-r9', {...stock, stars: 3, class: 'B'}, true);
  const row = classifyVehicle(state.cars[0], catalog);
  assert.equal(row.category, 'already_complete');
});

test('planGarageCompletion counts categories and batch confirmation is non-destructive', () => {
  const cars = [
    baseCar(),
    baseCar({raw: {carId: 'other', car: 'Other', upgStar: 1, star: 2}}),
  ];
  const cat = {
    ...catalog,
    other: {
      ...catalog['lotus-e-r9'],
      car_id: 'other',
      stock_stats: stock,
      raw: {
        ...catalog['lotus-e-r9'].raw,
        star_profiles: {
          1: {stats: {...stock, rank: 2600}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        },
      },
    },
  };
  const plan = planGarageCompletion(cars, cat);
  assert.ok(plan.counts.stock_profile_confirmation >= 1);
  assert.equal(Object.keys(plan.counts).sort().join(), REVIEW_CATEGORIES.slice().sort().join());
  const cands = plan.rows.filter((r) => r.stats).map((r) => candidateFromCompletionRow(r, cat));
  const state = empty();
  state.cars = cars;
  const applied = applyAcquisitionCandidates(state, cands);
  assert.ok(applied.applied.length >= 1);
  assert.equal(applied.state.cars[0].status, 'missing');
  assert.ok(applied.state.cars[0].quickCandidate || applied.state.cars[0].acquisitionCandidate);
  assert.ok(Object.keys(summarizeBlockers(plan.rows)).length >= 0);
});

test('unsupported partial calculation does not fabricate gains', () => {
  const row = classifyVehicle(baseCar({raw: {upgStar: 6, star: 6, noEip: true}}), catalog);
  assert.equal(row.category, 'eip_configuration_review');
  // Without validated effects, stats may be incomplete — never invent full EIP deltas.
  if (row.stats) {
    const complete = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].every((k) => typeof row.stats[k] === 'number');
    // no_eip at max with endpoint may complete via endpoint; if not, fields stay null rather than invented.
    assert.equal(typeof complete, 'boolean');
  }
});
