import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {empty, ingest} from '../src/model.js';
import {GOLD_MAX_ACCEPTANCE_PROVENANCE} from '../src/gold-max-config.js';
import {NO_EIP_ACCEPTANCE_PROVENANCE} from '../src/no-eip-config.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence} from '../src/configuration-evidence.js';
import {
  deriveMissingEpics,
  planCandidateRefresh,
  applyCandidateRefresh,
  eligibleRefreshIds,
  summarizeRefreshPlan,
} from '../src/refresh-candidates.js';
import {
  REFRESH_CATALOG_FIXTURE_ENV,
  REFRESH_GARAGE_FIXTURE_ENV,
  UNIT_CATALOG_FIXTURE,
  UNIT_GARAGE_FIXTURE,
  privateRefreshFixture,
  unitRefreshFixture,
} from './helpers/refresh-garage-fixture.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const STOCK_STATS = {rank: 1000, top_speed_mph: 150, acceleration: 60, handling: 40, nitro: 30};
const GOLD_STATS = {rank: 3000, top_speed_mph: 200, acceleration: 80, handling: 60, nitro: 50};
const PROFILE_STATS = {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40};
const NO_EIP_STATS = {rank: 1800, top_speed_mph: 170, acceleration: 66, handling: 48, nitro: 36};
const RELEASE = 'workspace:selected';
const PROVIDER = 'workspace';

function epicMap(partial = {}) {
  return {top_speed: 0, acceleration: 0, handling: 0, nitro: 0, ...partial};
}

function partsFromEpics(epics) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 2,
    common: 1,
    rare: 1,
    epic: epics[metric],
  }]));
}

/** Package schedule: stage 2 / common 1 / rare 1 at 1★, every epic slot at the profile star. */
function upgradeSchedule(epic, profile) {
  const rows = [];
  for (const metric of METRICS) {
    rows.push({metric, kind: 'stage', slot: 1, required_stars: 1});
    rows.push({metric, kind: 'stage', slot: 2, required_stars: 1});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 1});
    for (let slot = 1; slot <= (epic[metric] ?? 0); slot++) {
      rows.push({metric, kind: 'epic', slot, required_stars: Math.max(1, profile)});
    }
  }
  return rows;
}

/** Fully recorded stock package (explicit zeros, not unknown). */
function stockParts() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {stage: 0, common: 0, rare: 0, epic: 0}]));
}

function reference(id, {
  release = RELEASE,
  provider = PROVIDER,
  maxStars = 4,
  profile = maxStars,
  epic = {},
  profileStats = GOLD_STATS,
  noEipStats = NO_EIP_STATS,
  includeProfileStats = true,
} = {}) {
  const slots = epicMap(epic);
  const star_profiles = {
    [profile]: includeProfileStats ? {stats: profileStats, epic: slots} : {epic: slots},
  };
  if (profile !== maxStars) {
    star_profiles[maxStars] = {stats: GOLD_STATS, epic: epicMap(epic)};
  }
  return {
    car_id: id,
    release_id: release,
    provider,
    max_stars: maxStars,
    stock_stats: STOCK_STATS,
    no_eip_stats: noEipStats,
    raw: {
      game_version_compatible: true,
      game_version: 'test',
      upgrade_costs_complete: true,
      upgrade_costs: upgradeSchedule(slots, profile),
      star_profiles,
      epic_effects: Object.fromEntries(METRICS.map((attribute) => [attribute, {
        stat_gain: 2,
        stat_validated: true,
        rank_gain: 5,
        rank_validated: true,
      }])),
    },
  };
}

function garage(rows, catalog = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: rows.map((row) => ({
      carId: row.id,
      car: row.name || row.id,
      locked: !!row.locked,
      star: row.star ?? 4,
      upgStar: row.upgStar ?? 4,
      evo: !!row.evo,
      oc: !!row.oc,
      noEip: !!row.noEip,
      ...(row.manualRank != null ? {manualRank: row.manualRank} : {}),
    })),
  });
  for (const row of rows) {
    const car = state.cars.find((item) => item.raw.carId === row.id);
    if (row.parts) car.parts = row.parts;
    if (row.revision != null) car.revision = row.revision;
    if (row.quickCandidate) car.quickCandidate = row.quickCandidate;
    if (row.displayCapture) car.displayCapture = row.displayCapture;
    if (row.confirmation) car.configurationConfirmation = row.confirmation;
    if (row.current) {
      car.current = row.current;
      car.status = 'verified';
    }
    if (row.history) car.history = row.history;
    if (row.evoParts) car.evoParts = row.evoParts;
  }
  state.catalog = catalog;
  return state;
}

function byId(list, id) {
  return list.find((row) => row.id === id);
}

const goldEpic = {top_speed: 1, acceleration: 1, handling: 0, nitro: 1};
const goldParts = partsFromEpics(goldEpic);
const selectedLimits = {top_speed: 2, acceleration: 1, handling: 0, nitro: 1};
const selectedInstalled = {top_speed: 1, acceleration: 1, handling: 0, nitro: 0};
const noEipLimits = {top_speed: 1, acceleration: 0, handling: 0, nitro: 1};

function goldRef() {
  return reference('gold', {epic: goldEpic, profileStats: GOLD_STATS});
}

test('stock profile derives an empty missing map even when installed parts are unknown', () => {
  const state = garage([{id: 'stock', upgStar: 0, parts: {}}]);
  const ref = reference('stock');
  assert.deepEqual(deriveMissingEpics(state.cars[0], ref, 0), {
    ok: true,
    missing: {},
    reason: null,
  });
});

test('no-EIP derives every profile epic slot as missing and does not read unknown parts', () => {
  const state = garage([{id: 'noeip', noEip: true, upgStar: 4, parts: {}}]);
  const ref = reference('noeip', {epic: noEipLimits, profileStats: GOLD_STATS});
  assert.deepEqual(deriveMissingEpics(state.cars[0], ref, 4), {
    ok: true,
    missing: epicMap(noEipLimits),
    reason: null,
  });
});

