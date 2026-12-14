/**
 * Priority A: gold-max expected parts survive an upgrade_costs merge conflict
 * when an agreeing max-star profile exists. Schedule wins when it is complete.
 * Counts are never invented. Eligibility, explicit gold-max completion, detailed
 * counts, EVO baseline, and equipped components stay separate.
 * C11 is never auto-confirmed. Confirmed EVO + unlock skips the gold-max gate.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {maxPartsFromReference, goldMaxExpectedPackage} from '../src/gold-max-config.js';
import {
  confirmActualEvoTuned,
  evoEditorGoldMaxSurface,
  goldMaxStatus,
  initialEvoDraft,
} from '../src/evo-editor.js';
import {
  deriveEvoConfigurationFromCar,
  evoConfigurationPersistencePayload,
  explicitStandardGoldMaxApplies,
  hasExplicitStandardGoldMax,
  recordExplicitStandardGoldMax,
  setEquipped,
} from '../src/evo-configuration.js';
import {hasOperatorConfirmedA9Only} from '../src/evo-a9-only-confirmation.js';
import {isA9OnlySelectionGated} from '../src/evo-editor-eligibility.js';
import {isCompatibleGoldMaxStandard, evaluateProductionEvo} from '../src/evo-evaluate.js';
import {evoReconciliationRow} from '../src/evo-reconciliation.js';
import {draftPartsFromValues} from '../src/custom-build-view.js';
import {resolveEvoProviderForDraft} from '../src/evo-provider-preference.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const CONFIRMED_AT = '2026-12-14T12:00:00.000Z';
const ELIGIBILITY = Object.freeze({
  operator_confirmed_a9_only: true,
  confirmed_at: CONFIRMED_AT,
  confirmed_provider_scope: 'a9garage',
});

const LYKAN = {id: 'w-motors-lykan-hypersport', maxStars: 5, stage: 12, common: 7, rare: 5, epic: 3, rank: 4083};
const CENTENARIO = {id: 'lamborghini-centenario', maxStars: 5, stage: 12, common: 7, rare: 5, epic: 3, rank: 3709};
const P1 = {id: 'mclaren-p1', maxStars: 5, stage: 12, common: 6, rare: 5, epic: 3, rank: 3602};
const PORSCHE = {id: 'porsche-911-carrera-rs-3-8', maxStars: 4, stage: 11, common: 7, rare: 2, epic: 1, rank: 2339};
const SENNA = {id: 'mclaren-senna-gtr', maxStars: 5, stage: 12, common: 6, rare: 5, epic: 3, rank: 4025};
const SF90 = {id: 'ferrari-sf90-stradale', maxStars: 6, stage: 13, common: 7, rare: 5, epic: 4, rank: 4395};
const C11 = {id: 'mercedes-benz-c11', maxStars: 6, stage: 13, common: 7, rare: 5, epic: 4, rank: 4506};

function stats(rank) {
  return {rank, top_speed_mph: 200, acceleration: 70, handling: 60, nitro: 50};
}

function profileOf(pattern) {
  return {
    stage: pattern.stage,
    common: Object.fromEntries(METRICS.map((metric) => [metric, pattern.common])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, pattern.rare])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, pattern.epic])),
    stats: stats(pattern.rank),
  };
}

function costRows(pattern, credits, {stage = pattern.stage, epic = pattern.epic} = {}) {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= stage; slot += 1) {
      rows.push({metric, kind: 'stage', slot, required_stars: pattern.maxStars, credits});
    }
    for (let slot = 1; slot <= pattern.common; slot += 1) {
      rows.push({metric, kind: 'common', slot, required_stars: pattern.maxStars, credits: credits + 1});
    }
    for (let slot = 1; slot <= pattern.rare; slot += 1) {
      rows.push({metric, kind: 'rare', slot, required_stars: pattern.maxStars, credits: credits + 2});
    }
    for (let slot = 1; slot <= epic; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: pattern.maxStars, credits: credits + 3});
    }
  }
  return rows;
}

function conflictReference(pattern) {
  const profile = profileOf(pattern);
  return {
    car_id: pattern.id,
    max_stars: pattern.maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: false,
    star_profiles: {[pattern.maxStars]: profile},
    raw: {
      max_stars: pattern.maxStars,
      max_stats: profile.stats,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      calculation_blocked: false,
      star_profiles: {[pattern.maxStars]: profile},
      conflicts: [{
        path: 'upgrade_costs',
        alternatives: [
          {source: 'asec:live', value: costRows(pattern, 1000)},
          {source: 'a9garage:details', value: costRows(pattern, 2500)},
        ],
      }],
    },
  };
}

function scheduleReference(pattern, {profileStage = pattern.stage, scheduleEpic = pattern.epic, profileEpic = pattern.epic} = {}) {
  const profile = profileOf({...pattern, stage: profileStage, epic: profileEpic});
  const rows = costRows(pattern, 1000, {epic: scheduleEpic});
  return {
    car_id: pattern.id,
    max_stars: pattern.maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: true,
    upgrade_costs: rows,
    star_profiles: {[pattern.maxStars]: profile},
    raw: {
      max_stars: pattern.maxStars,
      max_stats: profile.stats,
      upgrade_costs: rows,
      upgrade_costs_complete: true,
      calculation_blocked: false,
      star_profiles: {[pattern.maxStars]: profile},
      conflicts: [],
    },
  };
}

function agreeingSchedulesWithoutProfile(pattern) {
  const rowsA = costRows(pattern, 1000);
  const rowsB = costRows(pattern, 2500);
  return {
    car_id: pattern.id,
    max_stars: pattern.maxStars,
    upgrade_costs_complete: false,
    raw: {
      max_stars: pattern.maxStars,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      star_profiles: {},
      conflicts: [{
        path: 'upgrade_costs',
        alternatives: [
          {source: 'asec:live', value: rowsA},
          {source: 'a9garage:details', value: rowsB},
        ],
      }],
    },
  };
}

function carFor(pattern) {
  return {
    raw: {carId: pattern.id, star: pattern.maxStars, evo: true},
    maxStars: pattern.maxStars,
    parts: {},
  };
}

function draftWith(pattern, {eligibility = null, releaseId = '42', provider = 'a9garage', equippedEngine = null} = {}) {
  let draft = deriveEvoConfigurationFromCar(carFor(pattern), {catalogCapability: false});
  draft.eligibility = eligibility;
  draft.reference_selection = {
    provider,
    mode: provider === 'asec' ? 'asec_only' : 'a9_only',
    car_id: pattern.id,
    release_id: releaseId,
  };
  if (equippedEngine) draft = setEquipped(draft, 'engine', equippedEngine);
  return draft;
}

function assertProfileCounts(parts, pattern) {
  for (const metric of METRICS) {
    assert.equal(parts[metric].stage, pattern.stage, metric);
    assert.equal(parts[metric].common, pattern.common, metric);
    assert.equal(parts[metric].rare, pattern.rare, metric);
    assert.equal(parts[metric].epic, pattern.epic, metric);
  }
}

test('Lykan, Centenario, and P1 resolve gold-max from the agreeing star profile', () => {
  for (const pattern of [LYKAN, CENTENARIO, P1]) {
    const reference = conflictReference(pattern);
    assert.equal(maxPartsFromReference(reference), null, pattern.id);
    assert.equal(reference.raw.upgrade_costs_complete, false, pattern.id);
    assert.equal(reference.raw.calculation_blocked, false, pattern.id);

    const resolved = goldMaxExpectedPackage(reference);
    assert.equal(resolved.provenance.source, 'star_profile', pattern.id);
    assert.equal(resolved.provenance.costConflict, true, pattern.id);
    assertProfileCounts(resolved.parts, pattern);

    const status = goldMaxStatus(null, reference);
    assert.equal(status.ok, false, pattern.id);
    assert.equal(status.provenance.source, 'star_profile', pattern.id);
    assert.equal(status.provenance.costConflict, true, pattern.id);
    assertProfileCounts(status.expected, pattern);
  }
});

test('complete schedules stay on upgrade_costs ahead of the star profile', () => {
  for (const pattern of [PORSCHE, SENNA, SF90]) {
    const reference = scheduleReference(pattern);
    const scheduled = maxPartsFromReference(reference);
    assert.ok(scheduled, pattern.id);
    const resolved = goldMaxExpectedPackage(reference);
    assert.equal(resolved.provenance.source, 'upgrade_costs', pattern.id);
    assert.equal(resolved.provenance.costConflict, false, pattern.id);
    assert.deepEqual(resolved.parts, scheduled, pattern.id);
    assertProfileCounts(resolved.parts, pattern);
  }
});

test('a complete schedule is not replaced when its profile stage differs', () => {
  const reference = scheduleReference(PORSCHE, {profileStage: 9});
  const resolved = goldMaxExpectedPackage(reference);
  assert.equal(resolved.provenance.source, 'upgrade_costs');
  assert.equal(resolved.provenance.costConflict, false);
  assert.equal(resolved.parts.nitro.stage, PORSCHE.stage);
  assert.notEqual(resolved.parts.nitro.stage, 9);
});

test('epic conflict on a complete schedule does not fall back to a profile count', () => {
  const reference = scheduleReference(SENNA, {scheduleEpic: 1, profileEpic: 4});
  assert.equal(maxPartsFromReference(reference), null);
  assert.equal(goldMaxExpectedPackage(reference), null);
  const confirmed = confirmActualEvoTuned({
    evoDraft: deriveEvoConfigurationFromCar(carFor(SENNA)),
    car: carFor(SENNA),
    reference,
    ownedStars: SENNA.maxStars,
    maxStars: SENNA.maxStars,
  });
  assert.equal(confirmed.ok, false);
  assert.equal(confirmed.reason, 'gold_max_reference_unavailable');
});

test('agreeing provider schedules without a published profile do not invent counts', () => {
  const reference = agreeingSchedulesWithoutProfile(LYKAN);
  assert.equal(goldMaxExpectedPackage(reference), null);
  const confirmed = confirmActualEvoTuned({
    evoDraft: deriveEvoConfigurationFromCar(carFor(LYKAN)),
    car: carFor(LYKAN),
    reference,
    ownedStars: LYKAN.maxStars,
    maxStars: LYKAN.maxStars,
  });
  assert.equal(confirmed.ok, false);
  assert.equal(confirmed.reason, 'gold_max_reference_unavailable');
});

test('disagreeing cost schedules and profile withhold the package', () => {
  const pattern = P1;
  const profile = profileOf(pattern);
  const reference = {
    car_id: pattern.id,
    max_stars: pattern.maxStars,
    star_profiles: {[pattern.maxStars]: profile},
    raw: {
      max_stars: pattern.maxStars,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      star_profiles: {[pattern.maxStars]: profile},
      conflicts: [{
        path: 'upgrade_costs',
        alternatives: [
          {source: 'asec:live', value: costRows(pattern, 1000)},
          {source: 'a9garage:details', value: costRows(pattern, 2500, {epic: 1})},
        ],
      }],
    },
  };
  assert.equal(goldMaxExpectedPackage(reference), null);
});

test('one confirm records package identity, counts, unlock, and leaves eligibility and equipment', () => {
  const reference = conflictReference(P1);
  const before = draftWith(P1, {
    eligibility: ELIGIBILITY,
    releaseId: '42',
    provider: 'a9garage',
    equippedEngine: 'engine_overload',
  });
  assert.equal(hasExplicitStandardGoldMax(before), false);
  assert.equal(before.active_mode, 'standard');
  assert.equal(before.unlock, 'unknown');

  const result = confirmActualEvoTuned({
    evoDraft: before,
    car: carFor(P1),
    reference,
    ownedStars: P1.maxStars,
    maxStars: P1.maxStars,
  });
  assert.equal(result.ok, true);
  assert.equal(before.active_mode, 'standard');
  assert.equal(before.unlock, 'unknown');
  assert.equal(hasExplicitStandardGoldMax(before), false);

  assert.equal(result.evoDraft.active_mode, 'evo');
  assert.equal(result.evoDraft.unlock, 'unlocked');
  assert.equal(result.provenance.source, 'star_profile');
  assert.equal(result.provenance.costConflict, true);
  assert.equal(hasExplicitStandardGoldMax(result.evoDraft), true);
  assert.equal(result.evoDraft.standard_gold_max.package_source, 'star_profile');
  assert.equal(result.evoDraft.standard_gold_max.cost_conflict, true);
  assert.equal(result.evoDraft.standard_gold_max.max_stars, P1.maxStars);
  assert.equal(result.evoDraft.standard_gold_max.parts, undefined);
  assert.deepEqual(result.evoDraft.eligibility, ELIGIBILITY);
  assert.equal(result.evoDraft.reference_selection.provider, 'a9garage');
  assert.equal(result.evoDraft.reference_selection.release_id, '42');
  assert.equal(result.evoDraft.equipped.engine, 'engine_overload');

  const parts = draftPartsFromValues(result.partsDraft);
  assertProfileCounts(parts, P1);
  assert.equal(isCompatibleGoldMaxStandard(parts, result.expected).ok, true);
  assert.equal(goldMaxStatus(parts, reference).ok, true);

  const evaluated = evaluateProductionEvo({
    referenceBundle: {
      provider: 'a9garage',
      car_id: P1.id,
      eligibility: {a9_only: true},
      acquisition: {release_id: '42'},
      parts: Object.fromEntries(['engine', 'drivetrain', 'nitroSys', 'nitroGainSys', 'specialPack'].map((category) => [
        category,
        [{id: `${category}_stock`, type: 'stock'}],
      ])),
    },
    referenceSelection: result.evoDraft.reference_selection,
    standardParts: parts,
    expectedGoldMaxParts: result.expected,
    equipped: {},
    options: {eligibility: result.evoDraft.eligibility},
  });
  assert.equal(evaluated.reason, 'missing_selection');
  assert.equal(evaluated.baseline, null);

  const payload = evoConfigurationPersistencePayload(result.evoDraft);
  assert.equal(payload.schema, 'garageledger-evo-configuration-1');
  assert.deepEqual(payload.eligibility, ELIGIBILITY);
  assert.equal(payload.standard_gold_max.explicit_complete, true);
  assert.equal(payload.standard_gold_max.package_source, 'star_profile');
  assert.equal(payload.standard_gold_max.cost_conflict, true);
  assert.equal(payload.reference_selection.release_id, '42');
  assert.equal(payload.equipped.engine, 'engine_overload');
});

test('Porsche confirm uses the schedule and preserves a saved ASEC release', () => {
  const reference = scheduleReference(PORSCHE);
  const before = draftWith(PORSCHE, {
    eligibility: ELIGIBILITY,
    releaseId: '43',
    provider: 'asec',
  });
  const result = confirmActualEvoTuned({
    evoDraft: before,
    car: carFor(PORSCHE),
    reference,
    ownedStars: PORSCHE.maxStars,
    maxStars: PORSCHE.maxStars,
  });
  assert.equal(result.ok, true);
  assert.equal(result.provenance.source, 'upgrade_costs');
  assert.equal(result.provenance.costConflict, false);
  assert.equal(result.evoDraft.reference_selection.provider, 'asec');
  assert.equal(result.evoDraft.reference_selection.release_id, '43');
  assert.deepEqual(result.evoDraft.eligibility, ELIGIBILITY);
  assert.equal(result.evoDraft.standard_gold_max.package_source, 'upgrade_costs');
  assert.equal(isA9OnlySelectionGated(PORSCHE.id, result.evoDraft), false);
  const parts = draftPartsFromValues(result.partsDraft);
  assert.deepEqual(parts, maxPartsFromReference(reference));
});

test('Senna and SF90 confirm from the complete schedule without an ASEC requirement', () => {
  for (const pattern of [SENNA, SF90]) {
    const reference = scheduleReference(pattern);
    const before = draftWith(pattern, {eligibility: null, releaseId: '42', provider: 'a9garage'});
    const resolved = resolveEvoProviderForDraft({
      savedProvider: 'a9garage',
      bundles: {asec: {parts: {}}, a9garage: {parts: {}}},
      preferredProvider: 'asec',
      carId: pattern.id,
    });
    assert.deepEqual(resolved, {provider: 'a9garage', reason: 'saved_selection'});
    const result = confirmActualEvoTuned({
      evoDraft: before,
      car: carFor(pattern),
      reference,
      ownedStars: pattern.maxStars,
      maxStars: pattern.maxStars,
    });
    assert.equal(result.ok, true, pattern.id);
    assert.equal(result.provenance.source, 'upgrade_costs', pattern.id);
    assert.equal(result.evoDraft.reference_selection.provider, 'a9garage', pattern.id);
    assert.equal(result.evoDraft.reference_selection.release_id, '42', pattern.id);
    assert.equal(hasOperatorConfirmedA9Only(result.evoDraft), false, pattern.id);
    assert.equal(result.evoDraft.equipped.engine, null, pattern.id);
  }
});

test('C11 package resolution does not auto-confirm eligibility or EVO', () => {
  const reference = scheduleReference(C11);
  const car = {
    raw: {carId: C11.id, evo: false, star: C11.maxStars, upgStar: C11.maxStars, locked: false},
    maxStars: C11.maxStars,
    parts: {},
  };
  const draft = deriveEvoConfigurationFromCar(car, {catalogCapability: false});
  const status = goldMaxStatus({}, reference);
  assert.equal(status.provenance.source, 'upgrade_costs');
  assert.equal(draft.active_mode, 'standard');
  assert.equal(draft.unlock, 'unknown');
  assert.equal(hasExplicitStandardGoldMax(draft), false);
  assert.equal(hasOperatorConfirmedA9Only(draft), false);
  assert.equal(isA9OnlySelectionGated(C11.id, draft), true);
  assert.equal(initialEvoDraft(car).active_mode, 'standard');

  const row = evoReconciliationRow(car, {[C11.id]: reference}, {
    lookup: () => ({car_id: C11.id, bundles: {a9garage: {parts: {}}}, compatibility: {status: 'a9_only'}}),
  });
  assert.notEqual(row.activeMode, 'evo');
  assert.equal(hasOperatorConfirmedA9Only(car), false);
  assert.equal(car.evo_configuration, undefined);
});

test('conflict package is visible to reconciliation and is not bulk-confirmed', () => {
  const reference = conflictReference(LYKAN);
  const car = {
    active: true,
    raw: {carId: LYKAN.id, car: 'W Motors Lykan Hypersport', star: 5, upgStar: 5, evo: true, locked: false},
    maxStars: 5,
    parts: {},
  };
  const row = evoReconciliationRow(car, {[LYKAN.id]: reference}, {lookup: () => null});
  assert.equal(row.goldMax.reference_available, true);
  assert.notEqual(row.goldMax.reason, 'gold_max_reference_unavailable');
  assert.equal(row.goldMax.recorded, false);
  assert.equal(row.goldMax.confirmable, false);
  assert.equal(car.evo_configuration, undefined);
});

test('reopening a confirmed EVO unlock skips the gold-max gate', () => {
  const saved = draftWith(PORSCHE, {eligibility: ELIGIBILITY, releaseId: '42', provider: 'a9garage'});
  saved.active_mode = 'evo';
  saved.unlock = 'unlocked';
  saved.standard_gold_max = {
    explicit_complete: true,
    confirmed_at: CONFIRMED_AT,
    max_stars: PORSCHE.maxStars,
    package_source: 'upgrade_costs',
    cost_conflict: false,
  };
  const reopened = initialEvoDraft({
    raw: {carId: PORSCHE.id, evo: true},
    evo_configuration: saved,
  });
  assert.deepEqual(reopened.eligibility, ELIGIBILITY);
  assert.equal(reopened.reference_selection.release_id, '42');
  assert.equal(hasExplicitStandardGoldMax(reopened), true);
  const surface = evoEditorGoldMaxSurface({
    draft: reopened,
    pendingActualConfirm: true,
    explicitGoldMax: true,
    starsAtMax: true,
  });
  assert.equal(surface.directTuning, true);
  assert.equal(surface.showGoldMaxConfirm, false);
  assert.equal(surface.showGoldMaxReconciliation, false);

  const firstTime = evoEditorGoldMaxSurface({
    draft: deriveEvoConfigurationFromCar(carFor(LYKAN)),
    pendingActualConfirm: true,
  });
  assert.equal(firstTime.directTuning, false);
  assert.equal(firstTime.showGoldMaxConfirm, true);
  assert.equal(firstTime.showGoldMaxReconciliation, false);
});

test('workspace EVO resolve uses star-profile gold-max package for cost-conflict cars', () => {
  const reference = conflictReference(LYKAN);
  assert.equal(maxPartsFromReference(reference), null);
  const expected = goldMaxExpectedPackage(reference);
  assert.equal(expected?.provenance?.source, 'star_profile');
  assertProfileCounts(expected.parts, LYKAN);

  // Mirror resolveSavedBuild fallback used by Collection/Compare.
  const resolvedParts = expected?.parts ?? maxPartsFromReference(reference);
  assertProfileCounts(resolvedParts, LYKAN);
  assert.equal(isCompatibleGoldMaxStandard(resolvedParts, resolvedParts).ok, true);
});

test('explicit gold-max is ignored when installed parts no longer match the package', () => {
  const reference = conflictReference(LYKAN);
  let draft = deriveEvoConfigurationFromCar(carFor(LYKAN), {catalogCapability: true});
  draft = recordExplicitStandardGoldMax(draft, {
    maxStars: LYKAN.maxStars,
    packageSource: 'star_profile',
    costConflict: true,
    confirmedAt: CONFIRMED_AT,
  });
  assert.equal(hasExplicitStandardGoldMax(draft), true);
  const matching = goldMaxExpectedPackage(reference).parts;
  assert.equal(explicitStandardGoldMaxApplies(draft, matching, reference), true);
  const lowered = {
    ...matching,
    top_speed: {...matching.top_speed, epic: Math.max(0, matching.top_speed.epic - 1)},
  };
  assert.equal(explicitStandardGoldMaxApplies(draft, lowered, reference), false);
});

test('direct tuning requires unlock plus gold-max evidence and max stars', () => {
  const unlockedEvo = {
    active_mode: 'evo',
    unlock: 'unlocked',
  };
  assert.equal(
    evoEditorGoldMaxSurface({
      draft: unlockedEvo,
      goldMaxOk: false,
      explicitGoldMax: false,
      starsAtMax: true,
    }).directTuning,
    false,
  );
  assert.equal(
    evoEditorGoldMaxSurface({
      draft: unlockedEvo,
      goldMaxOk: false,
      explicitGoldMax: true,
      starsAtMax: true,
    }).directTuning,
    true,
  );
  assert.equal(
    evoEditorGoldMaxSurface({
      draft: unlockedEvo,
      goldMaxOk: true,
      explicitGoldMax: false,
      starsAtMax: false,
    }).directTuning,
    false,
  );
});