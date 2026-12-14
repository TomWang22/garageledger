/**
 * Slice 2: Approach 1 soft relative EIP rank + Approach 2 same-star subtractive absolute.
 * Devel 5/6 mandatory regression from post-#77 operator acceptance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReferenceRank,
  sameStarFullyUpgradedRank,
} from '../src/reference-rank.js';
import {
  assembleAttributeCalculatorRows,
  buildCalculatorSummary,
  draftRemainingCost,
} from '../src/custom-build-view.js';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const PR_EPIC = [7, 22, 10, 14];
const DEVEL_FULL_5 = 5038;
const DEVEL_REMAINING_ZERO_EIP = 106; // 2*(7+22+10+14)
const DEVEL_CONFIGURED_ZERO_EIP = 4932; // 5038 - 106
const DEVEL_EIP_CREDITS = 540_000;
const DEVEL_REMAINING_EIP_COST = 8 * DEVEL_EIP_CREDITS; // 4_320_000

/** Minimal progressive star profiles so import unlock walks and owned-star caps resolve. */
function develStarProfiles(fullRank) {
  const pattern = {
    1: {stage: 3, common: 2, rare: 0, epic: 0},
    2: {stage: 6, common: 3, rare: 0, epic: 0},
    3: {stage: 8, common: 5, rare: 1, epic: 0},
    4: {stage: 10, common: 6, rare: 2, epic: 0},
    5: {stage: 12, common: 8, rare: 4, epic: 2},
    6: {stage: 14, common: 10, rare: 5, epic: 2},
  };
  return Object.fromEntries(Object.entries(pattern).map(([star, p]) => {
    const profile = {
      stage: p.stage,
      common: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.common])),
      rare: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.rare])),
      epic: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.epic])),
    };
    if (Number(star) === 5) {
      profile.stats = {
        rank: fullRank,
        top_speed_mph: 345.109,
        acceleration: 90,
        handling: 80,
        nitro: 70,
      };
    }
    if (Number(star) === 6) {
      profile.stats = {rank: 5255};
    }
    return [star, profile];
  }));
}

/** Devel Sixteen shaped mid-star reference: no rk, no max-star no-EIP baseline usable at 5★. */
function develRef({includeRk = false, fullRank = DEVEL_FULL_5} = {}) {
  const star_profiles = develStarProfiles(fullRank);
  const rank_effects = Object.fromEntries(ATTRS.map((attribute, index) => [
    attribute,
    {common: 10, rare: 15, epic: PR_EPIC[index]},
  ]));
  const rows = [];
  for (const metric of ATTRS) {
    for (let slot = 1; slot <= 12; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot <= 6 ? 1 : 5, credits: 1000});
    }
    for (let slot = 1; slot <= 8; slot++) {
      rows.push({metric, kind: 'common', slot, required_stars: 1, credits: 30000});
    }
    for (let slot = 1; slot <= 4; slot++) {
      rows.push({metric, kind: 'rare', slot, required_stars: 1, credits: 60000});
    }
    for (let slot = 1; slot <= 2; slot++) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: DEVEL_EIP_CREDITS});
    }
  }
  const rk = includeRk
    ? Array.from({length: 12}, () => [20, 12, 8, 7])
    : null;
  // Stock chosen so full additive path (when rk present) can be cross-checked separately.
  const stock = 1000;
  return {
    car_id: 'devel-sixteen',
    max_stars: 6,
    stock_stats: {rank: stock},
    max_stats: {rank: 5255},
    // Max-star no-EIP must NOT be used as a 5★ baseline.
    no_eip_stats: {rank: 5043},
    upgrade_costs_complete: true,
    upgrade_costs: rows,
    star_profiles,
    rank_stages: rk,
    rank_effects,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: rows,
      star_profiles,
      rank_stages: rk,
      rank_effects,
      no_eip_stats: {rank: 5043},
      stock_stats: {rank: stock},
      max_stats: {rank: 5255},
    },
  };
}

function maxedRegulars(epics) {
  return Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 12,
    common: 8,
    rare: 4,
    epic: epics[attribute],
  }]));
}

function zeroEpics() {
  return maxedRegulars({top_speed: 0, acceleration: 0, handling: 0, nitro: 0});
}

function allEpics() {
  return maxedRegulars({top_speed: 2, acceleration: 2, handling: 2, nitro: 2});
}

