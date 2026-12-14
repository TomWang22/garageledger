import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GARAGE_RANK_SOURCE_LABELS,
  compareNullableNumber,
  resolveGarageRank,
  resolveGoldMaxReferenceRank,
} from '../src/collection-rank.js';

const RELEASE = 'asec:test';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const fullStats = (rank) => ({
  rank,
  top_speed_mph: 200,
  acceleration: 70,
  handling: 50,
  nitro: 40,
});

function schedule() {
  return METRICS.flatMap((metric) => [
    {metric, kind: 'stage', slot: 1, required_stars: 1},
    {metric, kind: 'stage', slot: 2, required_stars: 2},
  ]);
}

function parts(stage) {
  return Object.fromEntries(METRICS.map((metric) => [
    metric,
    {stage, common: 0, rare: 0, epic: 0},
  ]));
}

function reference() {
  return {
    car_id: 'car-1',
    release_id: RELEASE,
    max_stars: 2,
    stock_stats: fullStats(1000),
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        1: {stats: fullStats(1400), epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        2: {stats: fullStats(2000), epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  };
}

function car({
  manualRank = null,
  status = 'missing',
  current = null,
  candidateRank = null,
  candidateRevision = 1,
  endpoint = 'star_profile_2',
  installedParts = parts(2),
  performanceOnly = false,
} = {}) {
  return {
    raw: {
      carId: 'car-1',
      car: 'Car',
      star: 2,
      upgStar: 2,
      locked: false,
      manualRank,
    },
    revision: 1,
    status,
    current,
    parts: installedParts,
    quickCandidate: candidateRank == null ? null : {
      revision: candidateRevision,
      release: RELEASE,
      profile: endpoint === 'star_profile_1' ? 1 : 2,
      missing: {},
      performanceOnly,
      stats: fullStats(candidateRank),
      provenance: [{method: 'direct_endpoint', endpoint}],
    },
  };
}

const catalog = {'car-1': reference()};

test('complete verified current rank wins over imported and calculated ranks', () => {
  const subject = car({
    manualRank: 1800,
    status: 'verified',
    current: {...fullStats(1900), recorded: '2026-12-11T01:00:00.000Z'},
    candidateRank: 2000,
  });

  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Auto'}), {
    rank: 1900,
    source: 'verified_current',
    label: 'Verified',
  });
});

test('incomplete verified current does not qualify as compatible verified rank', () => {
  const subject = car({
    manualRank: 1800,
    status: 'verified',
    current: {...fullStats(1900), nitro: null},
    candidateRank: 2000,
  });

  // Incomplete verified loses; compatible saved/exact calc outranks stale import (PR #58).
  const rank = resolveGarageRank(subject, {catalog, displayMode: 'Auto'});
  assert.equal(rank.source, 'exact_reference_endpoint');
  assert.equal(rank.rank, 2000);
  assert.equal(subject.raw.manualRank, 1800);
});

test('compatible calculated rank outranks historical imported manualRank', () => {
  const subject = car({manualRank: 1800, candidateRank: 2000});

  const rank = resolveGarageRank(subject, {catalog, displayMode: 'Auto'});
  assert.equal(rank.rank, 2000);
  assert.equal(rank.source, 'exact_reference_endpoint');
  assert.equal(rank.label, 'Exact reference');
  assert.equal(subject.raw.manualRank, 1800);
});

test('supported exact endpoint rank is used for Auto and Calculated; Tracker uses import policy', () => {
  const subject = car({manualRank: 1800, candidateRank: 2000});
  const expectedCalc = {
    rank: 2000,
    source: 'exact_reference_endpoint',
    label: 'Exact reference',
    fromResolution: true,
  };

  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Auto'}), expectedCalc);
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Calculated'}), {
    rank: 2000,
    source: 'saved_build_calculated',
    label: 'Calculated',
    fromResolution: true,
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Stock'}), {
    rank: 1000,
    source: 'stock_reference',
    label: 'Stock reference',
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Gold-max'}), {
    rank: 2000,
    source: 'gold_max_reference',
    label: 'Gold-max reference',
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Tracker'}), {
    rank: 1800,
    source: 'imported_manual_rank',
    label: 'Imported',
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Verified'}), {
    rank: null,
    source: 'unknown',
    label: 'Unknown',
  });
});

