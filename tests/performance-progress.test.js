/**
 * Slice D — shared performance progress (bars / remaining / completion).
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  ownedStarTargetStats,
  resolveConfigurationCompletion,
  resolveMetricProgress,
  resolvePerformanceProgress,
} from '../src/performance-progress.js';

/** Ferrari 12 Cilindri–class: owned 1★ stock; 1★ full package conflicts on rank/handling/nitro. */
function conflictedOwnedStarReference() {
  const star1 = {
    rank: null,
    top_speed_mph: 212.3,
    acceleration: 75.16,
    handling: null,
    nitro: null,
  };
  return {
    max_stars: 6,
    stock_stats: {
      rank: 2265,
      top_speed_mph: 211.3,
      acceleration: 73.9,
      handling: null,
      nitro: null,
    },
    star_profiles: {1: {stats: star1}},
    raw: {
      max_stars: 6,
      calculation_blocked: true,
      stock_stats: {
        rank: 2265,
        top_speed_mph: 211.3,
        acceleration: 73.9,
        handling: null,
        nitro: null,
      },
      star_profiles: {1: {stats: star1}},
      conflicts: [
        {
          path: 'star_profiles.1.stats.rank',
          alternatives: [
            {source: 'a9garage-details:a9garage-details:v1', value: 2517},
            {source: 'asec:asec:live', value: 2515},
          ],
        },
        {
          path: 'star_profiles.1.stats.handling',
          alternatives: [
            {source: 'a9garage-details:a9garage-details:v1', value: 57.33},
            {source: 'asec:asec:live', value: 50.59},
          ],
        },
        {
          path: 'star_profiles.1.stats.nitro',
          alternatives: [
            {source: 'a9garage-details:a9garage-details:v1', value: 51.25},
            {source: 'asec:asec:live', value: 54.75},
          ],
        },
      ],
    },
  };
}

test('owned-star targets honor selectedProvider for conflicted published 1★ ranks', () => {
  const reference = conflictedOwnedStarReference();
  const installed = {
    kind: 'stock',
    owned: 1,
    installedProfileForCalc: 0,
    targets: {
      currentOwnedStarFull: {stats: reference.raw.star_profiles[1].stats},
    },
  };
  assert.equal(ownedStarTargetStats(installed)?.rank, null);
  assert.equal(ownedStarTargetStats(installed, {reference, selectedProvider: null})?.rank, null);
  assert.equal(ownedStarTargetStats(installed, {reference, selectedProvider: 'a9garage'})?.rank, 2517);
  assert.equal(ownedStarTargetStats(installed, {reference, selectedProvider: 'a9garage'})?.handling, 57.33);
  assert.equal(ownedStarTargetStats(installed, {reference, selectedProvider: 'asec'})?.rank, 2515);
  assert.equal(ownedStarTargetStats(installed, {reference, selectedProvider: 'asec'})?.nitro, 54.75);
  // Never substitute ultimate 6★ gold-max.
  assert.notEqual(ownedStarTargetStats(installed, {reference, selectedProvider: 'a9garage'})?.rank, 4294);
});

test('resolvePerformanceProgress fills Full 1★ rank when workspace prefers A9Garage', () => {
  const reference = conflictedOwnedStarReference();
  const car = {
    raw: {carId: 'ferrari-12-cilindri', star: 1, upgStar: 0},
    parts: {
      top_speed: {stage: 0, common: 0, rare: 0, epic: 0},
      acceleration: {stage: 0, common: 0, rare: 0, epic: 0},
      handling: {stage: 0, common: 0, rare: 0, epic: 0},
      nitro: {stage: 0, common: 0, rare: 0, epic: 0},
    },
  };
  const withheld = resolvePerformanceProgress({
    resolution: {
      stats: {rank: 2265, top_speed_mph: 211.3, acceleration: 73.9, handling: null, nitro: null},
      source: 'saved_build_calculated',
      providerSelection: {required: true, metrics: ['handling', 'nitro']},
    },
    car,
    reference,
    garageRank: {rank: 2265, label: 'Calculated'},
    workspaceEndpointPref: null,
  });
  assert.equal(withheld.metrics.rank.target, null);
  assert.equal(withheld.providerSelection?.required, true);

  const preferred = resolvePerformanceProgress({
    resolution: {
      stats: {rank: 2265, top_speed_mph: 211.3, acceleration: 73.9, handling: 55.63, nitro: 47.64},
      source: 'saved_build_calculated',
    },
    car,
    reference,
    garageRank: {rank: 2265, label: 'Calculated'},
    workspaceEndpointPref: 'a9garage',
  });
  assert.equal(preferred.metrics.rank.target, 2517);
  assert.equal(preferred.metrics.handling.target, 57.33);
  assert.equal(preferred.metrics.nitro.target, 51.25);
  assert.equal(preferred.providerSelection?.required, false);
});

test('fully upgraded at 2★ (max 6) is current-star complete, not gold-max', () => {
  const completion = resolveConfigurationCompletion({
    kind: 'package_fill',
    owned: 2,
    installedProfileForCalc: 2,
  }, {maxStars: 6});
  assert.equal(completion.kind, 'fully_upgraded_current');
  assert.match(completion.label, /current stars/i);
  assert.notEqual(completion.kind, 'gold_max');
});

test('gold-max only when owned === max and package fill at owned', () => {
  const completion = resolveConfigurationCompletion({
    kind: 'package_fill',
    owned: 6,
    installedProfileForCalc: 6,
  }, {maxStars: 6});
  assert.equal(completion.kind, 'gold_max');
});

test('FXX-style 5 owned / 4 installed is upgraded through 4★', () => {
  const completion = resolveConfigurationCompletion({
    kind: 'package_fill',
    owned: 5,
    installedProfileForCalc: 4,
  }, {maxStars: 6});
  assert.equal(completion.kind, 'upgraded_through');
  assert.equal(completion.packageStars, 4);
});