test('gold-max installed epics derive an empty missing map', () => {
  const state = garage([{id: 'gold', parts: goldParts}]);
  assert.deepEqual(deriveMissingEpics(state.cars[0], goldRef(), 4), {
    ok: true,
    missing: {},
    reason: null,
  });
});

test('selected profile missing counts are slot limit minus installed epic', () => {
  const state = garage([{
    id: 'selected',
    star: 4,
    upgStar: 3,
    parts: partsFromEpics(selectedInstalled),
  }]);
  const ref = reference('selected', {
    maxStars: 5,
    profile: 3,
    epic: selectedLimits,
    profileStats: PROFILE_STATS,
  });
  assert.deepEqual(deriveMissingEpics(state.cars[0], ref, 3), {
    ok: true,
    missing: {top_speed: 1, nitro: 1},
    reason: null,
  });
});

test('explicit zero installed epics are missing slots, not treated as unknown', () => {
  const limits = {top_speed: 1, acceleration: 0, handling: 0, nitro: 0};
  const state = garage([{id: 'zero', parts: partsFromEpics({top_speed: 0, acceleration: 0, handling: 0, nitro: 0})}]);
  const ref = reference('zero', {epic: limits});
  assert.deepEqual(deriveMissingEpics(state.cars[0], ref, 4), {
    ok: true,
    missing: {top_speed: 1},
    reason: null,
  });
});

test('absent, null, or empty parts mean unknown installed configuration and fail closed', () => {
  const unknown = {ok: false, missing: null, reason: 'Unknown installed configuration'};

  const emptyParts = garage([{id: 'empty', parts: {}}]);
  assert.deepEqual(deriveMissingEpics(emptyParts.cars[0], goldRef(), 4), unknown);

  const nullParts = garage([{id: 'null-parts', parts: null}]);
  assert.deepEqual(deriveMissingEpics(nullParts.cars[0], goldRef(), 4), unknown);

  const absent = garage([{id: 'absent'}]);
  delete absent.cars[0].parts;
  assert.deepEqual(deriveMissingEpics(absent.cars[0], goldRef(), 4), unknown);
});

test('empty parts are not stock authorization at a nonzero profile', () => {
  const state = garage([{id: 'empty-selected', upgStar: 3, parts: {}}]);
  const ref = reference('empty-selected', {
    maxStars: 5,
    profile: 3,
    epic: selectedLimits,
    profileStats: PROFILE_STATS,
  });
  const derived = deriveMissingEpics(state.cars[0], ref, 3);
  assert.equal(derived.ok, false);
  assert.equal(derived.missing, null);
  assert.equal(derived.reason, 'Unknown installed configuration');
});

test('present parts with a null installed epic fail closed', () => {
  const partial = garage([{
    id: 'partial-unknown',
    parts: partsFromEpics({top_speed: 1, acceleration: 1, handling: 0, nitro: null}),
  }]);
  const partialDerived = deriveMissingEpics(partial.cars[0], goldRef(), 4);
  assert.equal(partialDerived.ok, false);
  assert.equal(partialDerived.missing, null);
  assert.equal(partialDerived.reason, 'Unknown installed epics');

  const omitted = structuredClone(partsFromEpics({top_speed: 1, acceleration: 1, handling: 0, nitro: 1}));
  delete omitted.nitro.epic;
  const omittedState = garage([{id: 'omitted', parts: omitted}]);
  const omittedDerived = deriveMissingEpics(omittedState.cars[0], goldRef(), 4);
  assert.equal(omittedDerived.ok, false);
  assert.equal(omittedDerived.missing, null);
  assert.equal(omittedDerived.reason, 'Unknown installed epics');
});

test('invalid installed epics fail closed', () => {
  const over = garage([{
    id: 'over',
    parts: partsFromEpics({top_speed: 3, acceleration: 1, handling: 0, nitro: 1}),
  }]);
  const negative = garage([{
    id: 'negative',
    parts: partsFromEpics({top_speed: -1, acceleration: 1, handling: 0, nitro: 1}),
  }]);
  const fraction = garage([{
    id: 'fraction',
    parts: partsFromEpics({top_speed: 1.5, acceleration: 1, handling: 0, nitro: 1}),
  }]);
  assert.equal(deriveMissingEpics(over.cars[0], goldRef(), 4).reason, 'Invalid installed epics');
  assert.equal(deriveMissingEpics(negative.cars[0], goldRef(), 4).reason, 'Invalid installed epics');
  assert.equal(deriveMissingEpics(fraction.cars[0], goldRef(), 4).reason, 'Invalid installed epics');
  for (const state of [over, negative, fraction]) {
    assert.equal(deriveMissingEpics(state.cars[0], goldRef(), 4).ok, false);
    assert.equal(deriveMissingEpics(state.cars[0], goldRef(), 4).missing, null);
  }
});

test('missing reference or epic limits fail closed for a positive profile', () => {
  const state = garage([{id: 'gold', parts: goldParts}]);
  const missingRef = deriveMissingEpics(state.cars[0], undefined, 4);
  assert.deepEqual(missingRef, {ok: false, missing: null, reason: 'Reference missing'});

  const fallback = goldRef();
  delete fallback.raw.star_profiles[4].epic;
  assert.deepEqual(deriveMissingEpics(state.cars[0], fallback, 4), {
    ok: true,
    missing: {},
    reason: null,
  });

  const ref = goldRef();
  delete ref.raw.star_profiles[4].epic;
  ref.raw.upgrade_costs_complete = false;
  const missingLimits = deriveMissingEpics(state.cars[0], ref, 4);
  assert.deepEqual(missingLimits, {ok: false, missing: null, reason: 'Unknown EIP limits'});
});