test('supported installed-configuration rank is used for Auto and Calculated', () => {
  const ref = reference();
  ref.raw.upgrade_costs.push(
    {metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 2},
    {metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 2},
  );
  ref.raw.star_profiles[2].epic.top_speed = 2;
  ref.raw.epic_effects = {
    top_speed: {stat_gain: 1, rank_gain: 20, stat_validated: true, rank_validated: true},
  };
  const subject = car({candidateRank: 1980});
  subject.parts.top_speed.epic = 1;
  subject.quickCandidate.missing = {top_speed: 1};
  subject.quickCandidate.provenance = [{
    method: 'profile_endpoint_minus_validated_effects',
    endpoint: 'star_profile_2',
  }];

  const expected = {
    rank: 1980,
    source: 'installed_calculation',
    label: 'Installed calc',
    fromResolution: true,
  };
  for (const displayMode of ['Auto', 'Calculated']) {
    assert.deepEqual(resolveGarageRank(subject, {
      catalog: {'car-1': ref},
      displayMode,
    }), expected, displayMode);
  }
  assert.deepEqual(resolveGarageRank(subject, {
    catalog: {'car-1': ref},
    displayMode: 'Stock',
  }), {
    rank: 1000,
    source: 'stock_reference',
    label: 'Stock reference',
  });
  assert.deepEqual(resolveGarageRank(subject, {
    catalog: {'car-1': ref},
    displayMode: 'Gold-max',
  }), {
    rank: 2000,
    source: 'gold_max_reference',
    label: 'Gold-max reference',
  });
});

test('reference estimate is used only when the active display mode exposes it', () => {
  const subject = car({
    candidateRank: 1400,
    endpoint: 'star_profile_1',
    installedParts: {},
  });

  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Calculated'}), {
    rank: 1400,
    source: 'reference_estimate',
    label: 'Estimate',
    fromResolution: true,
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Tracker'}), {
    rank: null,
    source: 'unknown',
    label: 'Unknown',
  });
});

test('stale candidates and non-finite imports do not replace a published installed package', () => {
  const stale = car({manualRank: Number.NaN, candidateRank: 2000, candidateRevision: 0});
  const infinite = car({manualRank: Number.POSITIVE_INFINITY});
  const published = {
    rank: 2000,
    source: 'saved_build_calculated',
    label: 'Calculated',
    fromResolution: true,
  };

  assert.deepEqual(resolveGarageRank(stale, {catalog, displayMode: 'Auto'}), published);
  assert.deepEqual(resolveGarageRank(infinite, {catalog, displayMode: 'Auto'}), published);
  assert.notEqual(resolveGarageRank(stale, {catalog, displayMode: 'Auto'}).rank, Number.NaN);
});

test('gold-max reference column stays on Gold-max mode while Auto uses the installed package', () => {
  const subject = car();

  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Auto'}), {
    rank: 2000,
    source: 'saved_build_calculated',
    label: 'Calculated',
    fromResolution: true,
  });
  assert.deepEqual(resolveGarageRank(subject, {catalog, displayMode: 'Gold-max'}), {
    rank: 2000,
    source: 'gold_max_reference',
    label: 'Gold-max reference',
  });
  assert.deepEqual(resolveGoldMaxReferenceRank(subject, {catalog}), {
    rank: 2000,
    source: 'gold_max_reference',
    label: 'Gold-max reference',
  });
});

test('rank source labels remain stable and explicit', () => {
  assert.deepEqual(GARAGE_RANK_SOURCE_LABELS, {
    verified_current: 'Verified',
    manual_performance: 'Manual',
    saved_build_calculated: 'Calculated',
    saved_build_estimated: 'Calculated',
    saved_build_evo_calculated: 'EVO calculated',
    installed_calculation: 'Installed calc',
    exact_reference_endpoint: 'Exact reference',
    reference_estimate: 'Estimate',
    imported_manual_rank: 'Imported',
    stock_reference: 'Stock reference',
    gold_max_reference: 'Gold-max reference',
    unknown: 'Unknown',
  });
});

test('nullable numbers sort missing last in ascending and descending directions', () => {
  const values = [null, 20, Number.NaN, 10, undefined];

  assert.deepEqual([...values].sort((a, b) => compareNullableNumber(a, b, 'asc')), [10, 20, null, Number.NaN, undefined]);
  assert.deepEqual([...values].sort((a, b) => compareNullableNumber(a, b, 'desc')), [20, 10, null, Number.NaN, undefined]);
  assert.equal(compareNullableNumber(null, undefined, 'asc'), 0);
  assert.throws(() => compareNullableNumber(1, 2, 'sideways'), /Unknown sort direction/);
});
