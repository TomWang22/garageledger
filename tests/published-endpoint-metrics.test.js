/**
 * Priority B: published stock / complete package / gold-max endpoints resolve
 * without rk/pr. calculation_blocked withholds only conflicted metrics and
 * invented paths. Provider alternatives are surfaced, never silently combined.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReferenceRank,
  installedFromParts,
  rankTablesFromReference,
} from '../src/reference-rank.js';
import {resolveInstalledBuild} from '../src/installed-build.js';
import {clearSavedBuildResolutionCache, resolveSavedBuild} from '../src/saved-build-resolution.js';
import {resolveGarageRank} from '../src/collection-rank.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {buildPerformanceRows} from '../src/custom-build-view.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {goldMaxConfigurationEligibility, GOLD_MAX_BULK_DEFERRED_IDS} from '../src/gold-max-config.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function zeros() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 0, common: 0, rare: 0, epic: 0,
  }]));
}

function packageParts(star, epic) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: star,
    common: star,
    rare: star,
    epic,
  }]));
}

function profile(star, stats, epic = 0) {
  return {
    stage: star,
    common: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, star])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, epic])),
    stats,
  };
}

function moslerReference() {
  const stock = {
    rank: 3944,
    top_speed_mph: 305.09325538853096,
    acceleration: 78.4,
    handling: 39.41,
    nitro: 27.64,
  };
  const star = (n, rank) => profile(n, {
    rank,
    top_speed_mph: 300 + n,
    acceleration: 80,
    handling: 40,
    nitro: 30,
  });
  const star_profiles = {
    1: star(1, 4103),
    2: star(2, 4292),
    3: star(3, 4492),
    4: star(4, 4701),
    5: star(5, 4948),
    6: profile(6, {
      rank: 5169, top_speed_mph: 314.85, acceleration: 83.27, handling: 49.79, nitro: 44.54,
    }, 4),
  };
  return {
    car_id: 'mosler-super-gt',
    max_stars: 6,
    stock_stats: stock,
    max_stats: star_profiles[6].stats,
    star_profiles,
    raw: {
      calculation_blocked: true,
      stock_stats: stock,
      max_stats: star_profiles[6].stats,
      star_profiles,
      conflicts: [{
        path: 'star_profiles.1.stats.acceleration',
        alternatives: [
          {source: 'asec:asec:live', value: 79.04},
          {source: 'a9garage-details:a9garage-details:v1', value: 79.4},
        ],
      }],
    },
  };
}

function ferrariReference() {
  const stock = {
    rank: 2265,
    top_speed_mph: 211.266,
    acceleration: 73.9,
    handling: null,
    nitro: null,
  };
  const star_profiles = {
    1: profile(1, {rank: null, top_speed_mph: 212, acceleration: 74, handling: null, nitro: null}),
  };
  return {
    car_id: 'ferrari-12-cilindri',
    max_stars: 6,
    stock_stats: stock,
    max_stats: {rank: 4294, top_speed_mph: 218.29, acceleration: 85.29, handling: null, nitro: null},
    star_profiles,
    raw: {
      calculation_blocked: true,
      stock_stats: stock,
      max_stats: {rank: 4294, top_speed_mph: 218.29, acceleration: 85.29, handling: null, nitro: null},
      star_profiles,
      conflicts: [
        {
          path: 'stock_stats.handling',
          alternatives: [
            {source: 'asec:asec:live', value: 48.14},
            {source: 'a9garage-details:a9garage-details:v1', value: 55.63},
          ],
        },
        {
          path: 'stock_stats.nitro',
          alternatives: [
            {source: 'asec:asec:live', value: 51.63},
            {source: 'a9garage-details:a9garage-details:v1', value: 47.64},
          ],
        },
      ],
    },
  };
}

test('Mosler stock rank resolves from the published stock endpoint without rk', () => {
  const ref = moslerReference();
  const parts = zeros();
  const built = resolveInstalledBuild({
    raw: {carId: 'mosler-super-gt', star: 3, upgStar: 0},
    parts,
  }, ref);
  assert.equal(built.kind, 'stock');
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 3,
    packageStars: null,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3944);
  assert.equal(out.rank_validated, false);
  assert.equal(out.provenance.model, 'published_stock_endpoint');
  assert.equal(ref.raw.calculation_blocked, true);
  assert.equal(out.reasons.includes('calculation_blocked'), false);
  assert.equal(out.reasons.includes('missing_rk'), false);
});

test('Mosler stock rank reaches saved-build resolution and garage rank', () => {
  clearSavedBuildResolutionCache();
  const ref = moslerReference();
  const car = {
    raw: {carId: 'mosler-super-gt', star: 3, upgStar: 0, evo: false, oc: false},
    parts: zeros(),
    revision: 1,
  };
  const saved = resolveSavedBuild(car, {'mosler-super-gt': ref});
  assert.equal(saved.rank?.value, 3944);
  assert.equal(saved.rank?.rankValidated, false);
  assert.equal(saved.metrics.top_speed_mph.value, ref.stock_stats.top_speed_mph);
  assert.equal(saved.metrics.acceleration.value, 78.4);
  const garage = resolveGarageRank(car, {
    catalog: {'mosler-super-gt': ref},
    displayMode: 'Calculated',
  });
  assert.equal(garage.rank, 3944);
  assert.notEqual(garage.source, 'unknown');
});

test('source_conflict withholds additive rank and still publishes an unconflicted stock rank', () => {
  const ref = moslerReference();
  ref.car_id = 'lamborghini-aventador-svj-roadster';
  ref.raw.source_conflict = true;
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    packageStars: null,
    installed: installedFromParts(zeros()),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3944);
  assert.equal(out.provenance.model, 'published_stock_endpoint');
  assert.equal(out.reasons.includes('source_conflict'), false);

  const partial = calculateReferenceRank({
    reference: ref,
    ownedStars: 6,
    installed: installedFromParts(Object.fromEntries(METRICS.map((metric) => [metric, {
      stage: 1, common: 0, rare: 0, epic: 0,
    }]))),
  });
  assert.equal(partial.status, 'withheld');
  assert.equal(partial.predicted_rank, null);
  assert.equal(partial.reasons.includes('source_conflict'), true);
});

test('Ferrari stock publishes agreeing metrics and withholds only conflicted ones', () => {
  clearSavedBuildResolutionCache();
  const ref = ferrariReference();
  const car = {
    raw: {carId: 'ferrari-12-cilindri', star: 1, upgStar: 0},
    parts: zeros(),
    revision: 1,
  };
  const saved = resolveSavedBuild(car, {'ferrari-12-cilindri': ref});
  assert.equal(saved.rank?.value, 2265);
  assert.equal(saved.metrics.top_speed_mph.value, 211.266);
  assert.equal(saved.metrics.acceleration.value, 73.9);
  assert.equal(saved.metrics.handling.value, null);
  assert.equal(saved.metrics.nitro.value, null);
  assert.equal(saved.providerSelection?.required, true);
  assert.deepEqual(saved.providerSelection.metrics.sort(), ['handling', 'nitro']);
  const asec = saved.providerSelection.choices.find((choice) => choice.provider === 'asec');
  const a9 = saved.providerSelection.choices.find((choice) => choice.provider === 'a9garage');
  assert.equal(asec.values.handling, 48.14);
  assert.equal(a9.values.nitro, 47.64);
  assert.equal(saved.metrics.handling.value, null, 'disagreement is not silently combined');
});

test('explicit provider selection fills only the conflicted Ferrari metrics', () => {
  clearSavedBuildResolutionCache();
  const ref = ferrariReference();
  const car = {
    raw: {
      carId: 'ferrari-12-cilindri',
      star: 1,
      upgStar: 0,
      compatible_endpoint_provider: 'asec',
    },
    parts: zeros(),
    revision: 1,
  };
  const saved = resolveSavedBuild(car, {'ferrari-12-cilindri': ref});
  assert.equal(saved.rank?.value, 2265);
  assert.equal(saved.metrics.acceleration.value, 73.9);
  assert.equal(saved.metrics.handling.value, 48.14);
  assert.equal(saved.metrics.nitro.value, 51.63);
  assert.equal(saved.metrics.top_speed_mph.value, 211.266);
});

test('complete gold-max package uses max_stats rank without rk or pr', () => {
  const stats = {
    rank: 3575,
    top_speed_mph: 206.73,
    acceleration: 78.92,
    handling: 70.49,
    nitro: 57.24,
  };
  const star_profiles = {
    5: profile(5, stats, 2),
  };
  const ref = {
    car_id: 'mercedes-benz-clk-gtr',
    max_stars: 5,
    stock_stats: {rank: 2080, top_speed_mph: 198.8, acceleration: 66.7, handling: 42.53, nitro: 32.25},
    max_stats: stats,
    star_profiles,
    raw: {
      calculation_blocked: true,
      stock_stats: {rank: 2080, top_speed_mph: 198.8, acceleration: 66.7, handling: 42.53, nitro: 32.25},
      max_stats: stats,
      star_profiles,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= 5; slot += 1) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 10});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 10});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 10});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: 5, credits: 10});
        rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 10});
        return rows;
      }),
      conflicts: [1, 2, 3, 4].map((star) => ({
        path: `star_profiles.${star}.stats.rank`,
        alternatives: [
          {source: 'asec:asec:live', value: 2000 + star},
          {source: 'a9garage-details:a9garage-details:v1', value: 1900 + star},
        ],
      })),
    },
  };
  const parts = packageParts(5, 2);
  const built = resolveInstalledBuild({
    raw: {carId: 'mercedes-benz-clk-gtr', star: 5, upgStar: 5},
    parts,
  }, ref);
  assert.equal(built.kind, 'package_fill');
  assert.equal(built.installedProfileForCalc, 5);
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 5,
    packageStars: 5,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3575);
  assert.equal(out.rank_validated, false);
  assert.equal(out.provenance.model, 'gold_max_max_stats');
  assert.equal(GOLD_MAX_BULK_DEFERRED_IDS.has('mercedes-benz-clk-gtr'), true);
  const eligibility = goldMaxConfigurationEligibility({
    active: true,
    raw: {carId: 'mercedes-benz-clk-gtr', star: 5, upgStar: 5, locked: false},
    parts,
  }, {'mercedes-benz-clk-gtr': ref});
  assert.equal(eligibility.ok, false);
  assert.ok(eligibility.reasons.includes('deferred_insufficient_evidence_review'));
});

test('empty parts do not invent a CLK package rank from upgStar alone', () => {
  const ref = {
    car_id: 'mercedes-benz-clk-gtr',
    max_stars: 5,
    max_stats: {rank: 3575, top_speed_mph: 206, acceleration: 78, handling: 70, nitro: 57},
    raw: {
      calculation_blocked: true,
      max_stats: {rank: 3575, top_speed_mph: 206, acceleration: 78, handling: 70, nitro: 57},
      star_profiles: {5: profile(5, {rank: 3575, top_speed_mph: 206, acceleration: 78, handling: 70, nitro: 57}, 2)},
    },
  };
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 5,
    packageStars: null,
    installed: installedFromParts({}),
  });
  assert.equal(out.predicted_rank, null);
});

test('disagreeing max_stats and star-profile ranks are withheld, not combined', () => {
  const parts = packageParts(3, 1);
  const ref = {
    car_id: 'endpoint-split',
    max_stars: 3,
    stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 10, handling: 10, nitro: 10},
    max_stats: {rank: 3000, top_speed_mph: 180, acceleration: 40, handling: 30, nitro: 20},
    raw: {
      calculation_blocked: false,
      max_stats: {rank: 3000, top_speed_mph: 180, acceleration: 40, handling: 30, nitro: 20},
      star_profiles: {
        1: profile(1, {rank: 1200, top_speed_mph: 110, acceleration: 12, handling: 12, nitro: 12}, 0),
        2: profile(2, {rank: 2000, top_speed_mph: 140, acceleration: 20, handling: 20, nitro: 20}, 0),
        3: profile(3, {rank: 3100, top_speed_mph: 180, acceleration: 40, handling: 30, nitro: 20}, 1),
      },
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => [
        {metric, kind: 'stage', slot: 1, required_stars: 1, credits: 1},
        {metric, kind: 'stage', slot: 2, required_stars: 2, credits: 1},
        {metric, kind: 'stage', slot: 3, required_stars: 3, credits: 1},
        {metric, kind: 'common', slot: 1, required_stars: 1, credits: 1},
        {metric, kind: 'common', slot: 2, required_stars: 2, credits: 1},
        {metric, kind: 'common', slot: 3, required_stars: 3, credits: 1},
        {metric, kind: 'rare', slot: 1, required_stars: 1, credits: 1},
        {metric, kind: 'rare', slot: 2, required_stars: 2, credits: 1},
        {metric, kind: 'rare', slot: 3, required_stars: 3, credits: 1},
        {metric, kind: 'epic', slot: 1, required_stars: 3, credits: 1},
      ]),
    },
  };
  ref.star_profiles = ref.raw.star_profiles;
  const out = calculateReferenceRank({
    reference: ref,
    ownedStars: 3,
    packageStars: 3,
    installed: installedFromParts(parts),
  });
  assert.equal(out.predicted_rank, null);
  assert.ok(out.reasons.includes('endpoint_disagreement'));
  assert.notEqual(out.predicted_rank, 3000);
  assert.notEqual(out.predicted_rank, 3100);
});

test('calculation_blocked still withholds invented partial-EIP estimates', () => {
  const reference = {
    car_id: 'partial',
    max_stars: 5,
    calculation_blocked: true,
    raw: {calculation_blocked: true},
    star_profiles: {
      5: {stats: {top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 50}},
    },
    no_eip_stats: {top_speed_mph: 180, acceleration: 70, handling: 60, nitro: 40},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
  });
  assert.equal(result.reason, 'calculation_blocked');
  assert.deepEqual(result.attributes, {});
});

test('Gold-max display reads max_stats even when calculation_blocked and owned stars are lower', () => {
  const ref = moslerReference();
  const car = {
    raw: {carId: 'mosler-super-gt', star: 3, upgStar: 0},
    parts: zeros(),
    revision: 1,
  };
  const shown = resolveCollectionStats(car, {
    mode: 'Gold-max',
    catalog: {'mosler-super-gt': ref},
  });
  assert.equal(shown?.stats?.rank ?? null, 5169);
  assert.equal(shown.stats.acceleration, 83.27);
  const stock = resolveCollectionStats(car, {
    mode: 'Stock',
    catalog: {'mosler-super-gt': ref},
  });
  assert.equal(stock.stats.rank, 3944);
});

test('complete blocked package publishes star-profile stats in the editor rows', () => {
  const stats = {rank: 3535, top_speed_mph: 182, acceleration: 52, handling: 42, nitro: 32};
  const limits = Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 2, common: 2, rare: 2, epic: 0,
  }]));
  const draft = {
    profile: 2,
    values: Object.fromEntries(METRICS.map((metric) => [metric, {
      stage: '2', common: '2', rare: '2', epic: '0',
    }])),
  };
  const rows = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 6, upgStar: 2}, parts: packageParts(2, 0), maxStars: 6},
    reference: {
      max_stars: 6,
      raw: {
        calculation_blocked: true,
        conflicts: [{path: 'star_profiles.1.stats.rank', alternatives: []}],
        star_profiles: {2: profile(2, stats, 0)},
      },
    },
    modifiers: {regularsComplete: true},
    installedBuild: {
      kind: 'package_fill',
      owned: 6,
      packageProfile: 2,
      installedProfileForCalc: 2,
    },
  });
  assert.equal(rows.find((row) => row.attribute === 'top_speed').build.state, 'endpoint');
  assert.equal(rows.find((row) => row.attribute === 'top_speed').build.value, 182);
  assert.equal(rows.find((row) => row.attribute === 'nitro').build.value, 32);
});

test('published owned-star full package keeps relative remaining EIP rank at 0', () => {
  // Mirrors PR #81 Devel all-EIP recovery: absolute rank from published endpoint
  // without rk additive path must still expose remaining EIP rank 0.
  const star_profiles = {
    5: profile(5, {
      rank: 5038,
      top_speed_mph: 345.1,
      acceleration: 80.45,
      handling: 54.58,
      nitro: 35.78,
      star: 5,
    }, 2),
    6: profile(6, {
      rank: 6000,
      top_speed_mph: 360,
      acceleration: 85,
      handling: 60,
      nitro: 40,
      star: 6,
    }, 4),
  };
  const rank_effects = Object.fromEntries(METRICS.map((metric) => [metric, {
    common: 5, rare: 7, epic: 7,
  }]));
  const upgrade_costs = METRICS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= 5; slot += 1) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 100});
      rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 100});
      rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 100});
    }
    for (let slot = 1; slot <= 2; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: 100});
    }
    for (let slot = 3; slot <= 4; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: 6, credits: 100});
    }
    return rows;
  });
  const reference = {
    car_id: 'devel-sixteen',
    max_stars: 6,
    stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 10, handling: 10, nitro: 10},
    max_stats: {rank: 6000},
    star_profiles,
    rank_effects,
    upgrade_costs,
    upgrade_costs_complete: true,
    raw: {
      car_id: 'devel-sixteen',
      max_stars: 6,
      stock_stats: {rank: 1000, top_speed_mph: 100, acceleration: 10, handling: 10, nitro: 10},
      max_stats: {rank: 6000},
      star_profiles,
      rank_effects,
      upgrade_costs,
      upgrade_costs_complete: true,
      // No rk — published path only (same class as CI regression).
      calculation_blocked: false,
    },
  };
  const parts = packageParts(5, 2);
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    packageStars: 5,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 5038);
  assert.equal(out.remaining_eip_rank, 0);
  assert.equal(out.relative_eip_available, true);
  assert.ok(out.per_eip);
  assert.equal(out.per_eip.top_speed?.value ?? out.per_eip.top_speed, 7);
  assert.ok(out.installed_rank);
  assert.ok(out.remaining_rank);
  assert.equal(out.remaining_rank.top_speed, 0);
  // epic component is installed EIP contribution (2×7×4 attrs), not remaining.
  assert.equal(out.components?.epic, 56);
});

test('published stock rank survives epic_cap_unknown when rk/pr tables exist', () => {
  // Having additive tables must not withhold a published stock endpoint merely
  // because owned-star epic caps are unknown.
  const star_profiles = {
    5: {
      stage: 5,
      common: Object.fromEntries(METRICS.map((metric) => [metric, 5])),
      rare: Object.fromEntries(METRICS.map((metric) => [metric, 5])),
      // No epic caps → epic_cap_unknown at owned star 5.
      stats: {
        rank: 4000,
        top_speed_mph: 300,
        acceleration: 70,
        handling: 50,
        nitro: 30,
        star: 5,
      },
    },
  };
  const rank_effects = Object.fromEntries(METRICS.map((metric) => [metric, {
    common: 5, rare: 7, epic: 7,
  }]));
  const rank_stages = Array.from({length: 12}, () => [20, 12, 8, 7]);
  const reference = {
    car_id: 'stock-published-with-rk',
    max_stars: 5,
    stock_stats: {
      rank: 3944,
      top_speed_mph: 250,
      acceleration: 60,
      handling: 40,
      nitro: 20,
    },
    max_stats: {rank: 5000},
    star_profiles,
    rank_effects,
    rank_stages,
    upgrade_costs: [],
    upgrade_costs_complete: false,
    raw: {
      car_id: 'stock-published-with-rk',
      max_stars: 5,
      stock_stats: {
        rank: 3944,
        top_speed_mph: 250,
        acceleration: 60,
        handling: 40,
        nitro: 20,
      },
      max_stats: {rank: 5000},
      star_profiles,
      rank_effects,
      rank_stages,
      upgrade_costs: [],
      upgrade_costs_complete: false,
      calculation_blocked: false,
    },
  };
  const parts = Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 0, common: 0, rare: 0, epic: 0,
  }]));
  const tables = rankTablesFromReference(reference);
  assert.ok(tables.rk, 'fixture must expose rk so the additive path is tempting');
  assert.ok(tables.pr, 'fixture must expose pr so the additive path is tempting');
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    packageStars: 0,
    installed: installedFromParts(parts),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3944);
  assert.equal(out.provenance?.model, 'published_stock_endpoint');
});
