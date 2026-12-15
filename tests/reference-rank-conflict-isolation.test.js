/**
 * Dependency-aware rank eligibility: non-rank performance conflicts must not
 * withhold #79 same-star subtractive rank when rank endpoints + pr agree.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReferenceRank,
  calculationBlockedAffectsRank,
  sameStarFullyUpgradedRank,
} from '../src/reference-rank.js';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];

/** Mid-star fixture with Venom ranks/pr; nitro conflict + calculation_blocked. */
function venomShapedReference() {
  const pattern = {
    1: {stage: 2, common: 1, rare: 0, epic: 0},
    2: {stage: 4, common: 2, rare: 1, epic: 0},
    3: {stage: 6, common: 4, rare: 2, epic: 0},
    4: {stage: 9, common: 5, rare: 2, epic: 0},
    5: {stage: 12, common: 8, rare: 4, epic: 2},
    6: {stage: 14, common: 10, rare: 5, epic: 2},
  };
  const star_profiles = Object.fromEntries(Object.entries(pattern).map(([star, p]) => {
    const profile = {
      stage: p.stage,
      common: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.common])),
      rare: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.rare])),
      epic: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.epic])),
    };
    if (Number(star) === 5) {
      profile.stats = {
        rank: 4889,
        top_speed_mph: 316.83717092181655,
        acceleration: 79.99,
        handling: 47.87,
        nitro: null,
      };
    }
    if (Number(star) === 6) {
      profile.stats = {rank: 5114, nitro: 45.61};
    }
    return [star, profile];
  }));
  const rank_effects = {
    top_speed: {common: 4, rare: 6, epic: 8},
    acceleration: {common: 8, rare: 12, epic: 16},
    handling: {common: 8, rare: 12, epic: 16},
    nitro: {common: 8, rare: 11, epic: 15},
  };
  const upgrade_costs = ATTRS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= 12; slot += 1) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot <= 6 ? 1 : 5, credits: 1000});
    }
    for (let slot = 1; slot <= 8; slot += 1) {
      rows.push({metric, kind: 'common', slot, required_stars: 1, credits: 30000});
    }
    for (let slot = 1; slot <= 4; slot += 1) {
      rows.push({metric, kind: 'rare', slot, required_stars: 1, credits: 60000});
    }
    for (let slot = 1; slot <= 2; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: 540000});
    }
    return rows;
  });
  return {
    car_id: 'hennessey-venom-f5',
    max_stars: 6,
    stock_stats: {rank: 3881},
    max_stats: {rank: 5114},
    no_eip_stats: {rank: 4894, nitro: 41.77},
    star_profiles,
    rank_effects,
    upgrade_costs,
    upgrade_costs_complete: true,
    raw: {
      car_id: 'hennessey-venom-f5',
      max_stars: 6,
      stock_stats: {rank: 3881},
      max_stats: {rank: 5114},
      no_eip_stats: {rank: 4894, nitro: 41.77},
      star_profiles,
      rank_effects,
      upgrade_costs,
      upgrade_costs_complete: true,
      calculation_blocked: true,
      conflicts: [{
        path: 'star_profiles.5.stats.nitro',
        alternatives: [
          {source: 'asec:asec:x', value: 41.77},
          {source: 'a9garage-details:a9:y', value: 41.09},
        ],
      }],
    },
  };
}

/** Maxed regulars at 5★ pattern (common 8 / rare 4); partial nitro EIPs. */
function venomInstalled() {
  return {
    top_speed: {stage: 12, common: 8, rare: 4, epic: 1},
    acceleration: {stage: 12, common: 8, rare: 4, epic: 0},
    handling: {stage: 12, common: 8, rare: 4, epic: 0},
    nitro: {stage: 12, common: 8, rare: 4, epic: 0},
  };
}

test('calculationBlockedAffectsRank is false for nitro-only star_profiles conflict', () => {
  const ref = venomShapedReference();
  assert.equal(calculationBlockedAffectsRank(ref), false);
});

test('calculationBlockedAffectsRank is true when stats.rank conflicts', () => {
  const ref = venomShapedReference();
  ref.raw.conflicts = [{
    path: 'star_profiles.5.stats.rank',
    alternatives: [
      {source: 'asec:a', value: 4800},
      {source: 'a9garage:b', value: 4889},
    ],
  }];
  assert.equal(calculationBlockedAffectsRank(ref), true);
});

test('calculationBlockedAffectsRank fail-closed when blocked with empty conflicts', () => {
  const ref = venomShapedReference();
  ref.raw.conflicts = [];
  assert.equal(calculationBlockedAffectsRank(ref), true);
});