test('plan uses preview with derived missing maps for stock, gold-max, no-EIP, and selected profile', () => {
  const catalog = {
    stock: reference('stock'),
    gold: goldRef(),
    noeip: reference('noeip', {epic: noEipLimits, profileStats: GOLD_STATS}),
    selected: reference('selected', {
      maxStars: 5,
      profile: 3,
      epic: selectedLimits,
      profileStats: PROFILE_STATS,
    }),
  };
  const state = garage([
    {id: 'stock', upgStar: 0, parts: stockParts()},
    {id: 'gold', parts: goldParts},
    {id: 'noeip', noEip: true, upgStar: 4, parts: partsFromEpics(epicMap())},
    {id: 'selected', star: 4, upgStar: 3, parts: partsFromEpics(selectedInstalled)},
  ], catalog);

  const plan = planCandidateRefresh(state.cars, catalog);
  assert.deepEqual(plan.blocked, []);
  assert.deepEqual(plan.unchanged, []);

  const stock = byId(plan.eligible, 'stock');
  assert.deepEqual(stock.missing, {});
  assert.equal(stock.profile, 0);
  assert.deepEqual(stock.result.stats, STOCK_STATS);

  const gold = byId(plan.eligible, 'gold');
  assert.deepEqual(gold.missing, {});
  assert.deepEqual(gold.result.stats, GOLD_STATS);

  const noeip = byId(plan.eligible, 'noeip');
  assert.deepEqual(noeip.missing, epicMap(noEipLimits));
  assert.deepEqual(noeip.result.stats, NO_EIP_STATS);

  const selected = byId(plan.eligible, 'selected');
  assert.deepEqual(selected.missing, {top_speed: 1, nitro: 1});
  assert.equal(selected.profile, 3);
  assert.deepEqual(selected.result.stats, {
    rank: 1990,
    top_speed_mph: 178,
    acceleration: 70,
    handling: 50,
    nitro: 38,
  });
});

test('evo and overclock cars are blocked as modifier configuration', () => {
  const catalog = {
    evo: goldRef(),
    oc: reference('oc', {epic: goldEpic}),
  };
  catalog.evo.car_id = 'evo';
  const state = garage([
    {id: 'evo', evo: true, noEip: true, parts: {}},
    {id: 'oc', oc: true, parts: goldParts},
  ], catalog);
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.deepEqual(plan.eligible, []);
  assert.equal(byId(plan.blocked, 'evo').reason, 'modifier configuration');
  assert.equal(byId(plan.blocked, 'oc').reason, 'modifier configuration');
});

test('empty parts with a manual rank are blocked as unknown installed configuration', () => {
  const catalog = {gold: goldRef()};
  const state = garage([
    {id: 'gold', name: 'Known', parts: goldParts, manualRank: 4321},
    {id: 'unknown', name: 'Unknown', parts: {}, manualRank: 1111},
    {
      id: 'partial-unknown',
      name: 'Partial',
      parts: partsFromEpics({top_speed: 1, acceleration: 1, handling: 0, nitro: null}),
      manualRank: 2222,
    },
  ], catalog);
  catalog.unknown = goldRef();
  catalog.unknown.car_id = 'unknown';
  catalog['partial-unknown'] = goldRef();
  catalog['partial-unknown'].car_id = 'partial-unknown';
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.equal(byId(plan.eligible, 'unknown'), undefined);
  const unknown = byId(plan.blocked, 'unknown');
  assert.equal(unknown.reason, 'Unknown installed configuration');
  assert.equal(unknown.missing, null);
  assert.equal(byId(plan.blocked, 'partial-unknown').reason, 'Unknown installed epics');
  assert.equal(byId(plan.eligible, 'gold').performanceOnly, true);
  assert.equal(byId(plan.eligible, 'gold').result.stats.rank, null);
  assert.equal(byId(plan.eligible, 'gold').result.stats.top_speed_mph, GOLD_STATS.top_speed_mph);
});

test('compatible quickCandidate at the current revision is unchanged', () => {
  const catalog = {gold: goldRef()};
  const state = garage([{
    id: 'gold',
    revision: 4,
    parts: goldParts,
    quickCandidate: {
      profile: 4,
      missing: {},
      stats: {...GOLD_STATS},
      release: RELEASE,
      revision: 4,
      recorded: '2026-01-01T00:00:00.000Z',
    },
  }], catalog);
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.equal(plan.eligible.length, 0);
  assert.equal(plan.blocked.length, 0);
  assert.equal(byId(plan.unchanged, 'gold').revision, 4);
  assert.deepEqual(byId(plan.unchanged, 'gold').missing, {});

  state.cars[0].quickCandidate.revision = 3;
  const stale = planCandidateRefresh(state.cars, catalog);
  assert.equal(byId(stale.eligible, 'gold').revision, 4);
  assert.equal(stale.unchanged.length, 0);

  state.cars[0].quickCandidate.revision = 4;
  state.cars[0].quickCandidate.release = null;
  const otherRelease = planCandidateRefresh(state.cars, catalog);
  assert.equal(byId(otherRelease.eligible, 'gold').id, 'gold');
});

test('null catalog release matches a null quickCandidate release', () => {
  const ref = goldRef();
  ref.release_id = null;
  const state = garage([{
    id: 'gold',
    revision: 2,
    parts: goldParts,
    quickCandidate: {
      profile: 4,
      missing: {},
      stats: {...GOLD_STATS},
      release: null,
      revision: 2,
    },
  }], {gold: ref});
  const plan = planCandidateRefresh(state.cars, {gold: ref});
  assert.equal(plan.eligible.length, 0);
  assert.equal(byId(plan.unchanged, 'gold').id, 'gold');
});