test('metric equality alone does not imply configuration completion', () => {
  const row = resolveMetricProgress('acceleration', {
    current: 80.0,
    target: 80.004, // rounds equal via formatStatDelta
  });
  // Remaining may round to neutral while config is still incomplete elsewhere.
  assert.ok(row.metricEqual || row.state === 'at_target' || row.state === 'progress');
  const completion = resolveConfigurationCompletion({
    kind: 'regulars_complete_custom_eip',
    owned: 5,
    installedProfileForCalc: 'custom',
  }, {maxStars: 6});
  assert.equal(completion.kind, 'custom');
});

test('over-target preserves current and does not invent positive remaining', () => {
  const row = resolveMetricProgress('nitro', {current: 60, target: 50});
  assert.equal(row.overTarget, true);
  assert.ok(row.remaining < 0);
  assert.equal(row.remainingRatio, 0);
  assert.equal(row.fillRatio, 1);
});

test('unavailable target yields no fabricated fill ratios', () => {
  const row = resolveMetricProgress('handling', {current: 40, target: null});
  assert.equal(row.state, 'target_unavailable');
  assert.equal(row.fillRatio, null);
  assert.equal(row.remaining, null);
});

test('resolvePerformanceProgress uses currentOwnedStarFull not ultimateMax', () => {
  const plan = resolvePerformanceProgress({
    resolution: {
      stats: {
        rank: 2000,
        top_speed_mph: 200,
        acceleration: 70,
        handling: 50,
        nitro: 40,
      },
      source: 'saved_build_calculated',
      metricBases: {
        top_speed_mph: 'saved_build_calculated',
        acceleration: 'saved_build_calculated',
        handling: 'saved_build_calculated',
        nitro: 'saved_build_calculated',
        rank: 'saved_build_calculated',
      },
      savedBuild: {
        remaining: {complete: false},
        installedBuild: {
          kind: 'package_fill',
          owned: 5,
          packageProfile: 4,
          installedProfileForCalc: 4,
          targets: {
            currentOwnedStarFull: {
              stats: {
                rank: 3000,
                top_speed_mph: 220,
                acceleration: 80,
                handling: 60,
                nitro: 50,
              },
            },
            ultimateMax: {
              stats: {
                rank: 4000,
                top_speed_mph: 250,
                acceleration: 90,
                handling: 70,
                nitro: 60,
              },
            },
          },
        },
      },
    },
  });
  assert.equal(plan.metrics.top_speed_mph.target, 220);
  assert.notEqual(plan.metrics.top_speed_mph.target, 250);
  assert.equal(plan.completion.kind, 'upgraded_through');
  assert.equal(plan.ultimateMaxAvailable, true);
  assert.equal(plan.sharedProvenance, 'Calculated');
});

test('EVO Tuned completion overrides package labels', () => {
  const completion = resolveConfigurationCompletion({
    kind: 'package_fill',
    owned: 6,
    installedProfileForCalc: 6,
  }, {evoActive: true, maxStars: 6});
  assert.equal(completion.kind, 'evo_tuned');
});

test('historical unknown parts do not fabricate bar fill ratios', () => {
  const plan = resolvePerformanceProgress({
    resolution: {
      stats: {rank: 1000, top_speed_mph: 180, acceleration: 50, handling: 40, nitro: 30},
      source: 'tracker',
      metricBases: {
        top_speed_mph: 'tracker',
        acceleration: 'tracker',
        handling: 'tracker',
        nitro: 'tracker',
        rank: 'tracker',
      },
      savedBuild: {
        installedBuild: {
          kind: 'historical_package_unknown_parts',
          owned: 5,
          packageProfile: 4,
          installedProfileForCalc: null,
          targets: {
            currentOwnedStarFull: {
              stats: {rank: 3000, top_speed_mph: 220, acceleration: 80, handling: 60, nitro: 50},
            },
          },
        },
      },
    },
    car: {raw: {star: 5, upgStar: 4}, parts: {}},
    reference: {
      max_stars: 6,
      raw: {
        star_profiles: {
          5: {stats: {rank: 3000, top_speed_mph: 220, acceleration: 80, handling: 60, nitro: 50}},
        },
      },
    },
  });
  assert.equal(plan.completion.kind, 'historical');
  assert.equal(plan.metrics.top_speed_mph.target, 220);
  assert.equal(plan.metrics.rank.target, 3000);
  assert.equal(plan.metrics.top_speed_mph.fillRatio, null);
  assert.equal(plan.metrics.top_speed_mph.remaining, null);
  assert.equal(plan.metrics.rank.fillRatio, null);
  assert.equal(plan.metrics.rank.remaining, null);
});

test('Manual provenance is preserved per metric', () => {
  const plan = resolvePerformanceProgress({
    resolution: {
      stats: {rank: 1000, top_speed_mph: 180, acceleration: 50, handling: 40, nitro: 30},
      source: 'manual',
      metricBases: {
        top_speed_mph: 'manual_performance',
        acceleration: 'manual_performance',
        handling: 'manual_performance',
        nitro: 'manual_performance',
        rank: 'manual_performance',
      },
      savedBuild: {
        installedBuild: {
          kind: 'unknown',
          owned: 3,
          targets: {
            currentOwnedStarFull: {
              stats: {rank: 1100, top_speed_mph: 190, acceleration: 55, handling: 45, nitro: 35},
            },
          },
        },
      },
    },
    garageRank: {rank: 1000, label: 'Manual', source: 'manual'},
  });
  assert.equal(plan.metrics.top_speed_mph.provenance, 'Manual');
  assert.equal(plan.metrics.rank.provenance, 'Manual');
});
