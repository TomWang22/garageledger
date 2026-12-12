import test from 'node:test';
import assert from 'node:assert/strict';
import {customBuildEipRemaining, customBuildRemaining} from '../src/custom-build-costs.js';

/**
 * Cumulative schedules restate earlier slots at later stars. Each
 * (metric, kind, slot) is one purchase — summing every row double-counts.
 */
function reference(rows, {complete = true, provider = 'ASEC', nitroEpicAtFive = 1} = {}) {
  return {
    provider,
    max_stars: 5,
    raw: {
      upgrade_costs_complete: complete,
      upgrade_costs: rows,
      star_profiles: {5: {epic: {nitro: nitroEpicAtFive}}},
    },
  };
}

const schedule = [
  {metric: 'nitro', kind: 'stage', slot: 1, credits: 100, required_stars: 1},
  {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 1},
  {metric: 'nitro', kind: 'stage', slot: 2, credits: 200, required_stars: 2},
  {metric: 'nitro', kind: 'common', slot: 1, credits: 10, required_stars: 1},
  {metric: 'nitro', kind: 'common', slot: 2, credits: 10, required_stars: 3},
  {metric: 'nitro', kind: 'rare', slot: 1, credits: 40, required_stars: 3},
  {metric: 'nitro', kind: 'epic', slot: 1, credits: 80, required_stars: 5},
  {metric: 'nitro', kind: 'common', slot: 1, credits: 10, required_stars: 5},
  {metric: 'nitro', kind: 'common', slot: 2, credits: 10, required_stars: 5},
  {metric: 'nitro', kind: 'stage', slot: 3, credits: 50, required_stars: 5},
];

const ownedThree = {
  nitro: {stage: 1, common: 1, rare: 0, epic: 0},
};

test('current_stars counts only slots installable at owned stars', () => {
  const result = customBuildRemaining(ownedThree, reference(schedule), {
    target: 'current_stars',
    ownedStars: 3,
  });
  assert.equal(result.complete, true);
  assert.equal(result.credits, 250);
  assert.deepEqual(result.parts, {common: 1, rare: 1, epic: 0});
  assert.equal(result.futureParts, undefined);
  assert.match(result.disclosure, /ASEC/);
  assert.match(result.disclosure, /upgrade_costs_complete=true/);
  assert.match(result.disclosure, /required_stars/);
});

test('current_stars stays exact when only future slots have unknown installs', () => {
  const parts = {nitro: {stage: 1, common: 1, rare: 0, epic: null}};
  const result = customBuildRemaining(parts, reference(schedule), {
    target: 'current_stars',
    ownedStars: 3,
  });
  assert.equal(result.complete, true);
  assert.equal(result.credits, 250);
  assert.deepEqual(result.parts, {common: 1, rare: 1, epic: 0});
});

test('gold_max lists future slots separately without double-counting cumulative rows', () => {
  const result = customBuildRemaining(ownedThree, reference(schedule), {
    target: 'gold_max',
    ownedStars: 3,
  });
  assert.equal(result.complete, true);
  assert.equal(result.credits, 380);
  assert.deepEqual(result.parts, {common: 1, rare: 1, epic: 0});
  assert.deepEqual(result.futureParts, {common: 0, rare: 0, epic: 1, credits: 130});
  assert.match(result.disclosure, /upgrade_costs_complete=true/);
  assert.match(result.disclosure, /future/i);
});

test('gold_max matches current_stars when every slot is already installable', () => {
  const parts = {nitro: {stage: 2, common: 2, rare: 1, epic: 0}};
  const current = customBuildRemaining(parts, reference(schedule), {
    target: 'current_stars',
    ownedStars: 5,
  });
  const gold = customBuildRemaining(parts, reference(schedule), {
    target: 'gold_max',
    ownedStars: 5,
  });
  assert.equal(current.credits, 130);
  assert.deepEqual(current.parts, {common: 0, rare: 0, epic: 1});
  assert.equal(gold.credits, current.credits);
  assert.deepEqual(gold.parts, current.parts);
  assert.deepEqual(gold.futureParts, {common: 0, rare: 0, epic: 0, credits: 0});
});

test('an epic cap conflict at a priced star leaves remaining credits unknown; other stars still price', () => {
  // Profile publishes 9 nitro epics at 5★; the schedule has one. Neither is trusted.
  const conflict = reference(schedule, {nitroEpicAtFive: 9});
  const parts = {nitro: {stage: 2, common: 2, rare: 1, epic: 0}};
  for (const target of ['current_stars', 'gold_max']) {
    const result = customBuildRemaining(parts, conflict, {target, ownedStars: 5});
    assert.equal(result.complete, false, target);
    assert.equal(result.credits, null, target);
    assert.deepEqual(result.parts, {common: null, rare: null, epic: null}, target);
    assert.match(result.disclosure, /EIP caps are unknown or in conflict for nitro/, target);
  }
  const goldFromThree = customBuildRemaining(ownedThree, conflict, {target: 'gold_max', ownedStars: 3});
  assert.equal(goldFromThree.credits, null, 'gold-max prices 5★ slots, so the 5★ conflict blocks it');
  const currentAtThree = customBuildRemaining(ownedThree, conflict, {target: 'current_stars', ownedStars: 3});
  assert.equal(currentAtThree.complete, true);
  assert.equal(currentAtThree.credits, 250, '3★ caps are known; the prior 3★ total is unchanged');
});