test('apply stamps the current revision and does not touch parts, captures, confirmations, verified, or manual rank', () => {
  const confirmation = {
    kind: GOLD_MAX_ACCEPTANCE_PROVENANCE,
    confirmed_at: '2026-02-01T00:00:00.000Z',
    revision: 4,
    note: 'acceptance tooling gold-max',
  };
  const capture = {revision: 4, captured_at: '2026-02-02T00:00:00.000Z', parsed: {speed_unit: 'mph'}};
  const current = {
    rank: 2500,
    top_speed_mph: 190,
    acceleration: 75,
    handling: 55,
    nitro: 45,
    recorded: '2026-02-03T00:00:00.000Z',
    source: 'manual in-game observation',
    mode: 'Normal',
  };
  const history = [{revision: 3, status: 'verified'}];
  const evoParts = {nitro: {epic: 0}};
  const catalog = {
    gold: goldRef(),
    manual: goldRef(),
    noeip: reference('noeip', {epic: noEipLimits, profileStats: GOLD_STATS}),
  };
  catalog.manual.car_id = 'manual';
  const state = garage([
    {
      id: 'gold',
      revision: 4,
      parts: goldParts,
      confirmation,
      displayCapture: capture,
      current,
      history,
      evoParts,
    },
    {
      id: 'manual',
      revision: 4,
      parts: structuredClone(goldParts),
      manualRank: 4321,
      confirmation: {...confirmation, kind: GOLD_MAX_ACCEPTANCE_PROVENANCE},
    },
    {
      id: 'noeip',
      noEip: true,
      revision: 6,
      parts: partsFromEpics(epicMap()),
      confirmation: {kind: NO_EIP_ACCEPTANCE_PROVENANCE, revision: 6},
    },
  ], catalog);
  const snapshot = structuredClone(state);
  const next = applyCandidateRefresh(state, {catalog, ids: ['gold', 'manual', 'noeip', 'evo']});

  assert.deepEqual(state, snapshot);
  assert.equal(next.cars.find((car) => car.raw.carId === 'gold').revision, 4);
  const gold = next.cars.find((car) => car.raw.carId === 'gold');
  assert.equal(gold.quickCandidate.revision, 4);
  assert.equal(gold.quickCandidate.profile, 4);
  assert.deepEqual(gold.quickCandidate.missing, {});
  assert.deepEqual(gold.quickCandidate.stats, GOLD_STATS);
  assert.equal(gold.quickCandidate.release, RELEASE);
  assert.equal(gold.quickCandidate.calculation_policy_release, RELEASE);
  assert.equal(gold.quickCandidate.calculation_policy_provider, PROVIDER);
  assert.equal(gold.quickCandidate.performanceOnly, false);
  assert.equal(typeof gold.quickCandidate.recorded, 'string');
  assert.deepEqual(gold.parts, goldParts);
  assert.deepEqual(gold.displayCapture, capture);
  assert.deepEqual(gold.configurationConfirmation, confirmation);
  assert.equal(gold.configurationConfirmation.kind, GOLD_MAX_ACCEPTANCE_PROVENANCE);
  assert.deepEqual(gold.current, current);
  assert.equal(gold.status, 'verified');
  assert.deepEqual(gold.history, history);
  assert.deepEqual(gold.evoParts, evoParts);
  assert.equal(gold.raw.manualRank, undefined);

  const manual = next.cars.find((car) => car.raw.carId === 'manual');
  assert.equal(manual.revision, 4);
  assert.equal(manual.raw.manualRank, 4321);
  assert.equal(manual.quickCandidate.performanceOnly, true);
  assert.equal(manual.quickCandidate.stats.rank, null);
  assert.equal(manual.quickCandidate.stats.top_speed_mph, GOLD_STATS.top_speed_mph);
  assert.equal(manual.quickCandidate.rankReview.manualRank, 4321);
  assert.equal(manual.configurationConfirmation.kind, GOLD_MAX_ACCEPTANCE_PROVENANCE);

  const noeip = next.cars.find((car) => car.raw.carId === 'noeip');
  assert.equal(noeip.revision, 6);
  assert.equal(noeip.quickCandidate.revision, 6);
  assert.deepEqual(noeip.quickCandidate.missing, epicMap(noEipLimits));
  assert.deepEqual(noeip.quickCandidate.stats, NO_EIP_STATS);
  assert.equal(noeip.configurationConfirmation.kind, NO_EIP_ACCEPTANCE_PROVENANCE);
  assert.deepEqual(noeip.parts, partsFromEpics(epicMap()));
});

test('apply writes only selected eligible cars and skips unchanged and blocked ids', () => {
  const catalog = {
    gold: goldRef(),
    stock: reference('stock'),
    evo: goldRef(),
    unknown: goldRef(),
    'partial-unknown': goldRef(),
  };
  catalog.evo.car_id = 'evo';
  catalog.unknown.car_id = 'unknown';
  catalog['partial-unknown'].car_id = 'partial-unknown';
  const state = garage([
    {
      id: 'gold',
      revision: 1,
      parts: goldParts,
      quickCandidate: {
        profile: 4,
        missing: {},
        stats: {...GOLD_STATS},
        release: RELEASE,
        revision: 1,
        recorded: 'keep-me',
      },
    },
    {id: 'stock', upgStar: 0, parts: stockParts()},
    {id: 'evo', evo: true, parts: goldParts},
    {id: 'unknown', parts: {}},
    {
      id: 'partial-unknown',
      parts: partsFromEpics({top_speed: 1, acceleration: 1, handling: 0, nitro: null}),
    },
  ], catalog);

  const next = applyCandidateRefresh(state, {
    catalog,
    ids: ['gold', 'stock', 'evo', 'unknown', 'partial-unknown'],
  });
  const gold = next.cars.find((car) => car.raw.carId === 'gold');
  const stock = next.cars.find((car) => car.raw.carId === 'stock');
  const evo = next.cars.find((car) => car.raw.carId === 'evo');
  const unknown = next.cars.find((car) => car.raw.carId === 'unknown');
  const partial = next.cars.find((car) => car.raw.carId === 'partial-unknown');
  assert.equal(gold.quickCandidate.recorded, 'keep-me');
  assert.equal(gold.revision, 1);
  assert.deepEqual(stock.quickCandidate.stats, STOCK_STATS);
  assert.equal(stock.quickCandidate.revision, 0);
  assert.equal(stock.revision, 0);
  assert.equal(evo.quickCandidate, undefined);
  assert.equal(unknown.quickCandidate, undefined);
  assert.equal(partial.quickCandidate, undefined);

  const stockOnly = applyCandidateRefresh(state, {catalog, ids: ['stock']});
  assert.equal(stockOnly.cars.find((car) => car.raw.carId === 'gold').quickCandidate.recorded, 'keep-me');
  assert.ok(stockOnly.cars.find((car) => car.raw.carId === 'stock').quickCandidate);
  assert.equal(applyCandidateRefresh(state, {catalog, ids: []}).cars.every((car) => {
    if (car.raw.carId === 'gold') return car.quickCandidate.recorded === 'keep-me';
    return car.quickCandidate == null;
  }), true);
});

