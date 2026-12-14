import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  resolveCollectionStats,
  COLLECTION_DISPLAY_MODES,
  compatibleQuickCandidate,
  releaseCompatible,
} from '../src/collection-display.js';
import {CONFIRMATION_STATUSES} from '../src/confirmation-provenance.js';

const RELEASE = 'asec:test';
const stock = {rank: 1000, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30};
const gold = {rank: 4000, top_speed_mph: 230, acceleration: 90, handling: 70, nitro: 60};
const profile4 = {rank: 2386, top_speed_mph: 191.942, acceleration: 78, handling: 48, nitro: 38};
const calculatedStats = {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40};
const STAT_KEYS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];

const catalog = {
  'car-1': {
    car_id: 'car-1',
    release_id: RELEASE,
    max_stars: 5,
    stock_stats: stock,
    no_eip_stats: gold,
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        4: {stats: profile4, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        5: {stats: gold, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  },
};

/** Stage slot k needs k stars; no common, rare, or epic slots (those are N/A, so installed 0). */
function schedule() {
  return ['top_speed', 'acceleration', 'handling', 'nitro'].flatMap((metric) => [1, 2, 3, 4, 5].map(
    (slot) => ({metric, kind: 'stage', slot, required_stars: slot}),
  ));
}

function stagedParts(stage) {
  return Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((metric) => [
    metric,
    {stage, common: 0, rare: 0, epic: 0},
  ]));
}

function baseCar() {
  return ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
}

function verifiedCar() {
  const state = save(ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }), 'car-1', {
    rank: 2500,
    top_speed_mph: 210,
    acceleration: 75,
    handling: 45,
    nitro: 35,
    stars: 5,
    class: 'B',
  }, true);
  return state.cars[0];
}

function withTracker(car, {revision = car.revision, displayedSpeed = 205} = {}) {
  car.displayCapture = {
    revision,
    captured_at: '2026-01-01T00:00:00.000Z',
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 200, displayed: displayedSpeed, additional: 220, ambiguous: false, extras: []},
        acceleration: {stock: 70, displayed: 72, additional: 80, ambiguous: false, extras: []},
        handling: {stock: 40, displayed: 42, additional: 50, ambiguous: false, extras: []},
        nitro: {stock: 30, displayed: 32, additional: 40, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
  return car;
}

function withCalculated(car, {
  revision = car.revision,
  release = RELEASE,
  stats = calculatedStats,
  performanceOnly = false,
  profile = 5,
  endpoint = null,
} = {}) {
  car.quickCandidate = {
    revision,
    release,
    performanceOnly,
    profile,
    missing: {},
    ...(endpoint ? {provenance: [{method: 'direct_endpoint', endpoint}]} : {}),
    stats: {...stats, leakedTrackerSpeed: 205, leakedVerifiedSpeed: 210},
  };
  return car;
}

function resolve(car, mode, cat = catalog) {
  return resolveCollectionStats(car, {mode, catalog: cat});
}

/** Fully known gold-max package whose candidate is the published 5-star endpoint. */
function exactCar(kind = null) {
  const car = withCalculated(baseCar(), {endpoint: 'star_profile_5'});
  car.parts = stagedParts(5);
  if (kind) car.configurationConfirmation = {kind};
  return car;
}

/** Giulia-style: owned 5, selected profile 4, installed parts unknown, manual rank preserved. */
function giuliaCar() {
  const car = withCalculated(baseCar(), {
    stats: profile4,
    performanceOnly: true,
    profile: 4,
    endpoint: 'star_profile_4',
  });
  car.raw.upgStar = 4;
  car.raw.manualRank = 2844;
  car.parts = {};
  return car;
}

test('collection display modes are Auto Calculated Tracker Verified Stock Gold-max', () => {
  assert.deepEqual(COLLECTION_DISPLAY_MODES, ['Auto', 'Calculated', 'Tracker', 'Verified', 'Stock', 'Gold-max']);
});

test('Auto prefers a package-consistent exact endpoint over aligned tracker', () => {
  const car = withTracker(exactCar());
  car.raw.manualRank = 1111;
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'reference_endpoint');
  assert.equal(result.label, 'Exact reference endpoint');
  assert.equal(result.provenance, 'exact_reference_endpoint_unverified');
  assert.equal(result.evidence.class, 'exact_reference_endpoint');
  assert.equal(result.evidence.installedAuthorized, true);
  assert.equal(result.disclosure, null);
  assert.equal(result.stats.top_speed_mph, 215);
  assert.equal(result.stats.acceleration, 80);
  assert.equal(result.stats.handling, 50);
  assert.equal(result.stats.nitro, 40);
  assert.equal(result.stats.rank, 3000);
  assert.equal(result.incomplete, false);
  assert.equal(result.staleTracker, false);
  assert.equal(result.manualRank, 1111);
  assert.deepEqual(Object.keys(result.stats).sort(), [...STAT_KEYS].sort());
});

