/**
 * Manual / Imported EVO gold-max deltas without complete components.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoldMaxDeltaComparison,
  flattenEvoStockPerformance,
  kmhGroundToDisplayMph,
  previewGoldMaxPartChanges,
  resolveCompatibleGoldMaxBaseline,
  resolveEvoGoldMaxDeltaPresentation,
  EVO_GOLD_MAX_DELTA_SOURCE_KIND,
} from '../src/evo-gold-max-delta.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {
  SHELBY_ID,
  shelbyBundle,
  shelbyCar,
} from './helpers/evo-shelby-fixture.js';

const GOLD_MAX_DISPLAY = Object.freeze({
  rank: 2548,
  top_speed_mph: 186.3,
  acceleration: 75.06,
  handling: 58.97,
  nitro: 52.93,
});

const MANUAL_SHELBY = Object.freeze({
  rank: 3048,
  top_speed_mph: 186.9,
  acceleration: 76.56,
  handling: 65.97,
  nitro: 63.93,
});

function incompleteManualCar(extra = {}) {
  let config = createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true});
  config = setActiveMode(config, 'evo');
  config = setReferenceSelection(config, {
    provider: 'asec',
    mode: 'asec_only',
    car_id: SHELBY_ID,
    version: 'fixture-t0',
  });
  return shelbyCar({
    evoConfiguration: config,
    raw: {evo: true, manualRank: MANUAL_SHELBY.rank},
    ...extra,
  });
}

function shelbyLookup() {
  const bundle = shelbyBundle();
  return () => ({
    car_id: SHELBY_ID,
    bundles: {asec: bundle, a9garage: null},
    unavailable: {},
  });
}

test('kmh ground rounds to display MPH tenths matching gold-max 186.3', () => {
  assert.equal(kmhGroundToDisplayMph(299.9), 186.3);
});

test('flatten EVO stock yields Shelby gold-max display stats', () => {
  const stats = flattenEvoStockPerformance(shelbyBundle().stock);
  assert.deepEqual(stats, GOLD_MAX_DISPLAY);
});

test('Manual incomplete EVO shows signed gold-max deltas without labeling calculated', () => {
  const car = incompleteManualCar();
  const resolution = {
    source: 'manual',
    stats: {...MANUAL_SHELBY},
    label: 'Manual',
    savedBuild: {evo: {active: true, available: false, reason: 'evo_configuration_incomplete'}},
  };
  const comparison = resolveEvoGoldMaxDeltaPresentation({
    car,
    resolution,
    lookup: shelbyLookup(),
  });
  assert.equal(comparison.sourceKind, EVO_GOLD_MAX_DELTA_SOURCE_KIND.manual);
  assert.equal(comparison.componentsRecorded, false);
  assert.notEqual(comparison.title, 'EVO Tuned');
  const byKey = Object.fromEntries(comparison.rows.map((r) => [r.key, r]));
  assert.equal(byKey.rank.formatted.text, '+500');
  assert.equal(byKey.top_speed_mph.formatted.text, '+0.6');
  assert.equal(byKey.acceleration.formatted.text, '+1.50');
  assert.equal(byKey.handling.formatted.text, '+7.00');
  assert.equal(byKey.nitro.formatted.text, '+11.00');
});

test('Imported incomplete EVO can show gold-max deltas', () => {
  const car = incompleteManualCar();
  const resolution = {
    source: 'tracker',
    stats: {...MANUAL_SHELBY},
    label: 'Tracker',
    savedBuild: {evo: {active: true, available: false, reason: 'evo_configuration_incomplete'}},
  };
  const comparison = resolveEvoGoldMaxDeltaPresentation({
    car,
    resolution,
    lookup: shelbyLookup(),
  });
  assert.equal(comparison.sourceKind, EVO_GOLD_MAX_DELTA_SOURCE_KIND.imported);
  assert.equal(comparison.componentsRecorded, false);
  assert.equal(comparison.rows.find((r) => r.key === 'rank').formatted.text, '+500');
});

test('conflicting provider stocks withhold deltas until explicit selection', () => {
  const car = incompleteManualCar({
    evoConfiguration: setActiveMode(
      createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true}),
      'evo',
    ),
  });
  const asec = shelbyBundle();
  const a9 = structuredClone(asec);
  a9.provider = 'a9garage';
  a9.stock = {...a9.stock, rank: 9999};
  const lookup = () => ({
    car_id: SHELBY_ID,
    bundles: {asec, a9garage: a9},
    unavailable: {},
  });
  const baseline = resolveCompatibleGoldMaxBaseline(car, lookup);
  assert.equal(baseline.ok, false);
  assert.equal(baseline.reason, 'gold_max_baseline_conflict');

  const comparison = resolveEvoGoldMaxDeltaPresentation({
    car,
    resolution: {source: 'manual', stats: {...MANUAL_SHELBY}},
    lookup,
  });
  assert.equal(comparison.withheld, true);
  assert.equal(comparison.reason, 'gold_max_baseline_conflict');
});

test('zero and negative deltas format correctly', () => {
  const zero = buildGoldMaxDeltaComparison({
    displayed: GOLD_MAX_DISPLAY,
    baseline: GOLD_MAX_DISPLAY,
    sourceKind: EVO_GOLD_MAX_DELTA_SOURCE_KIND.manual,
    componentsRecorded: false,
  });
  assert.equal(zero.rows.find((r) => r.key === 'rank').formatted.text, '0');
  assert.equal(zero.rows.find((r) => r.key === 'rank').formatted.tone, 'neutral');

  const negative = buildGoldMaxDeltaComparison({
    displayed: {...GOLD_MAX_DISPLAY, rank: 2500, handling: 50},
    baseline: GOLD_MAX_DISPLAY,
    sourceKind: EVO_GOLD_MAX_DELTA_SOURCE_KIND.manual,
  });
  assert.equal(negative.rows.find((r) => r.key === 'rank').formatted.text, '-48');
  assert.equal(negative.rows.find((r) => r.key === 'handling').formatted.text, '-8.97');
});

test('gold-max part change preview lists only differing slots', () => {
  const expected = {
    top_speed: {stage: 5, common: 5, rare: 5, epic: 2},
    acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
    handling: {stage: 5, common: 5, rare: 5, epic: 2},
    nitro: {stage: 5, common: 5, rare: 5, epic: 2},
  };
  const current = {
    top_speed: {stage: 4, common: 4, rare: 4, epic: 1},
    acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
    handling: {stage: 5, common: 5, rare: 5, epic: 2},
    nitro: {stage: 5, common: 5, rare: 5, epic: 2},
  };
  const changes = previewGoldMaxPartChanges(current, expected);
  assert.equal(changes.length, 4);
  assert.ok(changes.every((row) => row.metric === 'top_speed'));
});

test('Standard active mode does not produce gold-max EVO deltas', () => {
  let config = createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true});
  config = setActiveMode(config, 'standard');
  const car = shelbyCar({evoConfiguration: config});
  const comparison = resolveEvoGoldMaxDeltaPresentation({
    car,
    resolution: {source: 'manual', stats: {...MANUAL_SHELBY}},
    lookup: shelbyLookup(),
  });
  assert.equal(comparison, null);
});

test('Manual display stays Manual even when saved.evo is calculable', () => {
  const car = incompleteManualCar();
  const resolution = {
    source: 'manual',
    stats: {...MANUAL_SHELBY},
    label: 'Manual',
    savedBuild: {
      evo: {
        active: true,
        available: true,
        baseline: {
          rank: 2548, topSpeed: 299.9, acceleration: 75.06, handling: 58.97, nitro: 52.93,
        },
        tuned: {
          rank: 2698, topSpeed: 303.2, acceleration: 79.56, handling: 51.97, nitro: 52.93,
          archetype: {id: 'heavy'},
        },
        provenance: {provider: 'asec', version: 'fixture-t0'},
      },
    },
  };
  const comparison = resolveEvoGoldMaxDeltaPresentation({
    car,
    resolution,
    lookup: shelbyLookup(),
  });
  assert.equal(comparison.sourceKind, EVO_GOLD_MAX_DELTA_SOURCE_KIND.manual);
  assert.equal(comparison.rows.find((r) => r.key === 'rank').formatted.text, '+500');
  assert.notEqual(comparison.rows.find((r) => r.key === 'rank').tuned, 2698);
});

test('explicit provider with missing bundle withholds instead of falling through', () => {
  const car = incompleteManualCar();
  const lookup = () => ({
    car_id: SHELBY_ID,
    bundles: {asec: null, a9garage: shelbyBundle()},
    unavailable: {},
  });
  // Car selects asec; only a9garage present — must not use a9 stock silently.
  const baseline = resolveCompatibleGoldMaxBaseline(car, lookup);
  assert.equal(baseline.ok, false);
  assert.equal(baseline.reason, 'gold_max_reference_missing');
});
