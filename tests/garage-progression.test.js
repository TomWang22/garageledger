import assert from 'node:assert/strict';
import test from 'node:test';
import {recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {CLASS_ORDER} from '../src/class-colors.js';
import {CONFIRMATION_STATUSES} from '../src/confirmation-provenance.js';
import {GOLD_MAX_ACCEPTANCE_PROVENANCE, GOLD_MAX_OPERATOR_PROVENANCE} from '../src/gold-max-config.js';
import {
  classifyStandardCompletion,
  compareToHistoricalBaseline,
  garageProgressionTallies,
  progressionPredicate,
  STANDARD_COMPLETION,
} from '../src/garage-progression.js';
import {NO_EIP_ACCEPTANCE_PROVENANCE} from '../src/no-eip-config.js';
import {PROFILE_ACCEPTANCE_PROVENANCE} from '../src/selected-profile-config.js';
import {STOCK_ACCEPTANCE_PROVENANCE, STOCK_PART_METRICS, emptyStockParts} from '../src/stock-config.js';

const C = STANDARD_COMPLETION;
const stats = {rank: 1000, top_speed_mph: 200, acceleration: 60, handling: 50, nitro: 80};

function reference({withEpics = true, ...overrides} = {}) {
  return {
    class: 'D',
    max_stars: 3,
    max_stats: stats,
    no_eip_stats: stats,
    stock_stats: stats,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [
        ...STOCK_PART_METRICS.flatMap(metric => [
          ...[1, 2, 3].map(slot => ({metric, kind: 'stage', slot, required_stars: slot})),
          {metric, kind: 'common', slot: 1, required_stars: 1},
          {metric, kind: 'rare', slot: 1, required_stars: 2},
        ]),
        ...(withEpics ? [
          {metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 1},
          {metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 2},
          {metric: 'handling', kind: 'epic', slot: 1, required_stars: 2},
          {metric: 'acceleration', kind: 'epic', slot: 1, required_stars: 3},
        ] : []),
      ],
      blueprint_schedule: {
        maxStars: 3,
        unlock: {kind: 'bp', cost: 5},
        transitions: {2: 10, 3: 15},
      },
    },
    ...overrides,
  };
}

function parts(stage, epic = {}) {
  return Object.fromEntries(STOCK_PART_METRICS.map(metric => [metric, {
    stage, common: 1, rare: stage >= 2 ? 1 : 0, epic: Object.hasOwn(epic, metric) ? epic[metric] : 0,
  }]));
}

function car(id, {star = 3, upgStar = star, evo, locked = false, ...rest} = {}) {
  return {
    active: !locked,
    raw: {carId: id, star, upgStar, locked, evo},
    ...rest,
  };
}

const maxEpics = {top_speed: 2, handling: 1, acceleration: 1};
const confirmation = kind => ({configurationConfirmation: {kind}});

test('max owned stars or a rank is not evidence of max upgrades', () => {
  const ref = reference();
  const lowerProfile = car('one', {upgStar: 2, parts: parts(2, {top_speed: 2, handling: 1})});
  assert.equal(classifyStandardCompletion(lowerProfile, ref), C.PARTIAL_UPGRADES);
  const rankOnly = {...lowerProfile, parts: {}, raw: {...lowerProfile.raw, manualRank: 1000}};
  assert.equal(classifyStandardCompletion(rankOnly, ref), C.UNKNOWN_UNSUPPORTED);
});

test('fully upgraded below max stars uses cumulative asymmetric owned-star caps', () => {
  const ref = reference();
  const mid = car('mid', {star: 2, upgStar: 1, parts: parts(2, {top_speed: 2, handling: 1})});
  assert.equal(classifyStandardCompletion(mid, ref), C.FULLY_UPGRADED_AT_STARS);
  // The same number installed, but one is not available until the next star.
  const wrongSlots = {...mid, parts: parts(2, {top_speed: 1, handling: 1, acceleration: 1})};
  assert.equal(classifyStandardCompletion(wrongSlots, ref), C.UNKNOWN_UNSUPPORTED);
});

test('regular max, no-EIP max and partial EIP are distinct', () => {
  const ref = reference();
  assert.equal(classifyStandardCompletion(car('mid', {star: 2, parts: parts(2)}), ref), C.REGULAR_MAXED_AT_STARS);
  assert.equal(classifyStandardCompletion(car('no-eip', {parts: parts(3)}), ref), C.NO_EIP_MAX);
  assert.equal(classifyStandardCompletion(car('partial', {star: 2, parts: parts(2, {top_speed: 1})}), ref), C.PARTIAL_EIP);
  assert.equal(classifyStandardCompletion(car('partial-max', {parts: parts(3, {top_speed: 1})}), ref), C.PARTIAL_EIP);
});

