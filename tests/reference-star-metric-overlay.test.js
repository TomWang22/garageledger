import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {
  applyStarMetricOverlay,
  VENOM_F5_A9_STAR5_NITRO_OVERLAY,
} from '../src/reference-star-metric-overlay.js';

function epic(n = 2) {
  return {top_speed: n, acceleration: n, handling: n, nitro: n};
}

function providerRow(provider, nitro5) {
  const stats5 = {
    rank: 4889,
    top_speed_mph: 316.83717092181655,
    acceleration: 79.99,
    handling: 47.87,
    nitro: nitro5,
    star: 5,
  };
  const stats6 = {
    rank: 5114,
    top_speed_mph: 318.3284617831861,
    acceleration: 80.66,
    handling: 49.07,
    nitro: 45.61,
    star: 6,
  };
  const noEip = {
    rank: 4894,
    top_speed_mph: 317.0857193987115,
    acceleration: 79.94,
    handling: 47.79,
    nitro: 41.77,
    star: 6,
  };
  const raw = {
    max_stars: 6,
    star_profiles: {
      5: {epic: epic(2), stats: stats5},
      6: {epic: epic(4), stats: stats6},
    },
    no_eip_stats: noEip,
    max_stats: stats6,
    stock_stats: {rank: 3881, nitro: 24.07},
    conflicts: [],
    calculation_blocked: false,
    source_releases: [{provider, release_id: `${provider}:fixture`}],
  };
  return {
    car_id: 'hennessey-venom-f5',
    name: 'Hennessey Venom F5',
    provider,
    release_id: `${provider}:fixture`,
    max_stars: 6,
    max_stats: stats6,
    stock_stats: raw.stock_stats,
    raw,
  };
}

function fixtureState() {
  const a9 = providerRow('a9garage-details', 41.77);
  const asec = providerRow('asec', 41.77);
  return {
    catalog: {
      'hennessey-venom-f5': {
        car_id: 'hennessey-venom-f5',
        provider: 'merged',
        max_stars: 6,
        raw: {
          max_stars: 6,
          star_profiles: a9.raw.star_profiles,
          no_eip_stats: a9.raw.no_eip_stats,
          max_stats: a9.raw.max_stats,
          conflicts: [],
          calculation_blocked: false,
        },
      },
    },
    catalogViews: {
      a9: {'hennessey-venom-f5': a9},
      asec: {'hennessey-venom-f5': asec},
      merged: {'hennessey-venom-f5': {
        car_id: 'hennessey-venom-f5',
        provider: 'merged',
        max_stars: 6,
        raw: {
          max_stars: 6,
          star_profiles: a9.raw.star_profiles,
          no_eip_stats: a9.raw.no_eip_stats,
          max_stats: a9.raw.max_stats,
          conflicts: [],
          calculation_blocked: false,
        },
      }},
    },
  };
}

test('surgical overlay patches A9 only and recomputes merged nitro conflict', () => {
  const before = fixtureState();
  const {state, diff, rollback} = applyStarMetricOverlay(before, {
    ...VENOM_F5_A9_STAR5_NITRO_OVERLAY,
    provenance: {
      observed_at: '2026-12-15T09:40:00Z',
      source_url: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_details.json',
      source_fingerprint: 'test-fingerprint',
      source_format: 'packed_v1',
    },
  });
  assert.equal(diff.a9.before, 41.77);
  assert.equal(diff.a9.after, 41.09);
  assert.equal(diff.asec.after, 41.77);
  assert.equal(diff.merged.after, null);
  assert.equal(diff.merged.calculation_blocked, true);
  assert.equal(diff.merged.conflict_path, 'star_profiles.5.stats.nitro');
  assert.equal(state.catalogViews.a9['hennessey-venom-f5'].raw.star_profiles[5].stats.nitro, 41.09);
  assert.equal(state.catalogViews.asec['hennessey-venom-f5'].raw.star_profiles[5].stats.nitro, 41.77);
  assert.equal(rollback.restoreA9Value, 41.77);

  const a9Est = estimateCustomBuildStats({
    reference: state.catalog['hennessey-venom-f5'],
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: 'a9garage',
  });
  assert.equal(a9Est.ok, true);
  assert.ok(Math.abs(a9Est.attributes.nitro.estimatedStat - 39.17) < 1e-9);

  const withhold = estimateCustomBuildStats({
    reference: state.catalog['hennessey-venom-f5'],
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: null,
  });
  assert.equal(withhold.ok, false);
  assert.equal(withhold.reason, 'calculation_blocked');
});

test('overlay refuses wrong oldValue precondition', () => {
  assert.throws(
    () => applyStarMetricOverlay(fixtureState(), {
      ...VENOM_F5_A9_STAR5_NITRO_OVERLAY,
      oldValue: 40,
    }),
    /precondition failed/,
  );
});
