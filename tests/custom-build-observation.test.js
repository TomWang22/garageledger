import test from 'node:test';
import assert from 'node:assert/strict';
import {KMH_PER_MPH} from '../src/speed-units.js';
import {
  confirmCustomBuild,
  markFreshnessRequired,
  observationSourceLabel,
  prefillObservationDraft,
} from '../src/custom-build-observation.js';

const CAR_ID = 'kimera';

const installed = {
  top_speed: {stage: 1, common: 0, rare: 0, epic: 0},
  acceleration: {stage: 1, common: 0, rare: 0, epic: 0},
  handling: {stage: 1, common: 0, rare: 0, epic: 1},
  nitro: {stage: 1, common: 0, rare: 0, epic: 0},
};

function observation(rank, topSpeed) {
  return {
    rank,
    top_speed_mph: topSpeed,
    acceleration: 80.1,
    handling: 70.2,
    nitro: 60.3,
    recorded: '2026-01-01T00:00:00.000Z',
    source: 'manual in-game observation',
    mode: 'Normal',
  };
}

function capture({revision, displayed = 200.4, unit = 'mph'} = {}) {
  return {
    raw: 'TRACKER-RAW',
    parsed: {
      speed_unit: unit,
      metrics: {
        top_speed: {stock: 180, displayed, additional: null},
        acceleration: {stock: 50, displayed: 61.2, additional: null},
        handling: {stock: 40, displayed: 52.5, additional: null},
        nitro: {stock: 30, displayed: 44.1, additional: null},
      },
      field_issues: {},
    },
    error: null,
    source: 'website_display_unverified',
    revision,
  };
}

function workspace(carOverrides = {}) {
  const historyEntry = {
    data: observation(3900, 190),
    status: 'draft',
    revision: 1,
    configuration: {
      raw: {carId: CAR_ID, manualRank: 3064, upgStar: 4, star: 5},
      parts: {},
      evoParts: {},
      build: 'Unknown',
    },
  };
  const car = {
    raw: {
      carId: CAR_ID,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 5,
      manualRank: 3064,
      oc: false,
      evo: false,
    },
    revision: 2,
    current: observation(4000, 210.5),
    status: 'verified',
    history: [historyEntry],
    class: 'S',
    maxStars: 6,
    build: 'Custom',
    parts: installed,
    evoParts: {nitro: {epic: 0}},
    active: true,
    displayCapture: capture({revision: 1}),
    quickCandidate: {
      revision: 2,
      stats: {rank: 9999, top_speed_mph: 300, acceleration: 1, handling: 1, nitro: 1},
    },
    ...carOverrides,
  };
  return {schema: 'garageledger-1', cars: [car], imports: [], catalog: {}};
}

function changedParts() {
  return {
    ...installed,
    nitro: {...installed.nitro, epic: 2},
  };
}

function savedCar(state) {
  return state.cars.find((car) => car.raw.carId === CAR_ID);
}

test('parts-only save stales current, keeps numbers, manualRank, and tracker', () => {
  const state = workspace();
  const prior = savedCar(state);
  const priorRank = prior.current.rank;
  const priorHistory = structuredClone(prior.history);
  const priorCapture = structuredClone(prior.displayCapture);
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: changedParts(), evoParts: prior.evoParts, profile: 4},
    observationDraft: {rank: 1111, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1},
    mode: 'parts_only',
  });
  const car = savedCar(next);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(car.status, 'stale');
  assert.equal(car.current.rank, priorRank);
  assert.equal(car.current.top_speed_mph, 210.5);
  assert.equal(car.current.acceleration, 80.1);
  assert.equal(car.current.handling, 70.2);
  assert.equal(car.current.nitro, 60.3);
  assert.deepEqual(car.displayCapture, priorCapture);
  assert.equal(car.parts.nitro.epic, 2);
  assert.equal(car.raw.upgStar, 4);
  assert.equal(car.history[0].data.rank, priorHistory[0].data.rank);
  assert.deepEqual(car.history[0], priorHistory[0]);
  assert.equal(car.history.at(-1).configuration.raw.upgStar, 5);
  assert.equal(car.history.at(-1).data.rank, priorRank);
  assert.equal(state.cars[0].status, 'verified');
  assert.equal(state.cars[0].current.rank, priorRank);
});

test('parts-only without a current observation does not invent one', () => {
  const state = workspace({current: null, status: 'missing', history: []});
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: changedParts(), profile: 5},
    observationDraft: {rank: 1111, top_speed_mph: 9, freshnessConfirmed: true},
    mode: 'parts_only',
  });
  const car = savedCar(next);
  assert.equal(car.current, null);
  assert.equal(car.status, 'missing');
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(car.displayCapture.raw, 'TRACKER-RAW');
});