test('zero EIP slots mean fully upgraded below max and gold-max at max', () => {
  const ref = reference({withEpics: false});
  assert.equal(classifyStandardCompletion(car('mid', {star: 2, parts: parts(2)}), ref), C.FULLY_UPGRADED_AT_STARS);
  assert.equal(classifyStandardCompletion(car('max', {parts: parts(3)}), ref), C.GOLD_MAX);
  assert.equal(classifyStandardCompletion(car('bad', {parts: parts(3, {top_speed: 1})}), ref), C.UNKNOWN_UNSUPPORTED);
});

test('explicit zeros differ from unknown installed fields and incomplete schedules', () => {
  const ref = reference();
  assert.equal(classifyStandardCompletion(car('zero', {parts: emptyStockParts()}), ref), C.STOCK);
  assert.equal(classifyStandardCompletion(car('unknown', {upgStar: 0}), ref), C.UNKNOWN_UNSUPPORTED);
  assert.equal(classifyStandardCompletion(car('one-zero', {parts: {nitro: {epic: 0}}}), ref), C.UNKNOWN_UNSUPPORTED);
  const unknownEpic = car('unknown-epic', {parts: parts(3, {top_speed: null})});
  assert.equal(classifyStandardCompletion(unknownEpic, ref), C.REGULAR_MAXED_AT_STARS);
  const noSchedule = {...ref, raw: {upgrade_costs_complete: false}};
  assert.equal(classifyStandardCompletion(car('unsupported', {parts: parts(3, maxEpics)}), noSchedule), C.UNKNOWN_UNSUPPORTED);
});

test('gold-max comes from standard parts, not EVO, rank or preset eligibility', () => {
  const ref = reference();
  for (const evo of [true, false, null, undefined]) {
    const gold = car('gold', {evo, parts: parts(3, maxEpics)});
    gold.raw.manualRank = 1200;
    assert.equal(classifyStandardCompletion(gold, ref), C.GOLD_MAX);
  }
});

function fixture() {
  const cars = [
    car('gold-evo', {evo: true, parts: parts(3, maxEpics), ...confirmation(GOLD_MAX_ACCEPTANCE_PROVENANCE)}),
    car('gold-false', {class: 'S', evo: false, parts: parts(3, maxEpics), ...confirmation(GOLD_MAX_OPERATOR_PROVENANCE)}),
    car('gold-unknown', {evo: null, parts: parts(3), ...confirmation(GOLD_MAX_ACCEPTANCE_PROVENANCE)}),
    car('pending-other', {star: 2, parts: parts(2, {top_speed: 1}), ...confirmation(PROFILE_ACCEPTANCE_PROVENANCE)}),
    car('pending-stock', {parts: emptyStockParts(), ...confirmation(STOCK_ACCEPTANCE_PROVENANCE)}),
    car('pending-no-eip', {parts: parts(3), ...confirmation(NO_EIP_ACCEPTANCE_PROVENANCE)}),
    car('unknown-max', {maxStars: 3, upgStar: 0}),
  ];
  const catalog = Object.fromEntries(cars.slice(0, -1).map(({raw}) => [raw.carId, reference()]));
  catalog['gold-unknown'] = reference({withEpics: false});
  catalog['locked'] = reference();
  const locked = recordBlueprintInventory(car('locked', {locked: true, star: 0, evo: true}), {balance: 5}, null);
  cars[3] = recordBlueprintInventory(cars[3], {balance: 15}, null);
  return {cars, records: [...cars, locked, {...car('archived'), active: false}], catalog};
}

test('ownership, stars, EVO and standard completion count independently by class', () => {
  const t = garageProgressionTallies(fixture());
  assert.deepEqual(t.ownership, {tracked: 8, unlocked: 7, locked: 1});
  assert.deepEqual(t.stars, {atMax: 5, belowMax: 1, unknown: 1});
  assert.deepEqual(t.evo, {installed: 1, notInstalled: 1, unknown: 5});
  assert.equal(t.standard[C.GOLD_MAX], 3);
  assert.equal(t.standard[C.NO_EIP_MAX], 1);
  assert.equal(t.standard[C.PARTIAL_EIP], 1);
  assert.equal(t.standard[C.STOCK], 1);
  assert.equal(t.standard[C.UNKNOWN_UNSUPPORTED], 1);
  assert.equal(Object.values(t.standard).reduce((a, b) => a + b, 0), t.ownership.unlocked);
  assert.deepEqual(t.packages, {noEipMax: 2, goldMaxWithEvo: 1, goldMaxWithoutEvo: 1, goldMaxEvoUnknown: 1});
  assert.deepEqual(Object.keys(t.byClass), CLASS_ORDER);
  assert.deepEqual(t.byClass.D.ownership, {tracked: 6, unlocked: 5, locked: 1});
  assert.equal(t.byClass.D.stars.belowMax, 1);
  assert.equal(t.byClass.D.packages.goldMaxWithEvo, 1);
  assert.equal(t.byClass.S.standard[C.GOLD_MAX], 1);
  assert.equal(t.byClass.Unknown.stars.unknown, 1);
});

