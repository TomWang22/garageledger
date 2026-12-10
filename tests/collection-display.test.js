import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  resolveCollectionStats,
  COLLECTION_DISPLAY_MODES,
  compatibleQuickCandidate,
  releaseCompatible,
} from '../src/collection-display.js';

const RELEASE = 'asec:test';
const stock = {rank: 1000, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30};
const gold = {rank: 4000, top_speed_mph: 230, acceleration: 90, handling: 70, nitro: 60};
const calculatedStats = {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40};
const STAT_KEYS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];

const catalog = {
  'car-1': {
    car_id: 'car-1',
    release_id: RELEASE,
    max_stars: 5,
    stock_stats: stock,
    raw: {
      game_version_compatible: true,
      star_profiles: {
        5: {stats: gold, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  },
};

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
} = {}) {
  car.quickCandidate = {
    revision,
    release,
    performanceOnly,
    stats: {...stats, leakedTrackerSpeed: 205, leakedVerifiedSpeed: 210},
  };
  return car;
}

function resolve(car, mode, cat = catalog) {
  return resolveCollectionStats(car, {mode, catalog: cat});
}

test('collection display modes are Auto Calculated Tracker Verified Stock Gold-max', () => {
  assert.deepEqual(COLLECTION_DISPLAY_MODES, ['Auto', 'Calculated', 'Tracker', 'Verified', 'Stock', 'Gold-max']);
});

test('Auto prefers revision-and-release compatible calculated over aligned tracker', () => {
  const car = withTracker(withCalculated(baseCar()));
  car.raw.manualRank = 1111;
  const result = resolve(car, 'Auto');
  assert.equal(result.source, 'calculated');
  assert.equal(result.label, 'Calculated');
  assert.equal(result.provenance, 'calculated_candidate_unverified');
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
  assert.equal(resolve(car, 'Auto', omitted).source, 'calculated');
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
  assert.equal(auto.source, 'calculated');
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

test('Auto does not fill verified, stock, or gold-max when calculated and tracker are absent', () => {
  const car = verifiedCar();
  const result = resolve(car, 'Auto');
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
  assert.equal(result.source, 'calculated');
  assert.equal(result.stats.rank, null);
  assert.equal(result.manualRank, 1777);
  assert.equal(result.incomplete, true);
  assert.equal(result.provenance, 'calculated_candidate_performance_only_manual_rank_preserved');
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