test('parts_and_stats rejects without freshness and writes nothing', () => {
  const state = workspace();
  const before = structuredClone(state);
  assert.throws(
    () => confirmCustomBuild({
      state,
      carId: CAR_ID,
      partsDraft: {parts: changedParts(), profile: 5},
      observationDraft: {rank: 4100, top_speed_mph: 220, freshnessConfirmed: false},
      mode: 'parts_and_stats',
    }),
    /[Ff]reshness/,
  );
  assert.throws(
    () => confirmCustomBuild({
      state,
      carId: CAR_ID,
      partsDraft: {parts: changedParts(), profile: 5},
      observationDraft: {rank: 4100, top_speed_mph: 220},
      mode: 'parts_and_stats',
    }),
    /[Ff]reshness/,
  );
  assert.deepEqual(state, before);
});

test('parts_and_stats writes draft not verified and preserves import evidence', () => {
  const state = workspace();
  const priorHistory = structuredClone(savedCar(state).history);
  const priorCapture = structuredClone(savedCar(state).displayCapture);
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: changedParts(), profile: 5},
    observationDraft: {
      rank: 4100,
      top_speed_mph: 220.2,
      acceleration: 81,
      handling: 71,
      nitro: 61,
      freshnessConfirmed: true,
      status: 'verified',
      verified: true,
    },
    mode: 'parts_and_stats',
  });
  const car = savedCar(next);
  assert.equal(car.status, 'draft');
  assert.notEqual(car.status, 'verified');
  assert.equal(car.current.rank, 4100);
  assert.equal(car.current.top_speed_mph, 220.2);
  assert.equal(car.current.acceleration, 81);
  assert.equal(car.current.handling, 71);
  assert.equal(car.current.nitro, 61);
  assert.equal(car.current.freshnessConfirmed, true);
  assert.notEqual(car.current.source, 'manual in-game observation');
  assert.equal(car.raw.manualRank, 3064);
  assert.deepEqual(car.displayCapture, priorCapture);
  assert.equal(car.parts.nitro.epic, 2);
  assert.deepEqual(car.history[0], priorHistory[0]);
  assert.ok(car.history.length > priorHistory.length);
  assert.equal(car.history.at(-1).data.rank, 4000);
  assert.notEqual(car.history.at(-1).data.rank, 4100);
  assert.equal(car.class, 'S');
  assert.equal(car.maxStars, 6);
  assert.equal(car.revision, 3);
});

test('parts_and_stats stores top speed as top_speed_mph', () => {
  const state = workspace();
  const kmh = 100 * KMH_PER_MPH;
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: changedParts(), profile: 5},
    observationDraft: {
      rank: 4100,
      top_speed: kmh,
      speed_unit: 'km/h',
      acceleration: 81,
      handling: 71,
      nitro: 61,
      freshnessConfirmed: true,
    },
    mode: 'parts_and_stats',
  });
  assert.equal(savedCar(next).current.top_speed_mph, 100);
  assert.equal(savedCar(next).status, 'draft');
});

test('prefill uses current, then tracker, then manualRank, and discloses the source', () => {
  const currentCar = savedCar(workspace());
  const fromCurrent = prefillObservationDraft(currentCar);
  assert.equal(fromCurrent.source, 'current');
  assert.equal(fromCurrent.rank, 4000);
  assert.equal(fromCurrent.top_speed_mph, 210.5);
  assert.equal(fromCurrent.sourceLabel, observationSourceLabel(currentCar));
  assert.match(fromCurrent.sourceLabel, /verified/);
  assert.equal(fromCurrent.freshnessConfirmed, false);
  assert.notEqual(fromCurrent.top_speed_mph, currentCar.quickCandidate.stats.top_speed_mph);

  const stale = workspace({status: 'stale'});
  assert.match(observationSourceLabel(savedCar(stale)), /stale/);
  assert.equal(prefillObservationDraft(savedCar(stale)).freshnessRequired, true);

  const draftCar = savedCar(workspace({status: 'draft'}));
  assert.match(observationSourceLabel(draftCar), /draft/);

  const trackerState = workspace({
    current: null,
    status: 'missing',
    displayCapture: capture({revision: 2, displayed: 188.6}),
  });
  const fromTracker = prefillObservationDraft(savedCar(trackerState));
  assert.equal(fromTracker.source, 'tracker');
  assert.equal(fromTracker.rank, 3064, 'rank falls back to preserved manualRank when tracker has none');
  assert.equal(fromTracker.top_speed_mph, 188.6);
  assert.equal(fromTracker.acceleration, 61.2);
  assert.equal(fromTracker.handling, 52.5);
  assert.equal(fromTracker.nitro, 44.1);
  assert.match(observationSourceLabel(savedCar(trackerState)), /[Tt]racker/);
  assert.match(fromTracker.sourceLabel, /manualRank/);
  assert.equal(savedCar(trackerState).raw.manualRank, 3064);

  const rankOnly = workspace({
    current: null,
    status: 'missing',
    displayCapture: capture({revision: 0}),
  });
  const fromRank = prefillObservationDraft(savedCar(rankOnly));
  assert.equal(fromRank.source, 'manualRank');
  assert.equal(fromRank.rank, 3064);
  assert.equal(fromRank.top_speed_mph, null);
  assert.equal(fromRank.acceleration, null);
  assert.match(observationSourceLabel(savedCar(rankOnly)), /manualRank/);

  const blank = workspace({
    current: null,
    status: 'missing',
    displayCapture: null,
    raw: {
      carId: CAR_ID,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 5,
      manualRank: null,
      oc: false,
      evo: false,
    },
  });
  const fromBlank = prefillObservationDraft(savedCar(blank));
  assert.equal(fromBlank.source, 'blank');
  assert.equal(fromBlank.rank, null);
  assert.equal(fromBlank.top_speed_mph, null);
  assert.equal(observationSourceLabel(savedCar(blank)), fromBlank.sourceLabel);
  assert.match(fromBlank.sourceLabel, /[Uu]nknown/);
});