test('Auto prefers tracker over an empty-parts reference-profile estimate (Giulia)', () => {
  const car = withTracker(giuliaCar(), {displayedSpeed: 194.8});
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'tracker');
  assert.equal(result.label, 'Tracker');
  assert.equal(result.stats.top_speed_mph, 194.8);
  assert.ok(!Object.values(result.stats).includes(191.942));
  assert.equal(result.manualRank, 2844);
});

test('Auto falls to a reference-profile estimate last and discloses unknown installed configuration', () => {
  const car = giuliaCar();
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'reference_estimate');
  assert.equal(result.label, 'Reference-profile estimate');
  assert.equal(result.disclosure, 'Installed configuration unknown');
  assert.equal(result.provenance, 'reference_profile_estimate_unverified_performance_only_manual_rank_preserved');
  assert.equal(result.evidence.class, 'reference_profile_estimate');
  assert.equal(result.evidence.completeness, 'unknown');
  assert.equal(result.evidence.installedAuthorized, false);
  assert.equal(result.stats.top_speed_mph, 191.942);
  assert.equal(result.stats.rank, null);
  assert.equal(result.manualRank, 2844);
  assert.notEqual(result.label, 'Calculated');
  assert.notEqual(result.label, 'Installed-configuration calculation');

  const partial = giuliaCar();
  partial.parts = stagedParts(4);
  partial.parts.nitro.epic = null;
  assert.equal(resolve(partial, 'Auto').disclosure, 'Installed configuration incomplete');
});

test('explicit Calculated still shows the estimate even when tracker is present', () => {
  const car = withTracker(giuliaCar(), {displayedSpeed: 194.8});
  const result = resolve(car, 'Calculated');
  assert.equal(result.source, 'reference_estimate');
  assert.equal(result.label, 'Reference-profile estimate');
  assert.equal(result.stats.top_speed_mph, 191.942);
  assert.equal(resolve(car, 'Tracker').stats.top_speed_mph, 194.8);
});

test('explicit Calculated shows the published package and labels unsupported candidates without numbers', () => {
  const exact = resolve(withTracker(exactCar()), 'Calculated');
  assert.equal(exact.source, 'saved_build_calculated');
  assert.equal(exact.label, 'Calculated');
  assert.equal(exact.stats.rank, gold.rank);

  const unsupported = exactCar();
  unsupported.parts = stagedParts(3);
  const hidden = resolve(unsupported, 'Calculated');
  assert.equal(hidden.source, 'unavailable');
  assert.equal(hidden.label, 'Unsupported configuration');
  assert.equal(hidden.stats, null);
  assert.ok(hidden.evidence.reasons.includes('package_inconsistent_with_endpoint'));
});

test('Auto never shows an unsupported candidate and falls to tracker', () => {
  const car = withTracker(exactCar());
  car.parts = stagedParts(3);
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'tracker');
  assert.ok(!Object.values(result.stats).includes(215));
});