test('apply uses the catalog argument and does not switch to an ASEC catalog on the workspace', () => {
  const workspace = goldRef();
  workspace.provider = 'merged-strict';
  workspace.release_id = 'merged:1';
  const asec = goldRef();
  asec.provider = 'asec';
  asec.release_id = 'asec-only';
  asec.raw = {
    ...asec.raw,
    star_profiles: {
      4: {
        stats: {rank: 1111, top_speed_mph: 111, acceleration: 11, handling: 11, nitro: 11},
        epic: epicMap(goldEpic),
      },
    },
  };
  const state = garage([{id: 'gold', revision: 2, parts: goldParts}], {gold: asec});
  const next = applyCandidateRefresh(state, {catalog: {gold: workspace}, ids: ['gold']});
  const saved = next.cars[0].quickCandidate;
  assert.equal(saved.calculation_policy_provider, 'merged-strict');
  assert.equal(saved.calculation_policy_release, 'merged:1');
  assert.equal(saved.release, 'merged:1');
  assert.equal(saved.stats.top_speed_mph, GOLD_STATS.top_speed_mph);
  assert.equal(next.catalog.gold.provider, 'asec');
  assert.equal(state.catalog.gold.provider, 'asec');
  assert.equal(state.cars[0].quickCandidate, undefined);

  const fallback = applyCandidateRefresh(garage(
    [{id: 'gold', parts: goldParts}],
    {gold: workspace},
  ), {ids: ['gold']});
  assert.equal(fallback.cars[0].quickCandidate.calculation_policy_provider, 'merged-strict');
  assert.equal(fallback.cars[0].quickCandidate.stats.top_speed_mph, GOLD_STATS.top_speed_mph);
});

test('synthetic cohorts plan, apply, and then skip unchanged without a live garage fixture', () => {
  const rows = [
    {id: 'stock', upgStar: 0, parts: stockParts()},
    {id: 'gold', parts: goldParts, confirmation: {kind: GOLD_MAX_ACCEPTANCE_PROVENANCE, revision: 0}},
    {id: 'noeip', noEip: true, parts: partsFromEpics(epicMap()), confirmation: {kind: NO_EIP_ACCEPTANCE_PROVENANCE, revision: 0}},
    {id: 'selected', star: 4, upgStar: 3, parts: partsFromEpics(selectedInstalled)},
    {id: 'zero', parts: partsFromEpics({top_speed: 0, acceleration: 0, handling: 0, nitro: 0})},
    {id: 'manual', parts: structuredClone(goldParts), manualRank: 4321},
    {id: 'evo', evo: true, parts: goldParts},
    {id: 'oc', oc: true, parts: {}},
    {id: 'unknown', parts: {}},
    {id: 'invalid', parts: partsFromEpics({top_speed: 9, acceleration: 1, handling: 0, nitro: 1})},
    {id: 'partial-unknown', parts: partsFromEpics({top_speed: 1, acceleration: 1, handling: 0, nitro: null})},
    {id: 'no-limits', parts: goldParts},
    {id: 'no-ref', parts: goldParts},
    {id: 'locked', locked: true, parts: goldParts},
  ];
  const noLimits = goldRef();
  noLimits.car_id = 'no-limits';
  delete noLimits.raw.star_profiles[4].epic;
  noLimits.raw.upgrade_costs_complete = false;
  const catalog = {
    stock: reference('stock'),
    gold: goldRef(),
    noeip: reference('noeip', {epic: noEipLimits, profileStats: GOLD_STATS}),
    selected: reference('selected', {maxStars: 5, profile: 3, epic: selectedLimits, profileStats: PROFILE_STATS}),
    zero: reference('zero', {epic: {top_speed: 1}}),
    manual: reference('manual', {epic: goldEpic}),
    evo: reference('evo', {epic: goldEpic}),
    oc: reference('oc', {epic: goldEpic}),
    unknown: reference('unknown', {epic: goldEpic}),
    invalid: reference('invalid', {epic: goldEpic}),
    'partial-unknown': reference('partial-unknown', {epic: goldEpic}),
    'no-limits': noLimits,
  };
  const state = garage(rows, catalog);
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.deepEqual(plan.eligible.map((row) => row.id), ['stock', 'gold', 'noeip', 'selected', 'zero', 'manual']);
  assert.deepEqual(plan.blocked.map((row) => [row.id, row.reason]), [
    ['evo', 'modifier configuration'],
    ['oc', 'modifier configuration'],
    ['unknown', 'Unknown installed configuration'],
    ['invalid', 'Invalid installed epics'],
    ['partial-unknown', 'Unknown installed epics'],
    ['no-limits', 'Unknown EIP limits'],
    ['no-ref', 'Reference missing'],
  ]);
  assert.equal(plan.unchanged.length, 0);
  assert.equal(plan.eligible.some((row) => row.id === 'locked'), false);
  assert.equal(plan.blocked.some((row) => row.id === 'locked'), false);
  assert.deepEqual(byId(plan.eligible, 'zero').result.stats, NO_EIP_STATS);
  assert.deepEqual(byId(plan.eligible, 'zero').missing, {top_speed: 1});
  assert.equal(byId(plan.eligible, 'unknown'), undefined);

  const applied = applyCandidateRefresh(state, {
    catalog,
    ids: plan.eligible.map((row) => row.id).concat(plan.blocked.map((row) => row.id)),
  });
  for (const car of applied.cars) {
    const original = state.cars.find((item) => item.raw.carId === car.raw.carId);
    assert.equal(car.revision, original.revision);
    assert.deepEqual(car.parts, original.parts);
    assert.deepEqual(car.configurationConfirmation, original.configurationConfirmation);
    assert.equal(car.raw.manualRank, original.raw.manualRank);
  }
  assert.equal(applied.cars.find((car) => car.raw.carId === 'gold').configurationConfirmation.kind, GOLD_MAX_ACCEPTANCE_PROVENANCE);
  assert.equal(applied.cars.find((car) => car.raw.carId === 'noeip').configurationConfirmation.kind, NO_EIP_ACCEPTANCE_PROVENANCE);
  assert.equal(applied.cars.find((car) => car.raw.carId === 'unknown').quickCandidate, undefined);
  assert.equal(applied.cars.find((car) => car.raw.carId === 'partial-unknown').quickCandidate, undefined);

  const again = planCandidateRefresh(applied.cars, catalog);
  assert.deepEqual(again.unchanged.map((row) => row.id), ['stock', 'gold', 'noeip', 'selected', 'zero', 'manual']);
  assert.equal(again.eligible.length, 0);
  const kept = applyCandidateRefresh(applied, {catalog, ids: ['gold']});
  assert.equal(
    kept.cars.find((car) => car.raw.carId === 'gold').quickCandidate.recorded,
    applied.cars.find((car) => car.raw.carId === 'gold').quickCandidate.recorded,
  );
});

