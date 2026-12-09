import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {compareValue, resolveCompareSide, COMPARE_MODES} from '../src/compare-modes.js';

const stock = {rank: 1000, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30};
const gold = {rank: 4000, top_speed_mph: 230, acceleration: 90, handling: 70, nitro: 60};

const catalog = {
  'car-1': {
    car_id: 'car-1',
    max_stars: 5,
    stock_stats: stock,
    raw: {
      star_profiles: {
        5: {stats: gold, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
      game_version_compatible: true,
    },
  },
};

function carWithCurrent() {
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  });
  state = save(state, 'car-1', {...stock, rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B'}, true);
  return state.cars[0];
}

test('compare modes are exhaustive list', () => {
  assert.deepEqual(COMPARE_MODES, [
    'current_vs_current',
    'current_vs_stock',
    'current_vs_gold_max',
    'reference_vs_reference',
  ]);
});

test('current vs gold-max never substitutes gold-max for missing current', () => {
  const missing = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
  const side = resolveCompareSide(missing, catalog, 'subject', 'current_vs_gold_max');
  assert.equal(side.basis, 'missing_verified_current');
  assert.equal(side.stats, null);
  const v = compareValue(missing, catalog, 'current_vs_gold_max', 'rank');
  assert.equal(v.value, null);
  assert.equal(v.substituted, false);
});

test('current vs gold-max uses verified current for subject and gold for baseline', () => {
  const car = carWithCurrent();
  const subject = compareValue(car, catalog, 'current_vs_gold_max', 'rank');
  const baseline = compareValue(car, catalog, 'current_vs_gold_max', 'rank', {asBaseline: true});
  assert.equal(subject.value, 2500);
  assert.equal(subject.basis, 'verified_current');
  assert.equal(baseline.value, 4000);
  assert.equal(baseline.basis, 'gold_max_reference');
});

test('attribute-specific compare allows partial unknown fields', () => {
  const car = carWithCurrent();
  car.current.nitro = null;
  car.status = 'verified';
  // validate may have required all for verified - force partial on draft-like
  car.status = 'draft';
  const side = resolveCompareSide({...car, status: 'verified', current: {...car.current, nitro: null}}, catalog, 'subject', 'current_vs_current');
  // actual() only returns verified current — nitro null still present
  assert.equal(side.stats.rank, 2500);
});