test('exact endpoint discloses pending, operator, or unconfirmed status without changing evidence', () => {
  const pending = resolve(exactCar('acceptance_tooling_selected_profile_configuration'), 'Auto');
  assert.equal(pending.source, 'reference_endpoint');
  assert.equal(pending.confirmation.status, CONFIRMATION_STATUSES.PENDING);
  assert.equal(pending.confirmation.label, 'Pending confirmation');

  const operator = resolve(exactCar('user_confirmed_selected_profile_configuration'), 'Auto');
  assert.equal(operator.source, 'reference_endpoint');
  assert.equal(operator.confirmation.label, 'Operator confirmed');

  const unconfirmed = resolve(exactCar(), 'Auto');
  assert.equal(unconfirmed.source, 'reference_endpoint');
  assert.equal(unconfirmed.confirmation.label, 'Unconfirmed');
  assert.equal(unconfirmed.provenance, pending.provenance);
});

test('Auto prefers complete verified current over exact endpoint, tracker, and estimate', () => {
  const car = withTracker(exactCar('acceptance_tooling_selected_profile_configuration'));
  car.status = 'verified';
  car.current = {rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35};
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'verified');
  assert.equal(result.label, 'Verified');
  assert.equal(result.stats.top_speed_mph, 210);
  assert.equal(result.incomplete, false);

  const incomplete = structuredClone(car);
  incomplete.current.nitro = null;
  const fallback = resolve(incomplete, 'Auto');
  assert.equal(fallback.source, 'reference_endpoint', 'incomplete verified does not hide a better-than-tracker candidate');

  const stale = structuredClone(car);
  stale.status = 'stale';
  assert.equal(resolve(stale, 'Auto').source, 'reference_endpoint');
});

test('Auto prefers an installed-configuration calculation over exact-endpoint, tracker, and estimate evidence', () => {
  const ref = {
    car_id: 'car-1',
    release_id: RELEASE,
    max_stars: 5,
    stock_stats: stock,
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: [
        ...schedule(),
        {metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 5},
        {metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 5},
      ],
      star_profiles: {5: {stats: gold, epic: {top_speed: 2, acceleration: 0, handling: 0, nitro: 0}}},
      epic_effects: {top_speed: {stat_gain: 0.5, rank_gain: 20, stat_validated: true, rank_validated: true}},
    },
  };
  const car = withTracker(baseCar());
  car.parts = stagedParts(5);
  car.parts.top_speed.epic = 1;
  car.quickCandidate = {
    revision: car.revision,
    release: RELEASE,
    profile: 5,
    missing: {top_speed: 1},
    stats: {rank: 3980, top_speed_mph: 229.5, acceleration: 90, handling: 70, nitro: 60},
    provenance: [{method: 'profile_endpoint_minus_validated_effects', endpoint: 'star_profile_5'}],
  };
  const result = resolve(car, 'Auto', {'car-1': ref});
  assert.equal(result.source, 'installed_calculation');
  assert.equal(result.label, 'Installed-configuration calculation');
  assert.equal(result.stats.top_speed_mph, 229.5);
  assert.equal(result.evidence.installedAuthorized, true);
  assert.equal(result.provenance, 'installed_configuration_calculation_unverified');
});

test('Auto ignores revision-stale calculated and uses revision-aligned tracker', () => {
  const car = withTracker(withCalculated(baseCar(), {revision: 99}));
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'tracker');
  assert.equal(result.label, 'Tracker');
  assert.equal(result.provenance, 'tracker_displayed_unverified');
  assert.equal(result.stats.top_speed_mph, 205);
  assert.equal(result.stats.acceleration, 72);
  assert.equal(result.stats.handling, 42);
  assert.equal(result.stats.nitro, 32);
  assert.equal(result.stats.rank, null);
  assert.equal(result.incomplete, true);
  assert.equal(result.staleTracker, false);
  assert.ok(!Object.values(result.stats).includes(215));
});

test('Auto ignores release-mismatched calculated even when revision matches', () => {
  const car = withTracker(withCalculated(baseCar(), {release: 'asec:old'}));
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'tracker');
  assert.equal(result.stats.top_speed_mph, 205);
  assert.ok(!Object.values(result.stats).includes(215));
});

