import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {empty, ingest} from '../src/model.js';
import {
  CANDIDATE_CATEGORIES,
  PERFORMANCE_CATEGORIES,
  candidateCategory,
  candidateLabel,
  confirmationLabel,
  overviewTallies,
  performanceCategory,
  performanceLabel,
} from '../src/overview-dashboard.js';
import {CONFIRMATION_STATUSES} from '../src/confirmation-provenance.js';

const RELEASE = 'asec:test';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const gold = {rank: 4000, top_speed_mph: 230, acceleration: 90, handling: 70, nitro: 60};
const calculatedStats = {rank: 3000, top_speed_mph: 215, acceleration: 80, handling: 50, nitro: 40};

function reference(id) {
  return {
    car_id: id,
    release_id: RELEASE,
    max_stars: 5,
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => [1, 2, 3, 4, 5].map(
        (slot) => ({metric, kind: 'stage', slot, required_stars: slot}),
      )),
      star_profiles: {5: {stats: gold, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}}},
    },
  };
}

const stagedParts = (stage) => Object.fromEntries(METRICS.map((m) => [m, {stage, common: 0, rare: 0, epic: 0}]));

function garage(records) {
  return ingest(empty(), {
    a9garage_export: 1,
    cars: records.map(({id, locked = false}) => ({carId: id, car: `Car ${id}`, locked, star: 5, upgStar: 5, evo: false, oc: false})),
  });
}

function withCandidate(car, {release = RELEASE, revision = car.revision} = {}) {
  car.quickCandidate = {
    revision,
    release,
    performanceOnly: false,
    profile: 5,
    missing: {},
    provenance: [{method: 'direct_endpoint', endpoint: 'star_profile_5'}],
    stats: {...calculatedStats},
  };
  return car;
}

function withTracker(car) {
  car.displayCapture = {
    revision: car.revision,
    captured_at: '2026-01-01T00:00:00.000Z',
    parsed: {
      speed_unit: 'mph',
      metrics: Object.fromEntries(METRICS.map((m) => [m, {stock: 1, displayed: 2, additional: 3, ambiguous: false, extras: []}])),
      field_issues: {},
    },
  };
  return car;
}

/** One car per PR #31 Auto category, plus locked records and mixed confirmation kinds. */
function fixture() {
  const ids = ['verified', 'exact', 'tracker', 'estimate', 'unsupported', 'stale', 'none'];
  const state = garage([...ids.map((id) => ({id})), {id: 'locked-b', locked: true}, {id: 'locked-x', locked: true}]);
  const by = Object.fromEntries(state.cars.map((c) => [c.raw.carId, c]));
  const catalog = Object.fromEntries(ids.map((id) => [id, reference(id)]));

  Object.assign(by.verified, {status: 'verified', class: 'S', current: {rank: 2500, top_speed_mph: 210, acceleration: 75, handling: 45, nitro: 35}});
  by.verified.configurationConfirmation = {kind: 'user_confirmed_gold_max_configuration'};

  withCandidate(by.exact).parts = stagedParts(5);
  by.exact.class = 'B';
  by.exact.configurationConfirmation = {kind: 'acceptance_tooling_gold_max_configuration'};

  withTracker(withCandidate(by.tracker)).parts = {};
  by.tracker.class = 'B';
  by.tracker.configurationConfirmation = {kind: 'acceptance_tooling_selected_profile_configuration'};

  withCandidate(by.estimate).parts = {};
  by.estimate.class = 'D';

  withCandidate(by.unsupported).parts = stagedParts(3);
  withCandidate(by.stale, {revision: by.stale.revision - 1});
  by['locked-b'].class = 'B';

  return {state, cars: state.cars.filter((c) => c.active), catalog};
}

test('performance availability counts each car once in its Auto evidence category', () => {
  const {state, cars, catalog} = fixture();
  const t = overviewTallies({cars, records: state.cars, catalog});
  assert.equal(t.performance.total, 7);
  assert.equal(t.performance.verified, 1);
  assert.equal(t.performance.reference_endpoint, 1);
  assert.equal(t.performance.tracker, 1, 'tracker outranks an empty-parts estimate');
  assert.equal(t.performance.reference_estimate, 1);
  assert.equal(t.performance.installed_calculation, 0);
  assert.equal(t.performance.unavailable, 3, 'unsupported, stale, and no-candidate cars are unavailable');
  assert.equal(t.performance.available, 4);
  const sum = PERFORMANCE_CATEGORIES.reduce((s, k) => s + t.performance[k], 0);
  assert.equal(sum, t.performance.total);
});

test('stored candidates are tallied by evidence class, never as a single "calculated" count', () => {
  const {state, cars, catalog} = fixture();
  const t = overviewTallies({cars, records: state.cars, catalog});
  assert.equal(t.candidates.total, 5);
  assert.equal(t.candidates.exact_reference_endpoint, 1);
  assert.equal(t.candidates.reference_profile_estimate, 2, 'the tracker-shown car still holds an estimate candidate');
  assert.equal(t.candidates.unsupported, 1);
  assert.equal(t.candidates.out_of_date, 1);
  assert.equal(t.candidates.installed_configuration_calculation, 0);
  const sum = CANDIDATE_CATEGORIES.reduce((s, k) => s + t.candidates[k], 0);
  assert.equal(sum, t.candidates.total);
});