test('explicit zero installs are remaining, not unknown', () => {
  const parts = {nitro: {stage: 0, common: 0, rare: 0, epic: 0}};
  const result = customBuildRemaining(parts, reference(schedule), {
    target: 'current_stars',
    ownedStars: 3,
  });
  assert.equal(result.complete, true);
  assert.equal(result.credits, 360);
  assert.deepEqual(result.parts, {common: 2, rare: 1, epic: 0});
});

test('unknown installed counts are not an exact remaining cost', () => {
  const result = customBuildRemaining({}, reference(schedule), {
    target: 'current_stars',
    ownedStars: 3,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
  assert.deepEqual(result.parts, {common: null, rare: null, epic: null});
  assert.match(result.disclosure, /unknown/i);
  assert.match(result.disclosure, /upgrade_costs_complete/);
});

test('gold_max is unknown when a future slot install count is unknown', () => {
  const parts = {nitro: {stage: 1, common: 1, rare: 0, epic: null}};
  const result = customBuildRemaining(parts, reference(schedule), {
    target: 'gold_max',
    ownedStars: 3,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
  assert.deepEqual(result.parts, {common: null, rare: null, epic: null});
  assert.deepEqual(result.futureParts, {common: null, rare: null, epic: null, credits: null});
  assert.match(result.disclosure, /unknown/i);
});

test('incomplete schedule does not become an exact remaining cost', () => {
  const result = customBuildRemaining(ownedThree, reference(schedule, {complete: false}), {
    target: 'gold_max',
    ownedStars: 3,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
  assert.deepEqual(result.parts, {common: null, rare: null, epic: null});
  assert.deepEqual(result.futureParts, {common: null, rare: null, epic: null, credits: null});
  assert.match(result.disclosure, /incomplete/i);
  assert.match(result.disclosure, /upgrade_costs_complete=false/);
});

test('disagreeing prices for the same slot are not exact', () => {
  const rows = [
    {metric: 'nitro', kind: 'common', slot: 1, credits: 10, required_stars: 1},
    {metric: 'nitro', kind: 'common', slot: 1, credits: 99, required_stars: 5},
  ];
  const parts = {nitro: {stage: 0, common: 0, rare: 0, epic: 0}};
  const result = customBuildRemaining(parts, reference(rows), {
    target: 'current_stars',
    ownedStars: 3,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
  assert.match(result.disclosure, /upgrade_costs_complete/);
});

test('a slot with no price is not treated as zero credits', () => {
  const rows = [
    {metric: 'nitro', kind: 'common', slot: 1, required_stars: 1},
  ];
  const parts = {nitro: {stage: 0, common: 0, rare: 0, epic: 0}};
  const result = customBuildRemaining(parts, reference(rows), {
    target: 'current_stars',
    ownedStars: 1,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
});

test('unknown owned stars are not treated as every slot being future or current', () => {
  const result = customBuildRemaining(ownedThree, reference(schedule), {
    target: 'current_stars',
    ownedStars: null,
  });
  assert.equal(result.complete, false);
  assert.equal(result.credits, null);
  assert.match(result.disclosure, /unknown/i);
});

test('unknown cost target is rejected', () => {
  assert.throws(
    () => customBuildRemaining(ownedThree, reference(schedule), {target: 'maxed', ownedStars: 3}),
    /cost target/,
  );
});

test('EIP remaining count is known when epic caps and installs are known even if regulars are unknown', () => {
  const parts = {
    nitro: {stage: null, common: null, rare: null, epic: 0},
    top_speed: {stage: null, common: null, rare: null, epic: 0},
    acceleration: {stage: null, common: null, rare: null, epic: 0},
    handling: {stage: null, common: null, rare: null, epic: 0},
  };
  const ref = {
    provider: 'ASEC',
    max_stars: 5,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: schedule,
      star_profiles: {
        5: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1}},
      },
    },
  };
  const total = customBuildRemaining(parts, ref, {target: 'current_stars', ownedStars: 5});
  assert.equal(total.complete, false, 'unknown regulars keep the total incomplete');
  assert.equal(total.credits, null);
  assert.equal(total.eip.missing, 1);
  assert.equal(total.eip.credits, 80);
  assert.equal(total.eip.complete, true);
  assert.match(total.eip.disclosure, /EIP/i);
  assert.match(total.eip.disclosure, /not a complete remaining cost/i);

  const eipOnly = customBuildEipRemaining(parts, ref, {target: 'current_stars', ownedStars: 5});
  assert.deepEqual(eipOnly, total.eip);
});

test('EIP remaining withholds credits when the schedule is incomplete but still counts missing slots', () => {
  const parts = {
    nitro: {stage: null, common: null, rare: null, epic: 0},
    top_speed: {stage: null, common: null, rare: null, epic: 0},
    acceleration: {stage: null, common: null, rare: null, epic: 0},
    handling: {stage: null, common: null, rare: null, epic: 0},
  };
  const ref = reference([], {complete: false, nitroEpicAtFive: 1});
  ref.raw.star_profiles = {
    5: {epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1}},
  };
  const eip = customBuildEipRemaining(parts, ref, {target: 'current_stars', ownedStars: 5});
  assert.equal(eip.missing, 1);
  assert.equal(eip.credits, null);
  assert.equal(eip.complete, false);
  assert.match(eip.disclosure, /Known remaining EIPs: 1/);
  assert.match(eip.disclosure, /credit/i);
});

test('EIP remaining is unknown when an epic install count is blank', () => {
  const parts = {nitro: {stage: 2, common: 2, rare: 1, epic: null}};
  const eip = customBuildEipRemaining(parts, reference(schedule), {target: 'current_stars', ownedStars: 5});
  assert.equal(eip.missing, null);
  assert.equal(eip.credits, null);
  assert.equal(eip.complete, false);
});