/** Empty-parts cars block as unknown; refreshed rows always have recorded parts. Never mutates state. */
function assertEmptyPartsBlockedAsUnknown(state, catalog) {
  const before = structuredClone(state);
  const plan = planCandidateRefresh(state.cars, catalog);
  const carById = new Map(state.cars.map((car) => [car.raw.carId, car]));
  const unknownRows = plan.blocked.filter((row) => row.reason === 'Unknown installed configuration');
  for (const row of unknownRows) {
    const parts = carById.get(row.id)?.parts;
    assert.ok(parts == null || Object.keys(parts).length === 0, `${row.id} blocked as unknown with non-empty parts`);
    assert.equal(row.missing, null);
  }
  for (const row of [...plan.eligible, ...plan.unchanged]) {
    const car = carById.get(row.id);
    const stockOrNoEip = row.profile === 0 || car.raw.noEip || car.raw.evo || car.raw.oc;
    const parts = car.parts;
    assert.ok(stockOrNoEip || (parts && Object.keys(parts).length > 0), `${row.id} refreshed with unknown parts`);
  }
  assert.deepEqual(state, before);
  return plan;
}

test('committed garage fixture blocks empty-parts cars as unknown installed configuration', () => {
  const fixture = unitRefreshFixture();
  assert.equal(fixture.garagePath, UNIT_GARAGE_FIXTURE);
  assert.equal(fixture.schema, 'garageledger-1');
  const plan = assertEmptyPartsBlockedAsUnknown(fixture.state, fixture.catalog);
  assert.deepEqual(plan.eligible.map((row) => [row.id, row.evidenceClass]), [
    ['fixture-stock', EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT],
    ['fixture-gold', EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT],
  ]);
  assert.deepEqual(plan.blocked.map((row) => [row.id, row.reason]), [
    ['fixture-gold-empty', 'Unknown installed configuration'],
    ['fixture-selected-empty', 'Unknown installed configuration'],
    ['fixture-noeip-empty', 'Unknown installed configuration'],
    ['fixture-evo', 'modifier configuration'],
    ['fixture-no-reference', 'Reference missing'],
  ]);
  assert.deepEqual(plan.unchanged, []);
});

test('private garage export check runs only from an explicit, schema-valid env path', (t) => {
  const fixture = privateRefreshFixture();
  if (fixture.skip) {
    t.skip(fixture.skip);
    return;
  }
  assertEmptyPartsBlockedAsUnknown(fixture.state, fixture.catalog);
});

test('fixture selection ignores a private/ decoy and rejects it by schema when named explicitly', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gl-refresh-fixture-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const privateDir = join(root, 'private');
  mkdirSync(privateDir);
  const decoy = {
    cars: [{carId: 'decoy', star: 4, upgStar: 4, maxStars: 4, locked: false}],
    revision: 7,
    fingerprint: 'decoy',
    workspace_id: 'decoy',
  };
  const exportDoc = {
    a9garage_export: 1,
    exported_at: '2026-12-08T00:00:00.000Z',
    cars: [{carId: 'fixture-gold-empty', car: 'Fixture gold', star: 4, upgStar: 4, oc: false, evo: false, noEip: false, locked: false}],
  };
  writeFileSync(join(privateDir, 'a9-full-rank-garage-carids.json'), JSON.stringify(decoy));
  writeFileSync(join(privateDir, 'garage-2026-12-08.json'), JSON.stringify(exportDoc));
  writeFileSync(join(privateDir, 'asec-cohort-normalized.json'), readFileSync(UNIT_CATALOG_FIXTURE, 'utf8'));
  // The scan this replaces picked the alphabetically first /garage.*\.json$/ name: the decoy.
  assert.equal(readdirSync(privateDir).sort().find((name) => /garage.*\.json$/i.test(name)), 'a9-full-rank-garage-carids.json');

  const ordinary = unitRefreshFixture();
  assert.equal(ordinary.garagePath, UNIT_GARAGE_FIXTURE);
  assert.equal(ordinary.catalogPath, UNIT_CATALOG_FIXTURE);
  assert.ok(!ordinary.garagePath.startsWith(root));
  assert.equal(ordinary.state.cars.some((car) => car.raw.carId === 'decoy'), false);

  assert.match(privateRefreshFixture({env: {}, root}).skip, new RegExp(`${REFRESH_GARAGE_FIXTURE_ENV} is not set`));
  const named = privateRefreshFixture({
    env: {
      [REFRESH_GARAGE_FIXTURE_ENV]: 'private/a9-full-rank-garage-carids.json',
      [REFRESH_CATALOG_FIXTURE_ENV]: 'private/asec-cohort-normalized.json',
    },
    root,
  });
  assert.match(named.skip, /not a garageledger-1 backup or a9garage_export garage export/);

  const real = privateRefreshFixture({
    env: {
      [REFRESH_GARAGE_FIXTURE_ENV]: 'private/garage-2026-12-08.json',
      [REFRESH_CATALOG_FIXTURE_ENV]: 'private/asec-cohort-normalized.json',
    },
    root,
  });
  assert.equal(real.skip, undefined);
  assert.equal(real.schema, 'a9garage_export');
  assert.equal(real.garagePath, join(privateDir, 'garage-2026-12-08.json'));
  const plan = assertEmptyPartsBlockedAsUnknown(real.state, real.catalog);
  assert.deepEqual(plan.blocked.map((row) => [row.id, row.reason]), [
    ['fixture-gold-empty', 'Unknown installed configuration'],
  ]);
});