test('Venom-shaped nitro conflict recovers 4787 / 4889 / +102 via same-star subtractive', () => {
  const reference = venomShapedReference();
  assert.equal(sameStarFullyUpgradedRank(reference, 5), 4889);
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: venomInstalled(),
    selectedProvider: 'a9garage',
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 4787);
  assert.equal(sameStarFullyUpgradedRank(reference, 5), 4889);
  assert.equal(out.remaining_eip_rank, 102);
  assert.equal(out.provenance.model, 'same_star_full_minus_missing_eip_pr');
  assert.equal(out.reasons.includes('calculation_blocked'), false);
  // 1×8 + 2×16 + 2×16 + 2×15 = 102
  assert.equal(out.remaining_eip_rank, 102);
  const remainingSum = ATTRS.reduce((sum, attribute) => {
    const row = out.remaining_rank?.[attribute];
    const value = typeof row === 'number' ? row : row?.epic_remaining_rank;
    return sum + (Number.isInteger(value) ? value : 0);
  }, 0);
  assert.equal(remainingSum, 102);
});

test('genuine rank leaf conflict still withholds configured rank', () => {
  const reference = venomShapedReference();
  // Keep rank value present so withhold depends on calculation_blocked gate,
  // not merely on a null same-star endpoint.
  reference.raw.conflicts = [{
    path: 'star_profiles.5.stats.rank',
    alternatives: [
      {source: 'asec:a', value: 4800},
      {source: 'a9garage:b', value: 4889},
    ],
  }];
  assert.equal(reference.star_profiles[5].stats.rank, 4889);
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.equal(out.reasons.includes('calculation_blocked'), true);
});

test('simultaneous raw + top-level conflicts: either side can supply the rank path', () => {
  // raw nitro (non-rank) + top-level rank → still blocked via combined lists
  const topRank = venomShapedReference();
  topRank.raw.conflicts = [{path: 'star_profiles.5.stats.nitro'}];
  topRank.conflicts = [{path: 'star_profiles.5.stats.rank'}];
  const topOut = calculateReferenceRank({
    reference: topRank,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(topOut.status, 'withheld');
  assert.equal(topOut.reasons.includes('calculation_blocked'), true);

  // raw rank + top-level nitro → still blocked (raw must not be ignored when top exists)
  const rawRank = venomShapedReference();
  rawRank.raw.conflicts = [{path: 'star_profiles.5.stats.rank'}];
  rawRank.conflicts = [{path: 'star_profiles.5.stats.nitro'}];
  const rawOut = calculateReferenceRank({
    reference: rawRank,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(rawOut.status, 'withheld');
  assert.equal(rawOut.reasons.includes('calculation_blocked'), true);

  // both sides non-rank only → Venom-like recovery
  const bothPerf = venomShapedReference();
  bothPerf.raw.conflicts = [{path: 'star_profiles.5.stats.nitro'}];
  bothPerf.conflicts = [{path: 'star_profiles.5.stats.handling'}];
  const bothOut = calculateReferenceRank({
    reference: bothPerf,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(bothOut.status, 'calculated');
  assert.equal(bothOut.predicted_rank, 4787);
  assert.equal(bothOut.reasons.includes('calculation_blocked'), false);
});

test('parent star_profiles container conflict withholds; nitro leaf still does not', () => {
  const parent = venomShapedReference();
  parent.raw.conflicts = [{path: 'star_profiles.5.stats'}];
  const parentOut = calculateReferenceRank({
    reference: parent,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(parentOut.reasons.includes('calculation_blocked'), true);

  const nitro = venomShapedReference();
  nitro.raw.conflicts = [{path: 'star_profiles.5.stats.nitro'}];
  const nitroOut = calculateReferenceRank({
    reference: nitro,
    ownedStars: 5,
    installed: venomInstalled(),
  });
  assert.equal(nitroOut.status, 'calculated');
  assert.equal(nitroOut.predicted_rank, 4787);
  assert.equal(nitroOut.reasons.includes('calculation_blocked'), false);
});

test('incomplete regulars still withhold absolute subtractive rank', () => {
  const reference = venomShapedReference();
  const installed = venomInstalled();
  installed.nitro.stage = 3; // not maxed regulars
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed,
  });
  assert.notEqual(out.status === 'calculated' && out.provenance?.model === 'same_star_full_minus_missing_eip_pr', true);
  if (out.status === 'calculated') {
    assert.notEqual(out.provenance.model, 'same_star_full_minus_missing_eip_pr');
  } else {
    assert.equal(out.predicted_rank, null);
  }
});
