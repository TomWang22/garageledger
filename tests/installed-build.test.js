/**
 * Slice C — shared installed-package resolver + metric-scoped stock reader.
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  readCompatibleStockStats,
  resolveInstalledBuild,
} from '../src/installed-build.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function fill(n, epic = 0) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: n, common: n, rare: n, epic,
  }]));
}

function profile(n, {epic = 0, stats} = {}) {
  return {
    stage: n,
    common: Object.fromEntries(METRICS.map((m) => [m, n])),
    rare: Object.fromEntries(METRICS.map((m) => [m, n])),
    epic: Object.fromEntries(METRICS.map((m) => [m, epic])),
    stats: stats || {rank: 1000 + n * 100, top_speed_mph: 180 + n, acceleration: 50 + n, handling: 40 + n, nitro: 30 + n},
  };
}

function reference({maxStars = 6, stock, profiles = {}, conflicts = []} = {}) {
  const star_profiles = {};
  for (let n = 1; n <= maxStars; n++) {
    star_profiles[n] = profiles[n] || profile(n);
  }
  return {
    car_id: 'fixture',
    max_stars: maxStars,
    stock_stats: stock || {rank: 900, top_speed_mph: 170, acceleration: 40, handling: 30, nitro: 20},
    max_stats: star_profiles[maxStars].stats,
    raw: {
      calculation_blocked: conflicts.length > 0,
      conflicts,
      star_profiles,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= maxStars; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 100});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 50});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 75});
        }
        return rows;
      }),
    },
  };
}

function car({star, upgStar, parts}) {
  return {
    raw: {carId: 'fixture', star, upgStar},
    parts,
    maxStars: 6,
  };
}

test('FXX K style: 5★ owned / 4★ installed package fill resolves package profile for calc', () => {
  const ref = reference({maxStars: 6});
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: 4,
    parts: fill(4),
  }), ref);
  assert.equal(resolved.owned, 5);
  assert.equal(resolved.packageProfile, 4);
  assert.equal(resolved.kind, 'package_fill');
  assert.equal(resolved.installedProfileForCalc, 4);
  assert.equal(resolved.targets.currentOwnedStarFull?.stats?.rank, ref.raw.star_profiles[5].stats.rank);
  assert.equal(resolved.targets.installedPackageFull?.stats?.rank, ref.raw.star_profiles[4].stats.rank);
  assert.notEqual(resolved.targets.currentOwnedStarFull?.stats?.rank, resolved.targets.installedPackageFull?.stats?.rank);
});

test('Terzo style: 6★ owned / 2★ installed package fill', () => {
  const resolved = resolveInstalledBuild(car({
    star: 6,
    upgStar: 2,
    parts: fill(2),
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'package_fill');
  assert.equal(resolved.installedProfileForCalc, 2);
  assert.equal(resolved.packageProfile, 2);
});

test('fully upgraded at current stars is package_fill at owned', () => {
  const resolved = resolveInstalledBuild(car({
    star: 2,
    upgStar: 2,
    parts: fill(2),
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'package_fill');
  assert.equal(resolved.installedProfileForCalc, 2);
});

test('stock confirmed zeros with upgStar 0 is stock', () => {
  const resolved = resolveInstalledBuild(car({
    star: 2,
    upgStar: 0,
    parts: fill(0),
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'stock');
  assert.equal(resolved.installedProfileForCalc, 0);
});

test('historical package with unknown parts does not invent stages', () => {
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: 4,
    parts: {},
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'historical_package_unknown_parts');
  assert.equal(resolved.installedProfileForCalc, null);
  assert.equal(resolved.packageProfile, 4);
});

test('null upgStar with unknown parts is unknown — not owned fallback', () => {
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: null,
    parts: {},
  }), reference({maxStars: 6}));
  assert.equal(resolved.packageProfile, null);
  assert.equal(resolved.kind, 'unknown');
  assert.equal(resolved.installedProfileForCalc, null);
});

test('regulars complete with custom EIPs is regulars_complete_custom_eip', () => {
  const parts = fill(5);
  parts.top_speed.epic = 1;
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: 5,
    parts,
  }), reference({
    maxStars: 6,
    profiles: {5: profile(5, {epic: 0})},
  }));
  assert.equal(resolved.kind, 'regulars_complete_custom_eip');
  assert.equal(resolved.installedProfileForCalc, 'custom');
  assert.equal(resolved.packageProfile, 5);
});

test('asymmetric custom parts are arbitrary_custom', () => {
  const parts = fill(3);
  parts.handling.stage = 1;
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: 3,
    parts,
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'arbitrary_custom');
  assert.equal(resolved.installedProfileForCalc, 'custom');
});

test('Mosler-style: sole star_profiles.1.stats.acceleration conflict still yields agreeing stock metrics', () => {
  const stock = {rank: 2100, top_speed_mph: 205.4, acceleration: 79.04, handling: 55.1, nitro: 48.2};
  const ref = reference({
    maxStars: 3,
    stock,
    conflicts: [{
      path: 'star_profiles.1.stats.acceleration',
      alternatives: {asec: 79.04, a9garage: 79.40},
    }],
  });
  assert.equal(ref.raw.calculation_blocked, true);
  const read = readCompatibleStockStats(ref, {
    ownedStars: 3,
    packageProfile: 0,
    parts: fill(0),
  });
  assert.equal(read.ok, true);
  assert.deepEqual(read.stats, stock);
  assert.equal(read.provenance.rank, 'stock_stats');
  assert.equal(read.withheld.acceleration, undefined);
  // calculation_blocked metadata preserved on the reference
  assert.equal(ref.raw.calculation_blocked, true);
  assert.equal(ref.raw.conflicts.length, 1);
});

test('12 Cilindri-style: agreeing stock metrics publish; conflicting handling/nitro stay withheld', () => {
  const stock = {
    rank: 3000,
    top_speed_mph: 220,
    acceleration: 80,
    handling: null,
    nitro: null,
  };
  const ref = reference({
    maxStars: 5,
    stock: {rank: 3000, top_speed_mph: 220, acceleration: 80, handling: 60, nitro: 50},
    conflicts: [
      {path: 'stock_stats.handling', alternatives: {asec: 60, a9garage: 61}},
      {path: 'stock_stats.nitro', alternatives: {asec: 50, a9garage: 51}},
      {path: 'star_profiles.1.stats.handling', alternatives: {asec: 1, a9garage: 2}},
    ],
  });
  // Simulate merge nulling disputed stock metrics while leaving agreeing ones numeric.
  ref.stock_stats = stock;
  const read = readCompatibleStockStats(ref, {
    ownedStars: 3,
    packageProfile: 0,
    parts: fill(0),
  });
  assert.equal(read.ok, true);
  assert.equal(read.stats.rank, 3000);
  assert.equal(read.stats.top_speed_mph, 220);
  assert.equal(read.stats.acceleration, 80);
  assert.equal(read.stats.handling, null);
  assert.equal(read.stats.nitro, null);
  assert.deepEqual(read.withheld, {
    handling: 'stock_stats_conflict',
    nitro: 'stock_stats_conflict',
  });
});

test('missing rk must not prevent resolving an otherwise compatible stock endpoint', () => {
  const ref = reference({maxStars: 3});
  delete ref.raw.star_profiles[1].stats.rank;
  const read = readCompatibleStockStats(ref, {
    ownedStars: 3,
    packageProfile: 0,
    parts: fill(0),
  });
  assert.equal(read.ok, true);
  assert.equal(read.stats.rank, ref.stock_stats.rank);
});

test('stock reader refuses when installed parts are not confirmed stock zeros', () => {
  const read = readCompatibleStockStats(reference({maxStars: 3}), {
    ownedStars: 3,
    packageProfile: 0,
    parts: fill(1),
  });
  assert.equal(read.ok, false);
  assert.match(read.reason, /not_stock_parts/);
});

test('Devel-style: 5★ owned / 6★ max, complete regulars, missing EIPs stay custom_eip', () => {
  const parts = fill(5, 0);
  const resolved = resolveInstalledBuild(car({
    star: 5,
    upgStar: 5,
    parts,
  }), reference({
    maxStars: 6,
    profiles: {5: profile(5, {epic: 2})},
  }));
  // Must not promote to package_fill at 6★ via coincidental no_eip match above owned.
  assert.equal(resolved.kind, 'regulars_complete_custom_eip');
  assert.equal(resolved.installedProfileForCalc, 'custom');
  assert.equal(resolved.owned, 5);
  assert.notEqual(resolved.targets.currentOwnedStarFull, resolved.targets.ultimateMax);
});

test('package_fill never resolves above owned stars even if max no_eip matches parts', () => {
  const parts = fill(5, 0);
  const ref = reference({maxStars: 6, profiles: {5: profile(5, {epic: 2}), 6: profile(6, {epic: 0})}});
  // Publish no_eip at max so epicsMatchPackage could otherwise claim n=6.
  ref.no_eip_stats = ref.raw.star_profiles[6].stats;
  ref.raw.no_eip_stats = ref.no_eip_stats;
  const resolved = resolveInstalledBuild(car({star: 5, upgStar: null, parts}), ref);
  assert.notEqual(resolved.installedProfileForCalc, 6);
  assert.ok(
    resolved.kind === 'regulars_complete_custom_eip' || resolved.kind === 'arbitrary_custom'
      || (resolved.kind === 'package_fill' && resolved.installedProfileForCalc <= 5),
    `unexpected ${resolved.kind}@${resolved.installedProfileForCalc}`,
  );
});

test('lower installed regular package must not use owned-star full as calc profile', () => {
  const resolved = resolveInstalledBuild(car({
    star: 6,
    upgStar: 3,
    parts: fill(3),
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'package_fill');
  assert.equal(resolved.installedProfileForCalc, 3);
  assert.notEqual(resolved.installedProfileForCalc, resolved.owned);
  assert.notEqual(
    resolved.targets.installedPackageFull?.stats?.rank,
    resolved.targets.currentOwnedStarFull?.stats?.rank,
  );
});

test('stock 6★ ownership with confirmed zeros stays stock (not owned package)', () => {
  const resolved = resolveInstalledBuild(car({
    star: 6,
    upgStar: 0,
    parts: fill(0),
  }), reference({maxStars: 6}));
  assert.equal(resolved.kind, 'stock');
  assert.equal(resolved.installedProfileForCalc, 0);
  assert.equal(resolved.owned, 6);
});
