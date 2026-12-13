import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {compareDelta, compareValue} from '../src/compare-modes.js';
import {
  MIXED_SOURCE_DELTA_DISCLOSURE,
  compareCardResolution,
  compareGarageRank,
  compareLayoutRow,
} from '../src/compare-resolution.js';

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
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false, manualRank: 1111}],
  });
  state = save(state, 'car-1', {...stock, rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B'}, true);
  return state.cars[0];
}

test('compareCardResolution matches compare-mode values for verified current', () => {
  const car = carWithCurrent();
  const resolution = compareCardResolution(car, catalog, 'current_vs_current');
  assert.equal(resolution.source, 'verified');
  assert.equal(resolution.label, 'Verified');
  for (const key of ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']) {
    assert.equal(resolution.stats[key], compareValue(car, catalog, 'current_vs_current', key).value);
  }
});

test('compareCardResolution keeps the opposite baseline side without substituting it for the subject', () => {
  const car = carWithCurrent();
  const subject = compareCardResolution(car, catalog, 'current_vs_gold_max');
  const baseline = compareCardResolution(car, catalog, 'current_vs_gold_max', {asBaseline: true});
  assert.equal(subject.source, 'verified');
  assert.equal(subject.stats.rank, 2500);
  assert.equal(baseline.source, 'reference_gold_max');
  assert.equal(baseline.label, 'Reference');
  assert.equal(baseline.stats.rank, 4000);

  const missing = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'car-1', car: 'Car', locked: false, star: 5, upgStar: 5, evo: false, oc: false}],
  }).cars[0];
  const withheld = compareCardResolution(missing, catalog, 'current_vs_gold_max');
  assert.equal(withheld.source, 'unavailable');
  assert.equal(withheld.stats, null);
  assert.equal(withheld.label, 'Unavailable');
});

