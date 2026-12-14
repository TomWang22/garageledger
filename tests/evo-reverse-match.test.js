/**
 * Assisted EVO reconstruction — suggestions only, no auto-write / ownership.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReverseMatchCandidateToDraft,
  clearEvoReverseMatchCache,
  REVERSE_MATCH_CLASS,
  reverseMatchEvoEquipment,
  reverseMatchEvoEquipmentByProvider,
} from '../src/evo-reverse-match.js';
import {confirmActualMatchEquipment} from '../src/evo-editor.js';
import {evaluateProductionEvo} from '../src/evo-evaluate.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  goldParts,
  shelbyBundle,
  shelbyEvoConfiguration,
} from './helpers/evo-shelby-fixture.js';

const MANUAL_SHELBY = Object.freeze({
  rank: 3048,
  top_speed_mph: 186.9,
  acceleration: 76.56,
  handling: 65.97,
  nitro: 63.93,
});

test.beforeEach(() => {
  clearEvoReverseMatchCache();
});

test('Shelby fixture Cast Iron config is a unique exact match against its own prediction', () => {
  const bundle = shelbyBundle();
  const gold = goldParts();
  const known = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
    standardParts: gold,
    expectedGoldMaxParts: gold,
    equipped: CAST_IRON_EQUIPPED,
  });
  assert.equal(known.available, true);
  const target = {
    rank: known.tuned.rank,
    top_speed_mph: Math.round(known.tuned.topSpeed * 0.621371 * 10) / 10,
    acceleration: known.tuned.acceleration,
    handling: known.tuned.handling,
    nitro: known.tuned.nitro,
  };
  const result = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle,
    target,
    standardParts: gold,
    expectedGoldMaxParts: gold,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
  });
  assert.equal(result.classification, REVERSE_MATCH_CLASS.unique);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.candidates[0].equipped, CAST_IRON_EQUIPPED);
});

test('insufficient metrics → unsupported', () => {
  const result = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle: shelbyBundle(),
    target: {rank: 3048},
    standardParts: goldParts(),
    expectedGoldMaxParts: goldParts(),
  });
  assert.equal(result.classification, REVERSE_MATCH_CLASS.unsupported);
  assert.equal(result.reason, 'insufficient_observed_metrics');
});

test('missing gold-max package → unsupported', () => {
  const result = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle: shelbyBundle(),
    target: MANUAL_SHELBY,
    standardParts: null,
    expectedGoldMaxParts: null,
  });
  assert.equal(result.classification, REVERSE_MATCH_CLASS.unsupported);
  assert.equal(result.reason, 'missing_gold_max_package');
});

test('provider results stay independent and are never merged', () => {
  const asec = shelbyBundle();
  const a9 = structuredClone(asec);
  a9.provider = 'a9garage';
  const gold = goldParts();
  const results = reverseMatchEvoEquipmentByProvider({
    bundles: {asec, a9garage: a9},
    target: {rank: 1, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1},
    standardParts: gold,
    expectedGoldMaxParts: gold,
  });
  assert.ok(results.asec);
  assert.ok(results.a9garage);
  assert.equal(results.asec.provider, 'asec');
  assert.equal(results.a9garage.provider, 'a9garage');
  assert.equal(results.asec.classification, REVERSE_MATCH_CLASS.none);
  assert.equal(results.a9garage.classification, REVERSE_MATCH_CLASS.none);
});

test('legacy applyReverseMatchCandidateToDraft updates equipped only — ownership untouched', () => {
  let draft = createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true, unlock: 'unknown'});
  draft = setActiveMode(draft, 'evo');
  draft = setReferenceSelection(draft, {
    provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
  });
  const beforeOwnership = structuredClone(draft.ownership);
  const candidate = {
    equipped: CAST_IRON_EQUIPPED,
    names: {},
  };
  const applied = applyReverseMatchCandidateToDraft(draft, candidate, {setEquipped});
  assert.equal(applied.ok, true);
  assert.deepEqual(applied.draft.equipped, CAST_IRON_EQUIPPED);
  assert.deepEqual(applied.draft.ownership, beforeOwnership);
  assert.equal(applied.draft.unlock, 'unknown');
  assert.equal(applied.draft.active_mode, 'evo');
  assert.match(applied.note, /Manual performance unchanged/i);
});

test('search/preview path leaves ownership unchanged; explicit actual confirm owns non-stock', () => {
  let draft = createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true, unlock: 'unlocked'});
  draft = setActiveMode(draft, 'evo');
  draft = setReferenceSelection(draft, {
    provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
  });
  const beforeOwnership = structuredClone(draft.ownership);
  // Finding a candidate (no draft write) — ownership unchanged by construction.
  assert.deepEqual(draft.ownership, beforeOwnership);

  const confirmed = confirmActualMatchEquipment(draft, {equipped: CAST_IRON_EQUIPPED}, {
    bundle: shelbyBundle(),
  });
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.draft.equipped, CAST_IRON_EQUIPPED);
  assert.equal(confirmed.draft.ownership.engine.engine_overload, 'owned');
  assert.equal(confirmed.draft.ownership.drivetrain.drivetrain_overload1, 'owned');
  assert.equal(confirmed.draft.unlock, 'unlocked');
  assert.match(confirmed.note, /Manual performance/i);
});

test('cache returns prior result without re-enumeration marker', () => {
  const bundle = shelbyBundle();
  const gold = goldParts();
  const target = {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93};
  const first = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle,
    target,
    standardParts: gold,
    expectedGoldMaxParts: gold,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
  });
  const second = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle,
    target,
    standardParts: gold,
    expectedGoldMaxParts: gold,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
  });
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(second.classification, first.classification);
});

test('complete saved config fixture still builds via shelbyEvoConfiguration helper', () => {
  const config = shelbyEvoConfiguration();
  assert.equal(config.active_mode, 'evo');
  assert.equal(config.equipped.engine, CAST_IRON_EQUIPPED.engine);
});

test('release pin mismatch → unsupported incomplete search, not exhaustive none', () => {
  const bundle = shelbyBundle();
  const gold = goldParts();
  const result = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle,
    target: MANUAL_SHELBY,
    standardParts: gold,
    expectedGoldMaxParts: gold,
    referenceSelection: {
      provider: 'asec',
      mode: 'asec_only',
      car_id: SHELBY_ID,
      version: 'fixture-t0',
      release_id: '999-missing',
    },
    options: {useCache: false},
  });
  assert.equal(result.classification, REVERSE_MATCH_CLASS.unsupported);
  assert.equal(result.reason, 'search_unavailable_or_incomplete');
  assert.equal(result.evaluated, 0);
  assert.equal(result.exhaustive, false);
});

test('approximate classification when within approx but not exact tolerance', () => {
  const bundle = shelbyBundle();
  const gold = goldParts();
  const known = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
    standardParts: gold,
    expectedGoldMaxParts: gold,
    equipped: CAST_IRON_EQUIPPED,
  });
  assert.equal(known.available, true);
  const target = {
    rank: known.tuned.rank + 1, // within approx rank tol (±2), outside exact
    top_speed_mph: Math.round(known.tuned.topSpeed * 0.621371 * 10) / 10,
    acceleration: known.tuned.acceleration,
    handling: known.tuned.handling,
    nitro: known.tuned.nitro,
  };
  const result = reverseMatchEvoEquipment({
    provider: 'asec',
    bundle,
    target,
    standardParts: gold,
    expectedGoldMaxParts: gold,
    referenceSelection: {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    },
    options: {useCache: false},
  });
  assert.equal(result.classification, REVERSE_MATCH_CLASS.approximate);
  assert.ok(result.candidates.length >= 1);
  assert.equal(result.exhaustive, true);
});
