/**
 * Slice D — shared performance progress (bars / remaining / completion).
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  resolveConfigurationCompletion,
  resolveMetricProgress,
  resolvePerformanceProgress,
} from '../src/performance-progress.js';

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
  assert.equal(plan.metrics.top_speed_mph.fillRatio, null);
  assert.equal(plan.metrics.top_speed_mph.remaining, null);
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