function partialRankGateScenario({rankValidated, manualRank}) {
  const ref = reference('partial', {epic: {top_speed: 2}});
  ref.raw.epic_effects.top_speed.rank_validated = rankValidated;
  const catalog = {partial: ref};
  const state = garage([{
    id: 'partial',
    parts: partsFromEpics({top_speed: 1, acceleration: 0, handling: 0, nitro: 0}),
    ...(manualRank != null ? {manualRank} : {}),
  }], catalog);
  return {state, catalog, plan: planCandidateRefresh(state.cars, catalog)};
}

test('rank-unvalidated partial EIP keeps manual rank as performance-only candidate', () => {
  const {state, plan} = partialRankGateScenario({rankValidated: false, manualRank: 2844});
  assert.deepEqual(plan.blocked, []);
  const row = byId(plan.eligible, 'partial');
  assert.equal(row.performanceOnly, true);
  assert.equal(row.result.stats.rank, null);
  assert.equal(row.result.stats.top_speed_mph, GOLD_STATS.top_speed_mph - 2);
  assert.equal(row.result.fieldStatus.rank, 'manual_rank_preserved');
  assert.equal(row.result.rankReview.manualRank, 2844);
  assert.equal(row.result.rankReview.calculatedRank, null);
  assert.equal(state.cars[0].raw.manualRank, 2844);
});

test('rank-unvalidated partial EIP without manual rank is not a complete candidate', () => {
  const {plan} = partialRankGateScenario({rankValidated: false, manualRank: null});
  assert.equal(byId(plan.blocked, 'partial').reason, 'Incomplete reference');
  assert.equal(byId(plan.blocked, 'partial').result.stats.rank, null);
});

test('rank-validated partial EIP subtracts rank without a manual rank', () => {
  const {plan} = partialRankGateScenario({rankValidated: true, manualRank: null});
  const row = byId(plan.eligible, 'partial');
  assert.equal(row.result.stats.rank, GOLD_STATS.rank - 5);
  assert.equal(row.performanceOnly, false);
});

function estimateScenario() {
  const catalog = {
    empty: reference('empty', {epic: goldEpic}),
    gold: goldRef(),
    stock: reference('stock'),
    manual: reference('manual', {epic: goldEpic}),
    noeip: reference('noeip', {epic: noEipLimits, profileStats: GOLD_STATS}),
    invalid: reference('invalid', {epic: goldEpic}),
  };
  const state = garage([
    {id: 'empty', name: 'Empty', parts: {}, revision: 3},
    {id: 'gold', parts: goldParts},
    {id: 'stock', upgStar: 0, parts: stockParts()},
    {id: 'manual', parts: {}, manualRank: 4321},
    {id: 'noeip', noEip: true, parts: {}},
    {id: 'invalid', parts: partsFromEpics({top_speed: 9, acceleration: 1, handling: 0, nitro: 1})},
  ], catalog);
  return {catalog, state};
}