test('compareCardResolution rejects a stale calculated candidate and labels tracker rank as manual', () => {
  const car = carWithCurrent();
  car.quickCandidate = {
    revision: car.revision + 1,
    stats: {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
  };
  const stale = compareCardResolution(car, catalog, 'calculated_vs_calculated');
  assert.equal(stale.source, 'unavailable');
  assert.equal(stale.stats, null);

  car.quickCandidate = {
    revision: car.revision,
    performanceOnly: true,
    stats: {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40},
  };
  const calculated = compareCardResolution(car, catalog, 'calculated_vs_calculated');
  assert.equal(calculated.source, 'calculated');
  assert.equal(calculated.stats.rank, null);
  assert.equal(calculated.stats.top_speed_mph, 215);
  assert.equal(calculated.manualRank, 1111);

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
  const tracker = compareCardResolution(car, catalog, 'tracker_vs_tracker');
  assert.equal(tracker.source, 'tracker');
  assert.equal(tracker.stats.top_speed_mph, 205);
  assert.equal(tracker.stats.rank, null);
  assert.equal(tracker.manualRank, 1111);
});

function capture(revision, displayed) {
  return {
    revision,
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 200, displayed: displayed.top_speed, additional: null, ambiguous: false, extras: []},
        acceleration: {stock: 70, displayed: displayed.acceleration, additional: null, ambiguous: false, extras: []},
        handling: {stock: 40, displayed: displayed.handling, additional: null, ambiguous: false, extras: []},
        nitro: {stock: 30, displayed: displayed.nitro, additional: null, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
}

function twoCars() {
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'car-a', car: 'Alpha', locked: false, star: 5, upgStar: 5, evo: false, oc: false, manualRank: 1500},
      {carId: 'car-b', car: 'Beta', locked: false, star: 5, upgStar: 5, evo: false, oc: false, manualRank: 1200},
    ],
  });
  state = save(state, 'car-a', {...stock, rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B'}, true);
  state = save(state, 'car-b', {...stock, rank: 2400, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 30, stars: 5, class: 'C'}, true);
  const [alpha, beta] = state.cars;
  alpha.displayCapture = capture(alpha.revision, {top_speed: 220, acceleration: 80, handling: 50, nitro: 40});
  beta.displayCapture = capture(beta.revision, {top_speed: 200, acceleration: 70, handling: 40, nitro: 30});
  return {alpha, beta};
}

test('Auto compare exposes source, verification, and configuration confirmation as separate axes', () => {
  const {alpha, beta} = twoCars();
  alpha.configurationConfirmation = {
    kind: 'acceptance_tooling_selected_profile_configuration',
    revision: alpha.revision,
  };
  beta.status = 'missing';
  beta.current = null;
  beta.configurationConfirmation = {
    kind: 'user_confirmed_selected_profile_configuration',
    revision: beta.revision,
  };

  const verified = compareCardResolution(alpha, {}, 'auto_vs_auto');
  assert.equal(verified.source, 'verified');
  assert.equal(verified.label, 'Verified');
  assert.equal(verified.verification.label, 'Verified in-game');
  assert.equal(verified.confirmation.label, 'Pending confirmation');

  const tracker = compareCardResolution(beta, {}, 'auto_vs_auto');
  assert.equal(tracker.source, 'tracker');
  assert.equal(tracker.label, 'Tracker');
  assert.equal(tracker.verification.label, 'Not independently verified in-game');
  assert.equal(tracker.confirmation.label, 'Operator confirmed');
  assert.equal(tracker.stats.rank, null);
  assert.equal(tracker.manualRank, 1200);
});

test('Auto compare shows historical import in Rank when tracker evidence is selected', () => {
  const {alpha, beta} = twoCars();
  beta.status = 'missing';
  beta.current = null;

  const row = compareLayoutRow(beta, alpha, {}, 'auto_vs_auto');
  assert.equal(row.source, 'tracker');
  assert.equal(row.cells.top_speed_mph.delta, -10);
  assert.equal(row.cells.rank.value, 1200);
  assert.equal(row.cells.rank.provenance, 'Imported');
  assert.equal(row.deltaDisclosure, MIXED_SOURCE_DELTA_DISCLOSURE);

  const sameSource = compareLayoutRow(alpha, alpha, {}, 'auto_vs_auto');
  assert.equal(sameSource.deltaDisclosure, null);
});

test('Auto calculated bases do not blank Rank; explicit Calculated still withholds import', () => {
  const imported = 3048;
  const auto = compareGarageRank(
    {raw: {manualRank: imported}},
    {stats: {rank: null}, source: 'saved_build_calculated', label: 'Calculated', basis: 'auto_saved_build_calculated', manualRank: imported},
  );
  assert.equal(auto.rank, imported);
  assert.equal(auto.source, 'imported_manual_rank');

  const explicit = compareGarageRank(
    {raw: {manualRank: imported}},
    {stats: {rank: null}, source: 'unavailable', label: 'Unavailable', basis: 'missing_calculated_candidate', manualRank: imported},
  );
  assert.equal(explicit.rank, null);
  assert.equal(explicit.importedManualRank, imported);
});

test('compareLayoutRow differences imported tracker ranks in the canonical Rank field', () => {
  const {alpha, beta} = twoCars();
  const rawRank = compareDelta(
    compareValue(alpha, {}, 'tracker_vs_tracker', 'rank').value,
    compareValue(beta, {}, 'tracker_vs_tracker', 'rank').value,
  );
  assert.equal(rawRank, 300);

  const row = compareLayoutRow(alpha, beta, {}, 'tracker_vs_tracker');
  assert.equal(row.warning, null);
  assert.equal(row.isBaseline, false);
  assert.equal(row.importedRank, null);
  assert.equal(row.garageRank.source, 'imported_manual_rank');
  assert.equal(row.cells.rank.value, 1500);
  assert.equal(row.cells.rank.display, '1,500');
  assert.equal(row.cells.rank.provenance, 'Imported');
  assert.equal(row.cells.rank.delta, 300);
  assert.deepEqual(row.cells.rank.formatted, {text: '+300', tone: 'positive'});
  assert.equal(row.cells.top_speed_mph.delta, 20);
  assert.deepEqual(row.cells.top_speed_mph.formatted, {text: '+20', tone: 'positive'});
  assert.equal(row.cells.top_speed_mph.heat, 'heatplus');
  assert.equal(row.cells.acceleration.heat, 'heatplus');
  assert.equal(row.cells.handling.delta, 10);
  assert.equal(row.cells.nitro.delta, 10);

  const opposite = compareLayoutRow(beta, alpha, {}, 'tracker_vs_tracker');
  assert.equal(opposite.warning, null);
  assert.equal(opposite.cells.rank.delta, -300);
  assert.equal(opposite.cells.top_speed_mph.delta, -20);
  assert.equal(opposite.cells.top_speed_mph.heat, 'heatminus');

  const baselineRow = compareLayoutRow(beta, beta, {}, 'tracker_vs_tracker');
  assert.equal(baselineRow.isBaseline, true);
  assert.equal(baselineRow.cells.rank.display, '1,200');
  assert.equal(baselineRow.cells.rank.delta, null);
  assert.equal(baselineRow.cells.top_speed_mph.delta, null);
  assert.equal(baselineRow.cells.top_speed_mph.formatted, null);
});

test('compareLayoutRow does not color verified rank against an intentionally blank tracker rank', () => {
  const {alpha, beta} = twoCars();
  const signed = compareDelta(
    compareValue(alpha, {}, 'current_vs_tracker', 'rank').value,
    compareValue(beta, {}, 'current_vs_tracker', 'rank', {asBaseline: true}).value,
  );
  assert.equal(signed, 1300);

  const row = compareLayoutRow(alpha, beta, {}, 'current_vs_tracker');
  assert.equal(row.warning, null);
  assert.equal(row.cells.rank.value, 2500);
  assert.equal(row.cells.rank.delta, null);
  assert.equal(row.cells.rank.formatted, null);
  assert.equal(row.cells.rank.heat, '');
  assert.equal(row.cells.top_speed_mph.delta, 10);
  assert.equal(row.cells.top_speed_mph.heat, 'heatplus');

  const verified = compareLayoutRow(alpha, beta, {}, 'current_vs_current');
  assert.equal(verified.warning, null);
  assert.equal(verified.importedRank, null);
  assert.equal(verified.cells.rank.delta, 100);
  assert.deepEqual(verified.cells.rank.formatted, {text: '+100', tone: 'positive'});
  assert.equal(verified.cells.rank.heat, 'heatplus');
});
