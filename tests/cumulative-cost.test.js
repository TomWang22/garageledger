import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileCumulativeCost} from '../src/cumulative-cost.js';

test('reconcileCumulativeCost agrees when schedule sum matches published cumulative', () => {
  const reference = {
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [
        {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
        {metric: 'nitro', kind: 'common', slot: 1, credits: 50, required_stars: 1},
        {metric: 'nitro', kind: 'epic', slot: 1, credits: 200, required_stars: 2},
      ],
      star_profiles: {
        1: {cumulative_cost: 150},
        2: {cumulative_cost: 350},
      },
    },
  };
  assert.equal(reconcileCumulativeCost(reference, 1).status, 'agree');
  assert.equal(reconcileCumulativeCost(reference, 2).status, 'agree');
  assert.match(reconcileCumulativeCost(reference, 2).scope, /Not a remaining partial-build cost/);
});

test('reconcileCumulativeCost reports disagree without inventing a remaining cost', () => {
  const reference = {
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [
        {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
      ],
      star_profiles: {1: {cumulative_cost: 999}},
    },
  };
  const result = reconcileCumulativeCost(reference, 1);
  assert.equal(result.status, 'disagree');
  assert.equal(result.scheduleSum, 100);
  assert.equal(result.cumulative, 999);
});

test('reconcileCumulativeCost is insufficient without a complete schedule', () => {
  const reference = {
    raw: {
      upgrade_costs_complete: false,
      upgrade_costs: [],
      star_profiles: {1: {cumulative_cost: 100}},
    },
  };
  const result = reconcileCumulativeCost(reference, 1);
  assert.equal(result.status, 'insufficient');
  assert.equal(result.cumulative, 100);
  assert.equal(result.scheduleSum, null);
});