test('default plan blocks empty parts and stamps installed-path classes', () => {
  const {catalog, state} = estimateScenario();
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.equal(byId(plan.blocked, 'empty').reason, 'Unknown installed configuration');
  assert.equal(byId(plan.blocked, 'empty').missing, null);
  assert.equal(byId(plan.blocked, 'manual').reason, 'Unknown installed configuration');
  assert.equal(byId(plan.blocked, 'noeip').reason, 'Unknown installed configuration');
  assert.equal(byId(plan.blocked, 'invalid').reason, 'Invalid installed epics');
  assert.deepEqual(plan.eligible.map((row) => row.id), ['gold', 'stock']);
  assert.equal(byId(plan.eligible, 'gold').evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(byId(plan.eligible, 'stock').evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(summarizeRefreshPlan(plan).estimates, 0);
});

test('includeProfileEstimates turns unknown installs into estimate-eligible rows without touching installed rows', () => {
  const {catalog, state} = estimateScenario();
  const plan = planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: true});
  const estimates = plan.eligible.filter((row) => row.evidenceClass === EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.deepEqual(estimates.map((row) => row.id).sort(), ['empty', 'manual', 'noeip']);
  assert.equal(byId(plan.eligible, 'gold').evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(byId(plan.eligible, 'stock').evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  // Known-bad installs are not rescued by the estimate path.
  assert.equal(byId(plan.blocked, 'invalid').reason, 'Invalid installed epics');
  assert.equal(summarizeRefreshPlan(plan).estimates, 3);

  const empty = byId(plan.eligible, 'empty');
  assert.deepEqual(empty.result.stats, GOLD_STATS);
  assert.deepEqual(empty.missing, {});
  assert.equal(empty.performanceOnly, false);
  // Operator noEip flag shapes the estimate stats but never upgrades the class.
  assert.deepEqual(byId(plan.eligible, 'noeip').result.stats, NO_EIP_STATS);
  // Manual rank stays performance-only.
  const manual = byId(plan.eligible, 'manual');
  assert.equal(manual.performanceOnly, true);
  assert.equal(manual.result.stats.rank, null);
});

test('estimate-only plan option never changes the default plan', () => {
  const {catalog, state} = estimateScenario();
  const off = planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: false});
  assert.deepEqual(off, planCandidateRefresh(state.cars, catalog));
});

test('apply stamps evidenceClass and keeps provenance, parts, revision, confirmations and verified state', () => {
  const {catalog, state} = estimateScenario();
  const confirmation = {kind: NO_EIP_ACCEPTANCE_PROVENANCE, revision: 0};
  state.cars.find((car) => car.raw.carId === 'noeip').configurationConfirmation = confirmation;
  const current = {rank: 1, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1, recorded: 'x', source: 'obs', mode: 'Normal'};
  const empty = state.cars.find((car) => car.raw.carId === 'empty');
  empty.current = current;
  empty.status = 'verified';
  const snapshot = structuredClone(state);
  const ids = ['empty', 'gold', 'stock', 'manual', 'noeip', 'invalid'];

  const installed = applyCandidateRefresh(state, {catalog, ids});
  assert.deepEqual(state, snapshot);
  assert.equal(installed.cars.find((car) => car.raw.carId === 'empty').quickCandidate, undefined);
  const gold = installed.cars.find((car) => car.raw.carId === 'gold');
  assert.equal(gold.quickCandidate.evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.deepEqual(gold.quickCandidate.provenance, [{method: 'direct_endpoint', endpoint: 'star_profile_4'}]);
  assert.equal(
    installed.cars.find((car) => car.raw.carId === 'stock').quickCandidate.evidenceClass,
    EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT,
  );

  const withEstimates = applyCandidateRefresh(state, {catalog, ids, includeProfileEstimates: true});
  for (const car of withEstimates.cars) {
    const original = state.cars.find((item) => item.raw.carId === car.raw.carId);
    assert.equal(car.revision, original.revision);
    assert.deepEqual(car.parts, original.parts);
    assert.deepEqual(car.configurationConfirmation, original.configurationConfirmation);
    assert.equal(car.raw.manualRank, original.raw.manualRank);
    assert.deepEqual(car.current, original.current);
    assert.equal(car.status, original.status);
  }
  const written = withEstimates.cars.find((car) => car.raw.carId === 'empty');
  assert.equal(written.status, 'verified');
  assert.equal(written.quickCandidate.evidenceClass, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.equal(written.quickCandidate.revision, 3);
  assert.deepEqual(written.quickCandidate.provenance, [{method: 'direct_endpoint', endpoint: 'star_profile_4'}]);
  assert.equal(withEstimates.cars.find((car) => car.raw.carId === 'invalid').quickCandidate, undefined);

  // The read-time classifier agrees with every write stamp.
  for (const car of withEstimates.cars) {
    if (!car.quickCandidate) continue;
    const evidence = classifyCandidateEvidence(car, catalog[car.raw.carId]);
    assert.equal(evidence.calculationEvidence, car.quickCandidate.evidenceClass, car.raw.carId);
  }
  assert.deepEqual(
    eligibleRefreshIds(planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: true})).sort(),
    ['empty', 'gold', 'manual', 'noeip', 'stock'],
  );
});

test('estimate rows are unchanged after write and legacy unstamped estimates get stamped on opt-in', () => {
  const {catalog, state} = estimateScenario();
  const applied = applyCandidateRefresh(state, {catalog, ids: ['empty'], includeProfileEstimates: true});
  const again = planCandidateRefresh(applied.cars, catalog, {includeProfileEstimates: true});
  assert.ok(byId(again.unchanged, 'empty'));

  const legacy = structuredClone(applied);
  delete legacy.cars.find((car) => car.raw.carId === 'empty').quickCandidate.evidenceClass;
  const restamp = planCandidateRefresh(legacy.cars, catalog, {includeProfileEstimates: true});
  assert.ok(byId(restamp.eligible, 'empty'));
});

test('installed-path class change rewrites a stamped candidate and unstamped installed candidates stay unchanged', () => {
  const {catalog, state} = estimateScenario();
  const applied = applyCandidateRefresh(state, {catalog, ids: ['gold']});
  const gold = applied.cars.find((car) => car.raw.carId === 'gold');
  const legacy = structuredClone(applied);
  delete legacy.cars.find((car) => car.raw.carId === 'gold').quickCandidate.evidenceClass;
  assert.ok(byId(planCandidateRefresh(legacy.cars, catalog).unchanged, 'gold'));
  gold.quickCandidate.evidenceClass = EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE;
  assert.ok(byId(planCandidateRefresh(applied.cars, catalog).eligible, 'gold'));
});

test('complete but package-inconsistent parts are blocked, not stamped as exact', () => {
  const catalog = {gold: goldRef()};
  const parts = partsFromEpics(goldEpic);
  parts.top_speed.stage = 1;
  const state = garage([{id: 'gold', parts}], catalog);
  const plan = planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: true});
  assert.equal(byId(plan.blocked, 'gold').reason, 'Installed parts inconsistent with endpoint');
  assert.equal(plan.eligible.length, 0);
});

test('partial parts without epics recorded are incomplete and estimate-only', () => {
  const catalog = {gold: goldRef()};
  const parts = partsFromEpics(goldEpic);
  parts.top_speed.stage = null;
  const state = garage([{id: 'gold', parts}], catalog);
  assert.equal(byId(planCandidateRefresh(state.cars, catalog).blocked, 'gold').reason, 'Incomplete installed configuration');
  const estimate = planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: true});
  assert.equal(byId(estimate.eligible, 'gold').evidenceClass, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
});

test('validated partial EIP on a package-consistent install stamps installed_configuration_calculation', () => {
  const ref = reference('partial', {epic: {top_speed: 2}});
  const catalog = {partial: ref};
  const state = garage([{
    id: 'partial',
    parts: partsFromEpics({top_speed: 1, acceleration: 0, handling: 0, nitro: 0}),
  }], catalog);
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.equal(byId(plan.eligible, 'partial').evidenceClass, EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION);
  const next = applyCandidateRefresh(state, {catalog, ids: ['partial']});
  assert.equal(next.cars[0].quickCandidate.evidenceClass, EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION);
});

test('unvalidated partial EIP is blocked on the installed path with unsupported fields null', () => {
  const ref = reference('partial', {epic: {top_speed: 2}});
  ref.raw.epic_effects.top_speed.stat_validated = false;
  ref.raw.epic_effects.top_speed.rank_validated = false;
  const catalog = {partial: ref};
  const state = garage([{
    id: 'partial',
    parts: partsFromEpics({top_speed: 1, acceleration: 0, handling: 0, nitro: 0}),
  }], catalog);
  const plan = planCandidateRefresh(state.cars, catalog);
  assert.equal(plan.eligible.length, 0);
  assert.equal(byId(plan.blocked, 'partial').result.stats.top_speed_mph, null);
});
