/**
 * Slice 1b: absolute configured rank from an explicitly complete installed
 * package endpoint. Missing rk must not block a published profile rank.
 * Owned-star / ultimate targets stay distinct from the installed package.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateReferenceRank, installedFromParts, packageStarsForRank} from '../src/reference-rank.js';
import {resolveInstalledBuild} from '../src/installed-build.js';
import {clearSavedBuildResolutionCache, resolveSavedBuild} from '../src/saved-build-resolution.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const PACKAGE_RANK = 3535;
const GOLD_RANK = 5000;

function profile(star, rank) {
  return {
    stage: star,
    common: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, 0])),
    stats: {
      rank,
      top_speed_mph: 180 + star,
      acceleration: 50 + star,
      handling: 40 + star,
      nitro: 30 + star,
    },
  };
}

function reference() {
  const star_profiles = {
    1: profile(1, 1200),
    2: profile(2, PACKAGE_RANK),
    3: profile(3, 2000),
    4: profile(4, 3000),
    5: profile(5, 4000),
    6: profile(6, GOLD_RANK),
  };
  star_profiles[6].stats.rank = GOLD_RANK;
  const rank_effects = Object.fromEntries(METRICS.map((metric) => [metric, {
    common: 3,
    rare: 5,
    epic: 7,
  }]));
  const upgrade_costs = METRICS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= 6; slot += 1) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
      rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 2000});
      rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 3000});
    }
    return rows;
  });
  return {
    car_id: 'noble-m600-speedster',
    max_stars: 6,
    stock_stats: {rank: 900, top_speed_mph: 170, acceleration: 40, handling: 30, nitro: 20},
    max_stats: {rank: GOLD_RANK},
    star_profiles,
    rank_effects,
    upgrade_costs,
    upgrade_costs_complete: true,
    raw: {
      car_id: 'noble-m600-speedster',
      max_stars: 6,
      stock_stats: {rank: 900, top_speed_mph: 170, acceleration: 40, handling: 30, nitro: 20},
      max_stats: {rank: GOLD_RANK},
      star_profiles,
      rank_effects,
      upgrade_costs,
      upgrade_costs_complete: true,
      calculation_blocked: false,
    },
  };
}

function packageParts(star) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: star,
    common: star,
    rare: star,
    epic: 0,
  }]));
}

function car({star, upgStar, parts}) {
  return {raw: {carId: 'noble-m600-speedster', star, upgStar}, parts};
}

test('saved-build resolution uses the installed package endpoint, not owned stars', () => {
  clearSavedBuildResolutionCache();
  const ref = reference();
  const parts = packageParts(2);
  const result = resolveSavedBuild({
    raw: {carId: 'noble-m600-speedster', star: 6, upgStar: 2},
    parts,
  }, {'noble-m600-speedster': ref});
  assert.equal(result.rank?.value, PACKAGE_RANK);
  assert.equal(result.rank?.rankValidated, false);
  assert.equal(result.installedBuild?.owned, 6);
  assert.equal(result.installedBuild?.installedProfileForCalc, 2);
  assert.equal(packageStarsForRank(result.installedBuild), 2);
  assert.notEqual(result.installedBuild?.targets?.currentOwnedStarFull?.stats?.rank, PACKAGE_RANK);
});

test('6★ owned / complete 2★ package uses published 2★ rank without rk', () => {
  const ref = reference();
  const parts = packageParts(2);
  const built = resolveInstalledBuild(car({star: 6, upgStar: 2, parts}), ref);
  assert.equal(built.kind, 'package_fill');
  assert.equal(built.installedProfileForCalc, 2);
  assert.equal(built.owned, 6);
  assert.equal(built.targets.currentOwnedStarFull.stats.rank, GOLD_RANK);
  assert.equal(built.targets.installedPackageFull.stats.rank, PACKAGE_RANK);
  assert.notEqual(built.targets.currentOwnedStarFull.stats.rank, PACKAGE_RANK);

  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: built.owned,
    packageStars: built.installedProfileForCalc,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, PACKAGE_RANK);
  assert.equal(out.target_rank, GOLD_RANK);
  assert.notEqual(out.predicted_rank, out.target_rank);
  assert.equal(out.provenance.model, 'installed_package_endpoint');
  assert.equal(out.rank_validated, false);
  assert.equal(out.reasons.includes('missing_rk'), false);
});

test('2★ owned / complete 2★ package uses the same published endpoint', () => {
  const ref = reference();
  const parts = packageParts(2);
  const built = resolveInstalledBuild(car({star: 2, upgStar: 2, parts}), ref);
  assert.equal(built.kind, 'package_fill');
  assert.equal(built.installedProfileForCalc, 2);
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 2,
    packageStars: 2,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, PACKAGE_RANK);
  assert.equal(out.target_rank, GOLD_RANK);
  assert.equal(out.provenance.model, 'installed_package_endpoint');
});

test('owned-star call without package endpoint does not borrow a lower profile rank', () => {
  const ref = reference();
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    installed: installedFromParts(packageParts(2)),
  });
  assert.equal(out.predicted_rank, null);
  assert.notEqual(out.predicted_rank, PACKAGE_RANK);
});

test('historical upgStar without explicit parts does not become a package endpoint', () => {
  const ref = reference();
  const built = resolveInstalledBuild(car({star: 6, upgStar: 2, parts: {}}), ref);
  assert.equal(built.kind, 'historical_package_unknown_parts');
  assert.equal(built.installedProfileForCalc, null);
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: built.owned,
    packageStars: built.installedProfileForCalc,
    installed: installedFromParts({}),
  });
  assert.equal(out.predicted_rank, null);
  assert.notEqual(out.predicted_rank, PACKAGE_RANK);
});

test('unconflicted package rank still publishes when calculation_blocked is set by another leaf', () => {
  const ref = reference();
  ref.raw.calculation_blocked = true;
  ref.raw.conflicts = [{
    path: 'star_profiles.1.stats.acceleration',
    alternatives: [
      {source: 'asec:asec:1', value: 1},
      {source: 'a9garage:a9:1', value: 2},
    ],
  }];
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    packageStars: 2,
    installed: installedFromParts(packageParts(2)),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, PACKAGE_RANK);
  assert.equal(out.rank_validated, false);
  assert.equal(ref.raw.calculation_blocked, true);
  assert.equal(out.reasons.includes('calculation_blocked'), false);
});

test('a conflict on the installed package rank withholds that rank only', () => {
  const ref = reference();
  ref.raw.calculation_blocked = true;
  ref.raw.conflicts = [{
    path: 'star_profiles.2.stats.rank',
    alternatives: [
      {source: 'asec:asec:1', value: 3500},
      {source: 'a9garage:a9:1', value: 3600},
    ],
  }];
  ref.star_profiles[2].stats.rank = null;
  ref.raw.star_profiles[2].stats.rank = null;
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    packageStars: 2,
    installed: installedFromParts(packageParts(2)),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.ok(out.reasons.includes('published_metric_conflict'));
  assert.equal(out.providerSelection?.required, true);
});

test('package endpoint is not used when the profile has no published rank', () => {
  const ref = reference();
  delete ref.star_profiles[2].stats.rank;
  delete ref.raw.star_profiles[2].stats.rank;
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    packageStars: 2,
    installed: installedFromParts(packageParts(2)),
  });
  assert.equal(out.predicted_rank, null);
});

test('complete package endpoint rank resolves without rk or pr tables', () => {
  const ref = reference();
  delete ref.rank_effects;
  delete ref.raw.rank_effects;
  delete ref.rank_stages;
  delete ref.raw.rank_stages;
  delete ref.rank_reference;
  delete ref.raw.rank_reference;
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    packageStars: 2,
    installed: installedFromParts(packageParts(2)),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, PACKAGE_RANK);
  assert.equal(out.provenance.model, 'installed_package_endpoint');
  assert.equal(out.rank_validated, false);
});