test('sameStarFullyUpgradedRank reads owned-star full endpoint only', () => {
  const reference = develRef();
  assert.equal(sameStarFullyUpgradedRank(reference, 5), DEVEL_FULL_5);
  assert.equal(sameStarFullyUpgradedRank(reference, 6), 5255);
  assert.equal(sameStarFullyUpgradedRank(reference, 4), null);
  assert.equal(sameStarFullyUpgradedRank(reference, 7), null);
});

test('Devel 5/6 zero EIP: Approach 2 absolute 4932 and relative remaining 106', () => {
  const reference = develRef();
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, DEVEL_CONFIGURED_ZERO_EIP);
  assert.equal(out.provenance.model, 'same_star_full_minus_missing_eip_pr');
  assert.equal(
    ATTRS.reduce((sum, attribute) => sum + out.remaining_rank[attribute], 0),
    DEVEL_REMAINING_ZERO_EIP,
  );
  assert.equal(out.per_eip.top_speed.value, 7);
  assert.equal(out.per_eip.acceleration.value, 22);
  assert.equal(out.per_eip.handling.value, 10);
  assert.equal(out.per_eip.nitro.value, 14);
  assert.equal(out.installed_rank.top_speed.epic_installed_rank, 0);
  assert.equal(out.installed_rank.acceleration.epic_remaining_rank, 44);
  assert.equal(out.rank_validated, false);
});

test('Devel individual EIP adjustments update configured rank correctly', () => {
  const reference = develRef();
  const cases = [
    [{top_speed: 1, acceleration: 0, handling: 0, nitro: 0}, DEVEL_CONFIGURED_ZERO_EIP + 7],
    [{top_speed: 0, acceleration: 1, handling: 0, nitro: 0}, DEVEL_CONFIGURED_ZERO_EIP + 22],
    [{top_speed: 0, acceleration: 0, handling: 1, nitro: 0}, DEVEL_CONFIGURED_ZERO_EIP + 10],
    [{top_speed: 0, acceleration: 0, handling: 0, nitro: 1}, DEVEL_CONFIGURED_ZERO_EIP + 14],
    [{top_speed: 2, acceleration: 0, handling: 0, nitro: 0}, DEVEL_CONFIGURED_ZERO_EIP + 14],
  ];
  for (const [epics, expected] of cases) {
    const out = calculateReferenceRank({
      reference,
      ownedStars: 5,
      installed: maxedRegulars(epics),
    });
    assert.equal(out.status, 'calculated', JSON.stringify(epics));
    assert.equal(out.predicted_rank, expected, JSON.stringify(epics));
  }
});

test('Devel all eight EIPs installed yields same-star full 5038', () => {
  const out = calculateReferenceRank({
    reference: develRef(),
    ownedStars: 5,
    installed: allEpics(),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, DEVEL_FULL_5);
  assert.equal(
    ATTRS.reduce((sum, attribute) => sum + out.remaining_rank[attribute], 0),
    0,
  );
});

test('Devel remaining EIP credits are 4,320,000 with zero installed', () => {
  const reference = develRef();
  const parts = Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 12, common: 8, rare: 4, epic: 0,
  }]));
  const remaining = draftRemainingCost(parts, reference, 5);
  assert.equal(remaining?.complete, true);
  assert.equal(remaining.eip.credits, DEVEL_REMAINING_EIP_COST);
});

test('Approach 1: relative EIP strip survives when absolute endpoint missing', () => {
  const reference = develRef();
  delete reference.star_profiles[5].stats;
  delete reference.raw.star_profiles[5].stats;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.ok(out.reasons.includes('missing_rk') || out.reasons.includes('baseline_unavailable'));
  assert.equal(out.per_eip.acceleration.value, 22);
  assert.equal(out.remaining_rank.acceleration, 44);
  assert.equal(
    ATTRS.reduce((sum, attribute) => sum + out.remaining_rank[attribute], 0),
    DEVEL_REMAINING_ZERO_EIP,
  );
  assert.equal(out.installed_rank.nitro.epic_installed_rank, 0);
});

test('partial regulars: Approach 1 relative available, Approach 2 absolute withheld', () => {
  const reference = develRef();
  // Valid at stage 10 unlock (4★ pattern) but not maxed for 5★ (stage 12 / common 8 / rare 4).
  const installed = Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 10,
    common: 6,
    rare: 2,
    epic: 0,
  }]));
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed,
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.ok(out.reasons.includes('baseline_unavailable'));
  assert.equal(out.per_eip.top_speed.value, 7);
  assert.equal(out.remaining_rank.top_speed, 14);
});