test('release check compares quickCandidate.release to catalog release_id or null', () => {
  const car = withCalculated(baseCar(), {release: null});
  const omitted = {'car-1': {car_id: 'car-1', max_stars: 5, stock_stats: stock, raw: catalog['car-1'].raw}};
  assert.equal(resolve(car, 'Auto', omitted).source, 'reference_estimate');
  assert.equal(resolve(car, 'Calculated').source, 'unavailable');
});

test('explicit Calculated does not fall back to tracker when candidate is incompatible', () => {
  const car = withTracker(withCalculated(baseCar(), {release: 'asec:old'}));
  const result = resolve(car, 'Calculated');
  assert.equal(result.source, 'unavailable');
  assert.equal(result.label, 'Unavailable');
  assert.equal(result.stats, null);
  assert.equal(result.provenance, null);
  assert.equal(result.incomplete, true);
});

test('tracker stats require revision alignment from candidateFields', () => {
  const car = withCalculated(withTracker(baseCar(), {revision: 4, displayedSpeed: 188}));
  const aligned = resolve(withTracker(baseCar(), {displayedSpeed: 188}), 'Tracker');
  assert.equal(aligned.source, 'tracker');
  assert.equal(aligned.stats.top_speed_mph, 188);
  assert.equal(aligned.stats.rank, null);
  const stale = resolve(car, 'Tracker');
  assert.equal(stale.source, 'unavailable');
  assert.equal(stale.stats, null);
  assert.equal(stale.staleTracker, true);
  const auto = resolve(car, 'Auto');
  assert.equal(auto.source, 'reference_estimate');
  assert.equal(auto.stats.top_speed_mph, 215);
  assert.equal(auto.staleTracker, true);
});

test('Auto is unavailable when calculated is stale and tracker is not revision-aligned', () => {
  const car = withTracker(withCalculated(baseCar(), {revision: 3}), {revision: 4});
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'unavailable');
  assert.equal(result.stats, null);
  assert.equal(result.staleTracker, true);
  assert.equal(result.label, 'Unavailable');
});

test('Auto does not fill stock or gold-max when no observation or candidate exists', () => {
  const result = resolve(baseCar(), 'Auto');
  assert.equal(result.source, 'unavailable');
  assert.equal(result.stats, null);
  assert.notEqual(result.label, 'Reference');
  assert.notEqual(result.label, 'Verified');
});

test('Verified mode returns current stats only when status is verified', () => {
  const verified = withCalculated(withTracker(verifiedCar()));
  verified.raw.manualRank = 4242;
  const shown = resolve(verified, 'Verified');
  assert.equal(shown.source, 'verified');
  assert.equal(shown.label, 'Verified');
  assert.equal(shown.provenance, 'manual in-game observation');
  assert.equal(shown.stats.rank, 2500);
  assert.equal(shown.stats.top_speed_mph, 210);
  assert.equal(shown.stats.acceleration, 75);
  assert.equal(shown.stats.handling, 45);
  assert.equal(shown.stats.nitro, 35);
  assert.equal(shown.manualRank, 4242);
  assert.equal(shown.incomplete, false);
  assert.ok(!Object.values(shown.stats).includes(215));
  assert.ok(!Object.values(shown.stats).includes(205));

  let draft = save(ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }), 'car-1', {
    rank: 2500,
    top_speed_mph: 210,
    acceleration: 75,
    handling: 45,
    nitro: 35,
    stars: 5,
    class: 'B',
  }, false);
  draft = draft.cars[0];
  assert.equal(draft.status, 'draft');
  const hidden = resolve(draft, 'Verified');
  assert.equal(hidden.source, 'unavailable');
  assert.equal(hidden.stats, null);
});