test('parts or profile change marks freshness required', () => {
  const car = savedCar(workspace());
  const draft = prefillObservationDraft(car);
  assert.equal(draft.freshnessRequired, false);
  const changed = markFreshnessRequired(draft, {parts: changedParts(), profile: car.raw.upgStar});
  assert.equal(changed.freshnessRequired, true);
  assert.equal(changed.freshnessConfirmed, false);
  const profileChanged = markFreshnessRequired(draft, {parts: car.parts, profile: 3});
  assert.equal(profileChanged.freshnessRequired, true);
  const same = markFreshnessRequired(draft, {parts: car.parts, evoParts: car.evoParts, profile: car.raw.upgStar});
  assert.equal(same.freshnessRequired, false);
  assert.equal(markFreshnessRequired(draft).freshnessRequired, true);
});

test('owned-star change marks freshness required', () => {
  const car = savedCar(workspace());
  const draft = prefillObservationDraft(car);
  assert.equal(draft.configuration.ownedStars, 5);
  const same = {parts: car.parts, evoParts: car.evoParts, profile: car.raw.upgStar};
  assert.equal(markFreshnessRequired(draft, {...same, ownedStars: 5}).freshnessRequired, false);
  assert.equal(markFreshnessRequired(draft, {...same, ownedStars: 4}).freshnessRequired, true);
});

test('owned-star change alone is one revision, stales current, and keeps parts and history raw', () => {
  const state = workspace({blueprintInventory: {balance: 3, observedStars: 5, provenance: 'operator_manual'}, blueprintInventoryObservedLocked: false});
  const prior = savedCar(state);
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: structuredClone(prior.parts), profile: prior.raw.upgStar, ownedStars: 6},
    observationDraft: {},
    mode: 'parts_only',
  });
  const car = savedCar(next);
  assert.equal(car.raw.star, 6);
  assert.equal(car.revision, prior.revision + 1);
  assert.equal(car.status, 'stale');
  assert.deepEqual(car.parts, prior.parts);
  assert.equal(car.history.at(-1).configuration.raw.star, 5, 'history keeps the prior raw');
  assert.equal(car.blueprintInventoryObservedLocked, null, 'star change invalidates wallet freshness');
  assert.equal(state.cars[0].raw.star, 5, 'input state untouched');
});

test('owned stars + stats writes stars and the draft observation in one revision', () => {
  const state = workspace();
  const prior = savedCar(state);
  const next = confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: changedParts(), profile: 4, ownedStars: 4},
    observationDraft: {rank: 3500, freshnessConfirmed: true},
    mode: 'parts_and_stats',
  });
  const car = savedCar(next);
  assert.equal(car.raw.star, 4);
  assert.equal(car.revision, prior.revision + 1);
  assert.equal(car.status, 'draft');
  assert.equal(car.current.rank, 3500);
});

test('parts_only with unchanged owned stars and parts records nothing', () => {
  const state = workspace();
  const prior = savedCar(state);
  assert.throws(() => confirmCustomBuild({
    state,
    carId: CAR_ID,
    partsDraft: {parts: structuredClone(prior.parts), profile: prior.raw.upgStar, ownedStars: prior.raw.star},
    observationDraft: {},
    mode: 'parts_only',
  }), /No configuration changes/);
});

test('owned stars must be a whole number from 1', () => {
  const state = workspace();
  const prior = savedCar(state);
  for (const ownedStars of [0, 2.5, '5']) {
    assert.throws(() => confirmCustomBuild({
      state,
      carId: CAR_ID,
      partsDraft: {parts: changedParts(), profile: prior.raw.upgStar, ownedStars},
      observationDraft: {},
      mode: 'parts_only',
    }), /Owned stars/);
  }
});

test('unknown confirm mode is rejected', () => {
  const state = workspace();
  assert.throws(
    () => confirmCustomBuild({
      state,
      carId: CAR_ID,
      partsDraft: {parts: changedParts(), profile: 5},
      observationDraft: {freshnessConfirmed: true, rank: 4100},
      mode: 'verified',
    }),
    /mode/,
  );
});
