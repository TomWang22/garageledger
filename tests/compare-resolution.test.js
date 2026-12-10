import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {compareValue} from '../src/compare-modes.js';
import {compareCardResolution} from '../src/compare-resolution.js';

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
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false, manualRank: 1111}],
  });
  state = save(state, 'car-1', {...stock, rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B'}, true);
  return state.cars[0];
}

test('compareCardResolution matches compare-mode values for verified current', () => {
  const car = carWithCurrent();
  const resolution = compareCardResolution(car, catalog, 'current_vs_current');
  assert.equal(resolution.source, 'verified');
  assert.equal(resolution.label, 'Verified');
  for (const key of ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']) {
    assert.equal(resolution.stats[key], compareValue(car, catalog, 'current_vs_current', key).value);
  }
});

test('compareCardResolution keeps the opposite baseline side without substituting it for the subject', () => {
  const car = carWithCurrent();
  const subject = compareCardResolution(car, catalog, 'current_vs_gold_max');
  const baseline = compareCardResolution(car, catalog, 'current_vs_gold_max', {asBaseline: true});
  assert.equal(subject.source, 'verified');
  assert.equal(subject.stats.rank, 2500);
  assert.equal(baseline.source, 'reference_gold_max');
  assert.equal(baseline.label, 'Reference');
  assert.equal(baseline.stats.rank, 4000);

  const missing = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
  const withheld = compareCardResolution(missing, catalog, 'current_vs_gold_max');
  assert.equal(withheld.source, 'unavailable');
  assert.equal(withheld.stats, null);
  assert.equal(withheld.label, 'Unavailable');
});

test('compareCardResolution rejects a stale calculated candidate and labels tracker rank as manual', () => {
  const car = carWithCurrent();
  car.quickCandidate = {
    revision: car.revision + 1,
    stats: {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
  };
  const stale = compareCardResolution(car, catalog, 'calculated_vs_calculated');
  assert.equal(stale.source, 'unavailable');
  assert.equal(stale.stats, null);

  car.quickCandidate = {
    revision: car.revision,
    performanceOnly: true,
    stats: {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
  };
  const calculated = compareCardResolution(car, catalog, 'calculated_vs_calculated');
  assert.equal(calculated.source, 'calculated');
  assert.equal(calculated.stats.rank, null);
  assert.equal(calculated.stats.top_speed_mph, 215);
  assert.equal(calculated.manualRank, 1111);

  car.displayCapture = {
    revision: car.revision,
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 200, displayed: 205, additional: null, ambiguous: false, extras: []},
        acceleration: {stock: 70, displayed: 72, additional: null, ambiguous: false, extras: []},
        handling: {stock: 40, displayed: 42, additional: null, ambiguous: false, extras: []},
        nitro: {stock: 30, displayed: 32, additional: null, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
  const tracker = compareCardResolution(car, catalog, 'tracker_vs_tracker');
  assert.equal(tracker.source, 'tracker');
  assert.equal(tracker.stats.top_speed_mph, 205);
  assert.equal(tracker.stats.rank, null);
  assert.equal(tracker.manualRank, 1111);
});