test('asymmetric EIP caps keep per-attribute remaining independent', () => {
  const reference = develRef();
  const asymmetric = {top_speed: 2, acceleration: 1, handling: 0, nitro: 2};
  reference.star_profiles[5].epic = {...asymmetric};
  reference.raw.star_profiles[5].epic = {...asymmetric};
  // Align schedule epic slots with profile so caps resolve without conflict.
  reference.upgrade_costs = reference.upgrade_costs.filter((row) => {
    if (row.kind !== 'epic') return true;
    const cap = asymmetric[row.metric];
    return row.slot <= cap;
  });
  reference.raw.upgrade_costs = reference.upgrade_costs;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: maxedRegulars({top_speed: 1, acceleration: 0, handling: 0, nitro: 2}),
  });
  assert.equal(out.status, 'calculated');
  // missing: top_speed 1×7, acceleration 1×22, handling 0, nitro 0 → 29
  assert.equal(out.predicted_rank, DEVEL_FULL_5 - 29);
  assert.equal(out.remaining_rank.top_speed, 7);
  assert.equal(out.remaining_rank.acceleration, 22);
  assert.equal(out.remaining_rank.handling, 0);
  assert.equal(out.remaining_rank.nitro, 0);
});

test('unknown installed epic withholds absolute and relative', () => {
  const reference = develRef();
  const installed = zeroEpics();
  installed.acceleration.epic = null;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed,
  });
  assert.equal(out.status, 'withheld');
  assert.ok(out.reasons.includes('installed_counts_unknown'));
  assert.equal(out.per_eip, null);
  assert.equal(out.remaining_rank, null);
});

test('EVO/OC modifiers withhold standard relative and absolute', () => {
  const reference = develRef();
  const evo = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
    evo: true,
  });
  assert.equal(evo.status, 'withheld');
  assert.ok(evo.reasons.includes('evo_unsupported'));
  assert.equal(evo.predicted_rank, null);
  assert.equal(evo.per_eip, null);

  const oc = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
    oc: true,
  });
  assert.ok(oc.reasons.includes('oc_unsupported'));
  assert.equal(oc.per_eip, null);
});

test('missing same-star endpoint keeps Approach 1 only', () => {
  const reference = develRef();
  delete reference.star_profiles[5].stats.rank;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.ok(out.remaining_rank);
  assert.equal(out.remaining_rank.nitro, 28);
});

test('does not use higher-star endpoint as 5★ baseline', () => {
  const reference = develRef();
  delete reference.star_profiles[5].stats;
  // Max-star full and no-EIP remain; must not invent 5★ absolute from 6★.
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.notEqual(out.predicted_rank, 5043);
  assert.notEqual(out.predicted_rank, 5255);
});

test('calculator UI keeps relative EIP when absolute withheld', () => {
  const reference = develRef();
  delete reference.star_profiles[5].stats;
  const referenceRank = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  const summary = buildCalculatorSummary({referenceRank, overall: {missing: 8}});
  assert.equal(summary.rank, null);
  assert.equal(summary.withheld, true);
  assert.equal(summary.relativeEipAvailable, true);
  assert.equal(summary.remainingEipRank, DEVEL_REMAINING_ZERO_EIP);

  const eipRows = ATTRS.map((attribute) => ({
    attribute,
    label: attribute,
    state: 'partial',
    installedMax: {state: 'ok', text: '0 / 2'},
  }));
  const rows = assembleAttributeCalculatorRows({eipRows, referenceRank});
  assert.equal(rows[0].rankPerEip, 7);
  assert.equal(rows[1].remainingRankContribution, 44);
  assert.equal(rows[3].installedRankContribution, 0);
});

test('path disagreement with rk/pr gates and reports conflict', () => {
  // Synthetic rk that cannot reproduce 5038 − missing×pr identity for zero EIP.
  const reference = develRef({includeRk: true});
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: zeroEpics(),
  });
  // Either agreement (if luckily matches) or path_disagreement — never silent wrong absolute.
  if (out.status === 'calculated') {
    assert.equal(out.predicted_rank, DEVEL_CONFIGURED_ZERO_EIP);
  } else {
    assert.ok(out.reasons.includes('path_disagreement'));
    assert.equal(out.predicted_rank, null);
  }
});
