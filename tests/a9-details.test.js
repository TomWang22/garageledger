import test from 'node:test';
import assert from 'node:assert/strict';
import {parseA9DetailsCar, statsFromDetailsNode, unpackA9Details} from '../src/a9-details.js';

test('statsFromDetailsNode converts km/h speed to mph', () => {
  const s = statsFromDetailsNode({rank: 1000, stats: [160.9344, 50, 40, 30]});
  assert.equal(s.rank, 1000);
  assert.ok(Math.abs(s.top_speed_mph - 100) < 1e-6);
  assert.equal(s.acceleration, 50);
});

test('parseA9DetailsCar builds intermediate profiles and EIP requirements without inventing effects', () => {
  const detail = {
    id: 99,
    evo: false,
    stars: {
      star_1: {rank: 500, stats: [200, 40, 40, 40]},
      star_2: {rank: 800, stats: [220, 50, 50, 50]},
    },
    upg_patterns: {
      stars: {
        star_1: [2, 1, 0, 0, 0, 0, 0],
        star_2: [4, 2, 1, 1, 0, 1, 0],
      },
    },
    upg_cost: {
      lvl_cost: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130],
      parts_cost: [5, 15, 25],
    },
    cost_details: [
      {star: 1, cumulative: 1000},
      {star: 2, cumulative: 2500},
    ],
  };
  const car = parseA9DetailsCar(detail, {
    brand: 'Test',
    model: 'Car',
    classIndex: 1,
    maxStars: 2,
    flags: 0,
    stockArr: [100, 160.9344, 30, 30, 30],
    noEipArr: [800, 220, 50, 50, 50],
  });
  assert.equal(car.car_id, 'test-car');
  assert.equal(car.max_stars, 2);
  assert.equal(car.star_profiles[1].stats.rank, 500);
  assert.equal(car.star_profiles[2].epic.top_speed, 1);
  assert.equal(car.star_profiles[2].epic.acceleration, 0);
  assert.equal(car.upgrade_costs_complete, true);
  assert.ok(car.upgrade_costs.some((r) => r.kind === 'epic' && r.required_stars === 2));
  assert.equal(car.epic_effects, undefined);
  assert.equal(car.star_profiles[1].cumulative_cost, 1000);
  assert.equal(car.star_profiles[2].cumulative_cost, 2500);
});

test('no_eip_stats does not fall back to gold-max full-EIP profile stats', () => {
  const detail = {
    id: 42,
    evo: false,
    stars: {
      star_1: {rank: 500, stats: [200, 40, 40, 40]},
      star_2: {rank: 900, stats: [240, 60, 60, 60]},
    },
    upg_patterns: {
      stars: {
        star_1: [2, 1, 0, 0, 0, 0, 0],
        star_2: [4, 2, 1, 1, 1, 1, 1],
      },
    },
    upg_cost: {
      lvl_cost: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130],
      parts_cost: [5, 15, 25],
    },
    cost_details: [{star: 1, cumulative: 100}, {star: 2, cumulative: 500}],
    // No oc_boosted.no_eip and no lite noEipArr → must stay null, never gold stats.
  };
  const car = parseA9DetailsCar(detail, {
    brand: 'No',
    model: 'Fallback',
    classIndex: 0,
    maxStars: 2,
    flags: 0,
    stockArr: [100, 160.9344, 30, 30, 30],
  });
  assert.equal(car.no_eip_stats, null);
  assert.equal(car.star_profiles[2].stats.rank, 900, 'gold-max stats remain on the profile only');
});

test('unpackA9Details joins lite identity to details rows', () => {
  const lite = {
    v: 1,
    cars: [[7, 'Brand', 'Model X', 2, 1, 0, null, '1', 1, [10, 100, 1, 1, 1], [20, 110, 2, 2, 2]]],
  };
  const details = [{
    id: 7,
    evo: false,
    stars: {star_1: {rank: 20, stats: [110, 2, 2, 2]}},
    upg_patterns: {stars: {star_1: [1, 0, 0, 0, 0, 0, 0]}},
    upg_cost: {lvl_cost: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130], parts_cost: [1, 2, null]},
  }];
  const [car] = unpackA9Details(details, lite);
  assert.equal(car.provider_car_id, 7);
  assert.equal(car.class, 'B');
  assert.equal(car.star_profiles[1].stats.rank, 20);
  // no EIP slots → complete without epic price
  assert.equal(car.upgrade_costs_complete, true);
});