test('Stock and Gold-max modes return reference stats labeled Reference', () => {
  const car = withCalculated(withTracker(baseCar()));
  const stockResult = resolve(car, 'Stock');
  assert.equal(stockResult.source, 'reference_stock');
  assert.equal(stockResult.label, 'Reference');
  assert.equal(stockResult.provenance, 'stock_reference');
  assert.deepEqual(stockResult.stats, stock);
  assert.equal(stockResult.incomplete, false);
  assert.ok(!Object.values(stockResult.stats).includes(215));

  const goldResult = resolve(car, 'Gold-max');
  assert.equal(goldResult.source, 'reference_gold_max');
  assert.equal(goldResult.label, 'Reference');
  assert.equal(goldResult.provenance, 'gold_max_reference');
  assert.deepEqual(goldResult.stats, gold);
  assert.equal(goldResult.incomplete, false);

  const missing = resolve(baseCar(), 'Stock', {});
  assert.equal(missing.source, 'unavailable');
  assert.equal(missing.label, 'Unavailable');
  const missingGold = resolve(baseCar(), 'Gold-max', {});
  assert.equal(missingGold.source, 'unavailable');
});

test('calculated rank stays null and raw.manualRank is exposed separately', () => {
  const car = withCalculated(baseCar(), {
    stats: {rank: null, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
    performanceOnly: true,
  });
  car.raw.manualRank = 1777;
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'reference_estimate');
  assert.equal(result.stats.rank, null);
  assert.equal(result.manualRank, 1777);
  assert.equal(result.incomplete, true);
  assert.equal(result.provenance, 'reference_profile_estimate_unverified_performance_only_manual_rank_preserved');
  assert.equal(result.stats.top_speed_mph, 215);
  assert.ok(!Object.values(result.stats).includes(1777));
});

test('tracker mode does not copy calculated fields or manual rank into stats', () => {
  const car = withTracker(withCalculated(baseCar()));
  car.raw.manualRank = 1888;
  const result = resolve(car, 'Tracker');
  assert.equal(result.source, 'tracker');
  assert.equal(result.stats.rank, null);
  assert.equal(result.stats.top_speed_mph, 205);
  assert.equal(result.manualRank, 1888);
  assert.deepEqual(Object.keys(result.stats).sort(), [...STAT_KEYS].sort());
  assert.ok(!Object.values(result.stats).includes(215));
  assert.ok(!Object.values(result.stats).includes(3000));
  assert.ok(!Object.values(result.stats).includes(1888));
});

test('unknown collection display mode is rejected', () => {
  assert.throws(() => resolve(baseCar(), 'current_vs_stock'), /Unknown collection display mode/);
});

test('conflicted merged ref rejects ASEC candidate under equivalence path', () => {
  const car = withCalculated(baseCar(), {release: 'asec:live'});
  const ref = {
    release_id: '[["a9","a9:1"],["asec","asec:live"]]',
    raw: {
      calculation_blocked: true,
      conflicts: [{field: 'rank'}],
      source_releases: [
        {provider: 'a9', release_id: 'a9:1'},
        {provider: 'asec', release_id: 'asec:live'},
      ],
    },
  };
  assert.equal(releaseCompatible(car.quickCandidate, ref), false);
  assert.equal(compatibleQuickCandidate(car, {'car-1': ref}), null);
});

test('conflict-free multi-source accepts matching ASEC release without rewriting qc', () => {
  const car = withCalculated(baseCar(), {release: 'asec:live'});
  const ref = {
    release_id: '[["a9","a9:1"],["asec","asec:live"]]',
    raw: {
      calculation_blocked: false,
      conflicts: [],
      source_releases: [
        {provider: 'a9', release_id: 'a9:1'},
        {provider: 'asec', release_id: 'asec:live'},
      ],
    },
  };
  assert.equal(releaseCompatible(car.quickCandidate, ref), true);
  const qc = compatibleQuickCandidate(car, {'car-1': ref});
  assert.equal(qc.release, 'asec:live');
});

test('exact release match still preferred and works', () => {
  const car = withCalculated(baseCar(), {release: RELEASE});
  assert.ok(compatibleQuickCandidate(car, catalog));
});
