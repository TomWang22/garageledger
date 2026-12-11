import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  COMPARE_MODE_PREF_KEY,
  COMPARE_MODES,
  compareValue,
  readCompareMode,
  resolveCompareSide,
  writeCompareMode,
} from '../src/compare-modes.js';

const stock = {rank: 1000, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30};
const gold = {rank: 4000, top_speed_mph: 230, acceleration: 90, handling: 70, nitro: 60};

const catalog = {
  'car-1': {
    car_id: 'car-1',
    max_stars: 5,
    stock_stats: stock,
    raw: {
      star_profiles: {
        5: {stats: gold, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
      game_version_compatible: true,
    },
  },
};

function carWithCurrent() {
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  });
  state = save(state, 'car-1', {...stock, rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B'}, true);
  return state.cars[0];
}

test('compare modes are exhaustive list', () => {
  assert.deepEqual(COMPARE_MODES, [
    'auto_vs_auto',
    'current_vs_current',
    'current_vs_stock',
    'current_vs_gold_max',
    'reference_vs_reference',
    'tracker_vs_tracker',
    'calculated_vs_calculated',
    'tracker_vs_calculated',
    'current_vs_tracker',
    'current_vs_calculated',
  ]);
});

test('compare mode defaults to Auto and persists an explicit valid preference', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  assert.equal(COMPARE_MODE_PREF_KEY, 'garageledger.ui.compareMode.v1');
  assert.equal(readCompareMode(storage), 'auto_vs_auto');
  assert.equal(writeCompareMode('tracker_vs_tracker', storage), 'tracker_vs_tracker');
  assert.equal(readCompareMode(storage), 'tracker_vs_tracker');
  values.set(COMPARE_MODE_PREF_KEY, 'invalid');
  assert.equal(readCompareMode(storage), 'auto_vs_auto');
  assert.equal(writeCompareMode('invalid', storage), 'auto_vs_auto');
});

test('compare mode preference ignores unavailable storage', () => {
  const storage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(readCompareMode(storage), 'auto_vs_auto');
  assert.equal(writeCompareMode('current_vs_current', storage), 'current_vs_current');
});

test('Auto compare resolves each vehicle through the Collection Auto path', () => {
  const verified = carWithCurrent();
  const imported = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
  imported.displayCapture = {
    revision: imported.revision,
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 200, displayed: 205, additional: null, ambiguous: false, extras: []},
        acceleration: {stock: 70, displayed: 72, additional: null, ambiguous: false, extras: []},
        handling: {stock: 40, displayed: 42, additional: null, ambiguous: false, extras: []},
        nitro: {stock: 30, displayed: 32, additional: null, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };

  const verifiedSide = resolveCompareSide(verified, catalog, 'subject', 'auto_vs_auto');
  assert.equal(verifiedSide.source, 'verified');
  assert.equal(verifiedSide.stats.top_speed_mph, 210);
  const trackerSide = resolveCompareSide(imported, catalog, 'subject', 'auto_vs_auto');
  assert.equal(trackerSide.source, 'tracker');
  assert.equal(trackerSide.stats.top_speed_mph, 205);
  assert.equal(trackerSide.stats.rank, null);
});

test('tracker and calculated modes do not claim verified current', () => {
  const car = carWithCurrent();
  car.displayCapture = {
    revision: car.revision,
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 200, displayed: 205, additional: null, ambiguous: false, extras: []},
        acceleration: {stock: 70, displayed: 72, additional: null, ambiguous: false, extras: []},
        handling: {stock: 40, displayed: 42, additional: null, ambiguous: false, extras: []},
        nitro: {stock: 30, displayed: 32, additional: null, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
  car.quickCandidate = {
    revision: car.revision,
    stats: {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
  };
  const tracker = compareValue(car, catalog, 'tracker_vs_tracker', 'top_speed_mph');
  assert.equal(tracker.value, 205);
  assert.match(tracker.basis, /tracker_displayed/);
  assert.notEqual(tracker.basis, 'verified_current');
  const calc = compareValue(car, catalog, 'calculated_vs_calculated', 'top_speed_mph');
  assert.equal(calc.value, 215);
  assert.match(calc.basis, /calculated_candidate/);
  const curVsTrack = compareValue(car, catalog, 'current_vs_tracker', 'top_speed_mph');
  assert.equal(curVsTrack.basis, 'verified_current');
  assert.equal(curVsTrack.value, 210);
  const baseTrack = compareValue(car, catalog, 'current_vs_tracker', 'top_speed_mph', {asBaseline: true});
  assert.match(baseTrack.basis, /tracker_displayed/);
});

test('current vs gold-max never substitutes gold-max for missing current', () => {
  const missing = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
  const side = resolveCompareSide(missing, catalog, 'subject', 'current_vs_gold_max');
  assert.equal(side.basis, 'missing_verified_current');
  assert.equal(side.stats, null);
  const v = compareValue(missing, catalog, 'current_vs_gold_max', 'rank');
  assert.equal(v.value, null);
  assert.equal(v.substituted, false);
});

test('current vs gold-max uses verified current for subject and gold for baseline', () => {
  const car = carWithCurrent();
  const subject = compareValue(car, catalog, 'current_vs_gold_max', 'rank');
  const baseline = compareValue(car, catalog, 'current_vs_gold_max', 'rank', {asBaseline: true});
  assert.equal(subject.value, 2500);
  assert.equal(subject.basis, 'verified_current');
  assert.equal(baseline.value, 4000);
  assert.equal(baseline.basis, 'gold_max_reference');
});

test('attribute-specific compare allows partial unknown fields', () => {
  const car = carWithCurrent();
  car.current.nitro = null;
  car.status = 'verified';
  // validate may have required all for verified - force partial on draft-like
  car.status = 'draft';
  const side = resolveCompareSide({...car, status: 'verified', current: {...car.current, nitro: null}}, catalog, 'subject', 'current_vs_current');
  // actual() only returns verified current — nitro null still present
  assert.equal(side.stats.rank, 2500);
});