test('acceptance provenance families and operator confirmation do not control parts categories', () => {
  const t = garageProgressionTallies(fixture());
  assert.deepEqual(t.confirmation, {
    [CONFIRMATION_STATUSES.PENDING]: 5,
    [CONFIRMATION_STATUSES.OPERATOR]: 1,
    [CONFIRMATION_STATUSES.UNCONFIRMED]: 1,
  });
  assert.deepEqual(t.prepared, {goldMax: 2, noEip: 1, stock: 1, other: 1});
  assert.equal(t.byClass.S.prepared.goldMax, 0);
});

test('preset eligibility is separate from known installed parts and confirmation', () => {
  const refs = {available: reference(), stock: reference(), noEip: reference(), selected: reference()};
  const noEip = car('noEip');
  noEip.raw.noEip = true;
  const cars = [
    car('available'),
    car('stock', {upgStar: 0}),
    noEip,
    car('selected', {star: 2}),
    car('evo', {evo: true, parts: parts(3, maxEpics)}),
  ];
  const t = garageProgressionTallies({cars, catalog: {...refs, evo: reference()}});
  assert.deepEqual(t.presetEligible, {stock: 1, goldMax: 1, noEip: 1, selectedProfile: 1});
  assert.equal(t.standard[C.UNKNOWN_UNSUPPORTED], 4);
  assert.equal(t.standard[C.GOLD_MAX], 1);
  assert.equal(t.confirmation[CONFIRMATION_STATUSES.UNCONFIRMED], 5);
});

test('BP readiness counts real balances and separates locked unlocks from star-ups', () => {
  const t = garageProgressionTallies(fixture());
  assert.deepEqual(t.blueprints, {knownInventory: 2, unknownInventory: 6, readyToUnlock: 1, readyToStarUp: 1});
  assert.deepEqual(t.byClass.D.blueprints, {knownInventory: 2, unknownInventory: 4, readyToUnlock: 1, readyToStarUp: 1});
});

test('predicates use the same roster and evidence as tallies', () => {
  const {cars, records, catalog} = fixture();
  const t = garageProgressionTallies({cars, records, catalog});
  const count = kind => {
    const matches = progressionPredicate(kind);
    return records.filter(car => matches(car, catalog)).length;
  };
  for (const [kind, total] of Object.entries(t.standard)) assert.equal(count(kind), total, kind);
  for (const [kind, total] of Object.entries(t.ownership)) assert.equal(count(kind), total, kind);
  for (const [kind, total] of Object.entries(t.confirmation)) assert.equal(count(kind), total, kind);
  assert.equal(count('maximum'), t.stars.atMax);
  assert.equal(count('below_maximum'), t.stars.belowMax);
  assert.equal(count('unknown_stars'), t.stars.unknown);
  assert.equal(count('evo_installed'), t.evo.installed);
  assert.equal(count('evo_not_installed'), t.evo.notInstalled);
  assert.equal(count('evo_unknown'), t.evo.unknown);
  assert.equal(count('gold_max_with_evo'), t.packages.goldMaxWithEvo);
  assert.equal(count('gold_max_without_evo'), t.packages.goldMaxWithoutEvo);
  assert.equal(count('gold_max_evo_unknown'), t.packages.goldMaxEvoUnknown);
  assert.equal(count('no_eip_max_parts'), t.packages.noEipMax);
  assert.equal(count('bp_ready'), t.blueprints.readyToStarUp);
  assert.equal(count('bp_ready_to_unlock'), t.blueprints.readyToUnlock);
  assert.equal(count('unknown_inventory'), t.blueprints.unknownInventory);
  assert.throws(() => progressionPredicate('invalid'), /Unknown garage progression kind/);
});

test('historical comparison documents current, historical, and signed delta per metric', () => {
  const deltas = compareToHistoricalBaseline(garageProgressionTallies(fixture()));
  const expected = {
    tracked: [8, 300],
    unlocked: [7, 276],
    locked: [1, 24],
    atMaxStars: [5, 226],
    belowMaxStars: [1, 50],
    evoInstalled: [1, 13],
    goldMaxPrepared: [2, 138],
    noEipPrepared: [1, 8],
    stockPrepared: [1, 70],
    otherPrepared: [1, 11],
    notPrepared: [1, 49],
    goldMaxWithEvo: [1, 0],
    pending: [5, 227],
    operatorConfirmed: [1, 0],
  };
  assert.deepEqual(deltas, Object.fromEntries(Object.entries(expected).map(([key, [current, historical]]) => [
    key, {current, historical, delta: current - historical},
  ])));
});
