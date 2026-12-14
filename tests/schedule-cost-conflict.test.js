/**
 * Slice 1b: an upgrade_costs conflict must not erase an agreeing component
 * schedule or a published star-profile package. Merged strict completeness
 * and calculation_blocked stay intact. Counts are never invented.
 *
 * Aventador SV Coupe shape: caps 3/3/3/3, installed EIP 3/0/2/2 when applied
 * on top of the filled regulars. Durable empty parts / upgStar stay historical.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeReferences} from '../src/catalog-merge.js';
import {partsThroughProfile, compatiblePackageParts} from '../src/schedule-parts.js';
import {resolveInstalledBuild} from '../src/installed-build.js';
import {
  calculateReferenceRank,
  installedFromParts,
  packageStarsForRank,
} from '../src/reference-rank.js';
import {customBuildEipRemaining, customBuildRemaining} from '../src/custom-build-costs.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const CAR = 'lamborghini-aventador-sv-coupe';
const PACKAGE_RANK = 4100;
const GOLD_RANK = 5200;

function pattern(star, {stage, common, rare, epic, rank}) {
  return {
    stage,
    common: Object.fromEntries(METRICS.map((metric) => [metric, common])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, rare])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, epic])),
    stats: {rank, top_speed_mph: 200 + star, acceleration: 60, handling: 50, nitro: 40},
  };
}

function costRows({stageCredits, epicCredits, stageSlots = 4, epicSlots = 3}) {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= stageSlots; slot += 1) {
      rows.push({metric, kind: 'stage', slot, required_stars: 5, credits: stageCredits});
    }
    for (let slot = 1; slot <= 4; slot += 1) {
      rows.push({metric, kind: 'common', slot, required_stars: 5, credits: stageCredits + 1});
    }
    for (let slot = 1; slot <= 2; slot += 1) {
      rows.push({metric, kind: 'rare', slot, required_stars: 5, credits: stageCredits + 2});
    }
    for (let slot = 1; slot <= epicSlots; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: epicCredits});
    }
  }
  return rows;
}

function profiles() {
  return {
    1: {stage: 1},
    2: {stage: 2},
    3: {stage: 3},
    4: {stage: 4},
    5: pattern(5, {stage: 4, common: 4, rare: 2, epic: 3, rank: PACKAGE_RANK}),
    6: pattern(6, {stage: 6, common: 6, rare: 4, epic: 3, rank: GOLD_RANK}),
  };
}

function rankEffects() {
  return Object.fromEntries(METRICS.map((metric, index) => [metric, {
    common: 4,
    rare: 8,
    epic: [13, 15, 15, 10][index],
  }]));
}

function provider(name, rows, {star_profiles = profiles(), upgrade_costs_complete = true} = {}) {
  return {
    car_id: CAR,
    name: 'Aventador SV Coupe',
    provider: name,
    release_id: `${name}-1`,
    raw: {
      max_stars: 6,
      class: 'S',
      stock_stats: {rank: 1600, top_speed_mph: 210, acceleration: 70, handling: 60, nitro: 50},
      max_stats: {rank: GOLD_RANK},
      star_profiles,
      rank_effects: rankEffects(),
      upgrade_costs: rows,
      upgrade_costs_complete,
    },
  };
}

function mergedAgreeingCosts() {
  const [row] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000})),
    provider('a9garage', costRows({stageCredits: 2500, epicCredits: 100_000})),
  ]);
  return row;
}

test('cost conflict keeps merged strict nulls and does not set calculation_blocked', () => {
  const merged = mergedAgreeingCosts();
  assert.equal(merged.raw.upgrade_costs, null);
  assert.equal(merged.raw.upgrade_costs_complete, false);
  assert.equal(merged.raw.calculation_blocked, false);
  assert.ok(merged.raw.conflicts.some((entry) => entry.path === 'upgrade_costs'));
  assert.equal(partsThroughProfile(merged, 5, 'all_installed'), null);
});

test('agreeing schedules and star profile still fill the published 5★ package', () => {
  const merged = mergedAgreeingCosts();
  const filled = compatiblePackageParts(merged, 5, 'all_installed');
  assert.ok(filled?.parts);
  assert.equal(filled.parts.top_speed.stage, 4);
  assert.equal(filled.parts.acceleration.common, 4);
  assert.equal(filled.parts.handling.rare, 2);
  assert.equal(filled.parts.nitro.epic, 3);
  assert.equal(filled.provenance.source, 'star_profile');
  assert.equal(filled.provenance.costConflict, true);
  assert.notEqual(filled.provenance.source, 'invented');
});

test('filled SV Coupe package resolves and ranks from the 5★ endpoint without rk', () => {
  const merged = mergedAgreeingCosts();
  const filled = compatiblePackageParts(merged, 5, 'all_installed');
  const built = resolveInstalledBuild({
    raw: {carId: CAR, star: 6, upgStar: 5},
    parts: filled.parts,
  }, merged);
  assert.equal(built.kind, 'package_fill');
  assert.equal(built.installedProfileForCalc, 5);
  assert.equal(built.owned, 6);
  assert.notEqual(built.targets.currentOwnedStarFull.stats.rank, built.targets.installedPackageFull.stats.rank);
  const rank = calculateReferenceRank({
    reference: merged,
    ownedStars: built.owned,
    packageStars: packageStarsForRank(built),
    installed: installedFromParts(filled.parts),
  });
  assert.equal(rank.status, 'calculated');
  assert.equal(rank.predicted_rank, PACKAGE_RANK);
  assert.equal(rank.target_rank, GOLD_RANK);
  assert.equal(rank.provenance.model, 'installed_package_endpoint');
  assert.equal(rank.rank_validated, false);
});

test('empty parts and historical upgStar stay unresolved under the same cost conflict', () => {
  const merged = mergedAgreeingCosts();
  const built = resolveInstalledBuild({
    raw: {carId: CAR, star: 5, upgStar: 4},
    parts: {},
  }, merged);
  assert.equal(built.kind, 'historical_package_unknown_parts');
  assert.equal(built.installedProfileForCalc, null);
  assert.equal(packageStarsForRank(built), null);
});

test('disagreeing component schedules are withheld even when a star profile exists', () => {
  const [merged] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000, stageSlots: 4})),
    provider('a9garage', costRows({stageCredits: 1000, epicCredits: 100_000, stageSlots: 5})),
  ]);
  assert.equal(compatiblePackageParts(merged, 5, 'all_installed'), null);
  assert.equal(merged.raw.calculation_blocked, false);
});

test('agreeing schedules fill when the star profile has no pattern counts', () => {
  const statsOnly = {
    5: {stats: {rank: PACKAGE_RANK, top_speed_mph: 200, acceleration: 60, handling: 50, nitro: 40}},
  };
  const [merged] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000}), {star_profiles: statsOnly}),
    provider('a9garage', costRows({stageCredits: 2500, epicCredits: 100_000}), {star_profiles: statsOnly}),
  ]);
  const filled = compatiblePackageParts(merged, 5, 'all_installed');
  assert.equal(filled.parts.top_speed.stage, 4);
  assert.equal(filled.parts.nitro.epic, 3);
  assert.equal(filled.provenance.source, 'agreeing_provider_schedules');
  assert.equal(filled.provenance.costConflict, true);
  assert.deepEqual(filled.provenance.sources, ['a9garage:a9garage-1', 'asec:asec-1']);
});

test('a published star profile fills when the cost schedule is absent', () => {
  const ref = {
    car_id: CAR,
    max_stars: 6,
    raw: {
      max_stars: 6,
      star_profiles: profiles(),
      upgrade_costs: null,
      upgrade_costs_complete: false,
      conflicts: [],
      calculation_blocked: false,
    },
  };
  const filled = compatiblePackageParts(ref, 5, 'all_installed');
  assert.equal(filled.provenance.source, 'star_profile');
  assert.equal(filled.provenance.costConflict, false);
  assert.equal(filled.parts.top_speed.stage, 4);
  assert.equal(filled.parts.nitro.epic, 3);
  assert.equal(partsThroughProfile(ref, 5, 'all_installed'), null);
});

test('a profile missing an epic count does not invent zeros', () => {
  const star_profiles = profiles();
  delete star_profiles[5].epic.nitro;
  const [merged] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000}), {star_profiles}),
    provider('a9garage', null, {star_profiles, upgrade_costs_complete: false}),
  ]);
  // One provider omitted costs, so this is not a two-schedule disagreement.
  // The profile itself is incomplete and must not be completed with implicit zeros.
  const profileOnly = {
    ...merged,
    raw: {
      ...merged.raw,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      conflicts: [],
    },
  };
  assert.equal(compatiblePackageParts(profileOnly, 5, 'all_installed'), null);
});

test('agreeing epic credits are priced when regular credits conflict', () => {
  const merged = mergedAgreeingCosts();
  const parts = {
    top_speed: {stage: null, common: null, rare: null, epic: 3},
    acceleration: {stage: null, common: null, rare: null, epic: 0},
    handling: {stage: null, common: null, rare: null, epic: 2},
    nitro: {stage: null, common: null, rare: null, epic: 2},
  };
  const eip = customBuildEipRemaining(parts, merged, {ownedStars: 5});
  assert.equal(eip.missing, 5);
  assert.equal(eip.credits, 500_000);
  assert.equal(eip.complete, true);
  const remaining = customBuildRemaining(parts, merged, {target: 'current_stars', ownedStars: 5});
  assert.equal(remaining.complete, false);
  assert.equal(remaining.credits, null);
  assert.equal(remaining.eip.credits, 500_000);
});

test('disagreeing epic credits stay unpriced while the missing EIP count remains', () => {
  const [merged] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000})),
    provider('a9garage', costRows({stageCredits: 1000, epicCredits: 180_000})),
  ]);
  const parts = {
    top_speed: {stage: 4, common: 4, rare: 2, epic: 3},
    acceleration: {stage: 4, common: 4, rare: 2, epic: 0},
    handling: {stage: 4, common: 4, rare: 2, epic: 2},
    nitro: {stage: 4, common: 4, rare: 2, epic: 2},
  };
  const eip = customBuildEipRemaining(parts, merged, {ownedStars: 5});
  assert.equal(eip.missing, 5);
  assert.equal(eip.credits, null);
  assert.equal(eip.complete, false);
});

test('stock_stats calculation_blocked does not withhold an unconflicted package rank', () => {
  const [merged] = mergeReferences([
    provider('asec', costRows({stageCredits: 1000, epicCredits: 100_000})),
    provider('a9garage', costRows({stageCredits: 2500, epicCredits: 100_000})),
  ]);
  merged.raw.calculation_blocked = true;
  merged.raw.conflicts = [
    ...merged.raw.conflicts,
    {path: 'stock_stats.rank', alternatives: []},
  ];
  const filled = compatiblePackageParts(merged, 5, 'all_installed');
  assert.ok(filled?.parts);
  const rank = calculateReferenceRank({
    reference: merged,
    ownedStars: 6,
    packageStars: 5,
    installed: installedFromParts(filled.parts),
  });
  assert.equal(merged.raw.calculation_blocked, true);
  assert.equal(rank.status, 'calculated');
  assert.equal(rank.predicted_rank, PACKAGE_RANK);
  assert.notEqual(rank.predicted_rank, 1600);
  assert.equal(rank.rank_validated, false);
});