test('a candidate stamped for another release is out of date, not exact', () => {
  const {cars, catalog} = fixture();
  const exact = structuredClone(cars.find((c) => c.raw.carId === 'exact'));
  assert.equal(candidateCategory(exact, catalog), 'exact_reference_endpoint');
  exact.quickCandidate.release = 'asec:other';
  assert.equal(candidateCategory(exact, catalog), 'out_of_date');
  assert.equal(candidateCategory({raw: {carId: 'x'}}, catalog), null);
});

test('configuration review separates operator, acceptance-tooling pending, and unconfirmed', () => {
  const {state, cars, catalog} = fixture();
  const t = overviewTallies({cars, records: state.cars, catalog});
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.OPERATOR], 1);
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.PENDING], 2);
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.UNCONFIRMED], 4);
  assert.equal(t.confirmation.total, 7);
});

test('confirmation is independent of evidence: a pending exact endpoint stays pending', () => {
  const {cars, catalog} = fixture();
  const exact = cars.filter((c) => c.raw.carId === 'exact');
  const t = overviewTallies({cars: exact, records: exact, catalog});
  assert.equal(t.performance.reference_endpoint, 1);
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.PENDING], 1);
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.OPERATOR], 0);
});

test('ownership splits unlocked and locked records by class', () => {
  const {state, cars, catalog} = fixture();
  const t = overviewTallies({cars, records: state.cars, catalog});
  assert.equal(t.unlocked, 7);
  assert.equal(t.locked, 2);
  const row = (cls) => t.ownership.find((r) => r.cls === cls);
  assert.deepEqual(t.ownership.map((r) => r.cls), ['D', 'C', 'B', 'A', 'S', 'Unknown']);
  assert.deepEqual(row('B'), {cls: 'B', unlocked: 2, locked: 1});
  assert.deepEqual(row('S'), {cls: 'S', unlocked: 1, locked: 0});
  assert.deepEqual(row('D'), {cls: 'D', unlocked: 1, locked: 0});
  assert.deepEqual(row('Unknown'), {cls: 'Unknown', unlocked: 3, locked: 1});
});

test('technical coverage stays available for the diagnostics section', () => {
  const {state, cars, catalog} = fixture();
  const t = overviewTallies({cars, records: state.cars, catalog});
  assert.deepEqual(t.coverage, {total: 7, verified: 1, captured: 1, classified: 4, starKnown: 0});
});

test('empty garage yields zero tallies without throwing', () => {
  const t = overviewTallies({cars: [], records: [], catalog: {}});
  assert.equal(t.unlocked, 0);
  assert.equal(t.performance.available, 0);
  assert.equal(t.candidates.total, 0);
});

test('labels use PR #31 evidence names; unknown sources classify safely as unavailable', () => {
  assert.equal(performanceLabel('reference_endpoint'), 'Exact reference endpoint');
  assert.equal(performanceLabel('installed_calculation'), 'Installed-configuration calculation');
  assert.equal(performanceLabel('reference_estimate'), 'Reference-profile estimate');
  assert.equal(performanceLabel('tracker'), 'Tracker');
  assert.equal(performanceLabel('saved_build_calculated'), 'Saved-build calculated');
  assert.equal(performanceLabel('saved_build_estimated'), 'Saved-build estimated');
  assert.equal(performanceLabel('manual'), 'Manual entry');
  assert.equal(candidateLabel('unsupported'), 'Unsupported configuration');
  assert.equal(confirmationLabel(CONFIRMATION_STATUSES.PENDING), 'Pending your confirmation');
  assert.equal(performanceCategory('reference_stock'), 'unavailable');
  assert.equal(performanceCategory('calculated'), 'unavailable');
  assert.equal(performanceCategory('saved_build_calculated'), 'saved_build_calculated');
  assert.equal(performanceCategory('saved_build_estimated'), 'saved_build_estimated');
  assert.match(performanceLabel('totally_unknown_bucket'), /Unrecognized/);
});

test('Analytics presents progression first and keeps performance evidence in collapsed diagnostics', () => {
  const dashboard = readFileSync(new URL('../src/OverviewDashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /garageProgressionTallies\(/);
  for (const section of ['Star progression', 'Standard upgrade completion', 'EVO status', 'By class', 'Blueprint progression', 'Configuration review', 'Resources remaining']) {
    assert.ok(dashboard.includes(section), section);
  }
  assert.match(dashboard, /<details className="overview-diagnostics"[\s\S]*?<Performance[\s\S]*?<Quality[\s\S]*?<\/details>/);
  assert.match(dashboard, /onOpenCollection/);
});

test('Analytics routes to Collection with a distinct clearable completion scope', () => {
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const collection = readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  assert.match(main, /<OverviewDashboard[^>]+onOpenCollection=\{openCollectionFromAnalytics\}/);
  assert.match(main, /<CollectionPage[\s\S]+?\{\.\.\.collectionScopeProps\}\/>/);
  assert.match(collection, /filterCollectionCompletion\(/);
  assert.match(collection, /onClick=\{onClearCompletionFilter\}/);
});
