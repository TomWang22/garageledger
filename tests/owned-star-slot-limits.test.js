import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDraft, slotLimits} from '../src/configuration-editor.js';
import {deriveMissingEpics} from '../src/refresh-candidates.js';
import {applyPlayerPreset, limitsAtStar} from '../src/custom-build-presets.js';
import {
  STANDARD_COMPLETION,
  classifyStandardCompletion,
  garageResourceSummary,
} from '../src/garage-progression.js';
import {knownEpicCaps, resolveOwnedStarSlotLimits} from '../src/owned-star-slot-limits.js';
import {STOCK_PART_METRICS} from '../src/stock-config.js';

const METRICS = STOCK_PART_METRICS;

const epic = (topSpeed, acceleration, handling, nitro) => ({
  top_speed: topSpeed,
  acceleration,
  handling,
  nitro,
});

function row(metric, kind, slot, requiredStars, credits = 100) {
  return {metric, kind, slot, required_stars: requiredStars, credits};
}

function regularRows(throughStar) {
  const rows = [];
  for (const metric of METRICS) {
    for (let star = 1; star <= throughStar; star++) {
      rows.push(row(metric, 'stage', star, star, 10 * star));
    }
    rows.push(row(metric, 'common', 1, 1, 20));
    if (throughStar >= 3) rows.push(row(metric, 'common', 2, 3, 30));
    if (throughStar >= 2) rows.push(row(metric, 'rare', 1, 2, 40));
  }
  return rows;
}

function reference({
  maxStars = 5,
  profiles = {},
  rows = [],
  complete = true,
  topProfiles = null,
  conflicts = null,
} = {}) {
  const raw = {
    upgrade_costs_complete: complete,
    upgrade_costs: rows,
    star_profiles: profiles,
  };
  if (conflicts) raw.conflicts = conflicts;
  const ref = {car_id: 'cap-car', max_stars: maxStars, raw};
  if (topProfiles) ref.star_profiles = topProfiles;
  return ref;
}

function meta(resolved, attribute) {
  return resolved.epicMeta[attribute];
}

test('missing star profiles use a complete schedule through owned stars only', () => {
  const ref = reference({
    rows: [
      ...regularRows(4),
      row('top_speed', 'epic', 1, 3),
      row('top_speed', 'epic', 4, 6),
      row('handling', 'epic', 2, 4),
    ],
  });
  const at3 = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(at3.limits.top_speed.epic, 1);
  assert.equal(at3.limits.top_speed.stage, 3);
  assert.equal(at3.limits.acceleration.epic, 0);
  assert.deepEqual(meta(at3, 'top_speed'), {
    state: 'positive',
    provenance: 'compatible_schedule',
    profileCap: null,
    scheduleCap: 1,
  });
  assert.deepEqual(meta(at3, 'acceleration'), {
    state: 'zero',
    provenance: 'compatible_schedule',
    profileCap: null,
    scheduleCap: 0,
  });
  assert.equal(at3.limits.handling.epic, 0, 'a later star does not unlock handling yet');
  const at6 = resolveOwnedStarSlotLimits(ref, 6);
  assert.equal(at6.limits.top_speed.epic, 4);
  assert.equal(at6.limits.handling.epic, 2);
  assert.notEqual(at3.limits.top_speed.epic, at6.limits.top_speed.epic);
});

test('incomplete schedule still resolves regular caps from compatible star_profiles', () => {
  const caps = epic(2, 2, 2, 2);
  const ref = reference({
    complete: false,
    rows: [],
    profiles: {
      5: {
        stage: 12,
        common: {top_speed: 8, acceleration: 8, handling: 8, nitro: 8},
        rare: {top_speed: 4, acceleration: 4, handling: 4, nitro: 4},
        epic: caps,
      },
    },
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 5);
  assert.equal(resolved.limits.top_speed.stage, 12);
  assert.equal(resolved.limits.top_speed.common, 8);
  assert.equal(resolved.limits.top_speed.rare, 4);
  assert.equal(resolved.limits.nitro.stage, 12);
  assert.equal(resolved.limits.top_speed.epic, 2);
  assert.equal(meta(resolved, 'top_speed').provenance, 'star_profile');
});

test('pricing-incomplete schedule with agreeing profile keeps regular caps; epic still from profile', () => {
  // Simulates the 12 merge-conflict cars: costs wiped, profiles retained.
  const ref = reference({
    complete: false,
    rows: [],
    profiles: {
      3: {
        stage: 8,
        common: {top_speed: 5, acceleration: 4, handling: 4, nitro: 5},
        rare: {top_speed: 1, acceleration: 0, handling: 0, nitro: 1},
        epic: epic(0, 0, 0, 0),
      },
    },
  });
  const at3 = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(at3.limits.acceleration.stage, 8);
  assert.equal(at3.limits.acceleration.common, 4);
  assert.equal(at3.limits.acceleration.rare, 0);
  assert.equal(at3.limits.acceleration.epic, 0);
});

test('schedule and profile regular caps that disagree fail closed only on the conflicting kinds', () => {
  const rows = [
    ...regularRows(3),
    row('top_speed', 'epic', 1, 3),
  ];
  const ref = reference({
    rows,
    profiles: {
      3: {
        stage: 99,
        common: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
        rare: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
        epic: epic(1, 0, 0, 0),
      },
    },
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(resolved.limits.top_speed.stage, null, 'stage 3 vs 99 conflicts');
  assert.equal(resolved.limits.top_speed.common, 2, 'common agrees with schedule');
  assert.equal(resolved.limits.top_speed.rare, 1);
  assert.equal(resolved.limits.top_speed.epic, 1);
});

test('an incomplete schedule does not invent epic caps when the profile omits them', () => {
  const ref = reference({
    complete: false,
    rows: [row('top_speed', 'epic', 2, 3)],
    profiles: {3: {epic: {acceleration: 1}}},
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(resolved.limits.top_speed.epic, null);
  assert.equal(resolved.limits.top_speed.stage, null);
  assert.deepEqual(meta(resolved, 'top_speed'), {
    state: 'unknown',
    provenance: 'none',
    profileCap: null,
    scheduleCap: null,
  });
  assert.equal(resolved.limits.acceleration.epic, 1);
  assert.equal(meta(resolved, 'acceleration').provenance, 'star_profile');
  assert.equal(meta(resolved, 'acceleration').scheduleCap, null);
});

test('profile and schedule caps that disagree are a conflict and are not a usable limit', () => {
  const ref = reference({
    profiles: {3: {epic: epic(2, 0, 1, 0)}},
    rows: [
      ...regularRows(3),
      row('top_speed', 'epic', 1, 3),
      row('top_speed', 'epic', 4, 3),
      row('acceleration', 'epic', 2, 3),
      row('handling', 'epic', 1, 3),
    ],
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(resolved.limits.top_speed.epic, null);
  assert.equal(resolved.limits.top_speed.stage, 3, 'regular caps stay on the schedule');
  assert.deepEqual(meta(resolved, 'top_speed'), {
    state: 'conflict',
    provenance: 'conflict',
    profileCap: 2,
    scheduleCap: 4,
  });
  assert.equal(meta(resolved, 'acceleration').state, 'conflict');
  assert.equal(meta(resolved, 'acceleration').profileCap, 0);
  assert.equal(meta(resolved, 'acceleration').scheduleCap, 2);
  assert.equal(resolved.limits.acceleration.epic, null);
  assert.equal(resolved.limits.handling.epic, 1);
  assert.equal(meta(resolved, 'handling').provenance, 'star_profile');
  assert.equal(resolved.limits.nitro.epic, 0);
  assert.equal(meta(resolved, 'nitro').state, 'zero');
  assert.equal(meta(resolved, 'nitro').provenance, 'star_profile');
});

test('a catalog conflict or a second published epic map blocks schedule fallback', () => {
  const schedule = [...regularRows(3), row('top_speed', 'epic', 2, 3)];
  const nulled = reference({
    profiles: {3: {epic: {top_speed: null, acceleration: 0, handling: 0, nitro: 0}}},
    rows: schedule,
    conflicts: [{path: 'star_profiles.3.epic.top_speed'}],
  });
  const fromConflict = resolveOwnedStarSlotLimits(nulled, 3);
  assert.equal(fromConflict.limits.top_speed.epic, null);
  assert.equal(meta(fromConflict, 'top_speed').state, 'conflict');
  assert.equal(meta(fromConflict, 'top_speed').scheduleCap, 2);
  assert.equal(fromConflict.limits.acceleration.epic, 0);

  const dual = reference({
    profiles: {3: {epic: epic(2, 0, 0, 0)}},
    topProfiles: {3: {epic: epic(4, 0, 0, 0)}},
    rows: schedule,
  });
  const fromDual = resolveOwnedStarSlotLimits(dual, 3);
  assert.equal(fromDual.limits.top_speed.epic, null);
  assert.equal(meta(fromDual, 'top_speed').state, 'conflict');
  assert.equal(meta(fromDual, 'top_speed').profileCap, null);
  assert.equal(fromDual.limits.nitro.epic, 0);
  assert.equal(meta(fromDual, 'nitro').provenance, 'star_profile');
});

test('asymmetric mid-star caps do not borrow the max-star profile or higher schedule rows', () => {
  const ref = reference({
    maxStars: 6,
    profiles: {
      3: {epic: epic(1, 0, 2, 0)},
      6: {epic: epic(4, 4, 4, 4)},
    },
    rows: [
      ...regularRows(6),
      row('top_speed', 'epic', 1, 3),
      row('handling', 'epic', 1, 3),
      row('handling', 'epic', 2, 3),
      row('acceleration', 'epic', 1, 5),
      row('top_speed', 'epic', 4, 6),
      row('nitro', 'epic', 3, 6),
    ],
  });
  const at3 = resolveOwnedStarSlotLimits(ref, 3);
  assert.deepEqual(METRICS.map((metric) => at3.limits[metric].epic), [1, 0, 2, 0]);
  assert.equal(at3.limits.acceleration.rare, 1);
  assert.equal(at3.limits.top_speed.common, 2);
  for (const metric of METRICS) assert.equal(meta(at3, metric).provenance, 'star_profile');
  assert.notEqual(at3.limits.top_speed.epic, 4);

  const omittedMid = reference({
    maxStars: 6,
    profiles: {6: {epic: epic(4, 4, 4, 4)}},
    rows: ref.raw.upgrade_costs,
  });
  const fallback = resolveOwnedStarSlotLimits(omittedMid, 3);
  assert.deepEqual(METRICS.map((metric) => fallback.limits[metric].epic), [1, 0, 2, 0]);
  assert.equal(meta(fallback, 'top_speed').provenance, 'compatible_schedule');
  assert.equal(fallback.limits.top_speed.epic, 1);
});

test('explicit zero is N/A and a lower owned star never keeps a higher star cap', () => {
  const ref = reference({
    profiles: {
      2: {epic: epic(0, 0, 0, 0)},
      4: {epic: epic(1, 2, 0, 1)},
      5: {epic: epic(2, 2, 2, 2)},
    },
    rows: [
      ...regularRows(5),
      row('top_speed', 'epic', 1, 4),
      row('top_speed', 'epic', 2, 5),
      row('acceleration', 'epic', 1, 4),
      row('acceleration', 'epic', 2, 4),
      row('nitro', 'epic', 1, 4),
      row('nitro', 'epic', 2, 5),
      row('handling', 'epic', 1, 5),
      row('handling', 'epic', 2, 5),
    ],
  });
  const at2 = resolveOwnedStarSlotLimits(ref, 2);
  for (const metric of METRICS) {
    assert.equal(at2.limits[metric].epic, 0);
    assert.equal(meta(at2, metric).state, 'zero');
    assert.equal(meta(at2, metric).provenance, 'star_profile');
  }
  assert.equal(at2.limits.top_speed.stage, 2);
  const at4 = resolveOwnedStarSlotLimits(ref, 4);
  assert.deepEqual(METRICS.map((metric) => at4.limits[metric].epic), [1, 2, 0, 1]);
  const at5 = resolveOwnedStarSlotLimits(ref, 5);
  assert.deepEqual(METRICS.map((metric) => at5.limits[metric].epic), [2, 2, 2, 2]);
  assert.ok(at4.limits.top_speed.epic < at5.limits.top_speed.epic);
  assert.equal(resolveOwnedStarSlotLimits(ref, -1).limits.top_speed.epic, null);
  assert.equal(meta(resolveOwnedStarSlotLimits(ref, null), 'nitro').provenance, 'none');
});

test('a malformed epic row is not a genuine schedule cap', () => {
  const ref = reference({
    rows: [...regularRows(3), {metric: 'top_speed', kind: 'epic', slot: 2, credits: 10}],
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 3);
  assert.equal(resolved.limits.top_speed.epic, null);
  assert.equal(meta(resolved, 'top_speed').state, 'unknown');
  assert.equal(meta(resolved, 'top_speed').scheduleCap, null);
  assert.equal(resolved.limits.acceleration.epic, 0);
  assert.equal(meta(resolved, 'acceleration').provenance, 'compatible_schedule');
});

test('editor, presets, validation, refresh, and analytics completion share one cap', () => {
  const ref = reference({
    maxStars: 4,
    profiles: {
      3: {epic: epic(1, 0, 2, 0)},
      4: {epic: epic(2, 1, 2, 0)},
    },
    rows: [
      ...regularRows(4),
      row('top_speed', 'epic', 1, 3),
      row('top_speed', 'epic', 2, 4),
      row('handling', 'epic', 1, 3),
      row('handling', 'epic', 2, 3),
      row('acceleration', 'epic', 1, 4),
    ],
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 3);
  assert.deepEqual(slotLimits(ref, 3), resolved.limits);
  assert.deepEqual(limitsAtStar(ref, 3), resolved.limits);
  assert.deepEqual(slotLimits(ref, 4), limitsAtStar(ref, 4));

  const car = {
    active: true,
    maxStars: 4,
    raw: {carId: 'cap-car', star: 3, upgStar: 3, locked: false},
    parts: Object.fromEntries(METRICS.map((metric) => [metric, {
      stage: 1,
      common: 1,
      rare: 1,
      epic: 0,
    }])),
  };
  const validated = validateDraft({profile: 3, values: {}}, {car, reference: ref});
  assert.equal(validated.ok, true);
  assert.deepEqual(validated.limits, resolved.limits);

  const filled = structuredClone(car);
  for (const metric of METRICS) filled.parts[metric] = {...resolved.limits[metric]};
  assert.equal(classifyStandardCompletion(filled, ref), STANDARD_COMPLETION.FULLY_UPGRADED_AT_STARS);

  const preset = applyPlayerPreset('fully_upgraded_current', {car, reference: ref});
  assert.equal(preset.ok, true);
  assert.deepEqual(preset.draft.limits, resolved.limits);
  assert.deepEqual(METRICS.map((metric) => preset.draft.parts[metric].epic), [1, 0, 2, 0]);

  const omitted = reference({
    maxStars: 4,
    rows: ref.raw.upgrade_costs,
  });
  assert.deepEqual(limitsAtStar(omitted, 3), slotLimits(omitted, 3));
  assert.deepEqual(deriveMissingEpics({raw: {}, parts: car.parts}, omitted, 3), {
    ok: true,
    missing: {top_speed: 1, handling: 2},
    reason: null,
  });

  const summary = garageResourceSummary({cars: [car], catalog: {'cap-car': ref}});
  assert.equal(summary.installableEips.sum, 3);
  assert.equal(summary.futureEips.sum, 2);

  const conflict = reference({
    maxStars: 4,
    profiles: {3: {epic: epic(9, 0, 2, 0)}, 4: {epic: epic(9, 1, 2, 0)}},
    rows: ref.raw.upgrade_costs,
  });
  assert.equal(slotLimits(conflict, 3).top_speed.epic, null);
  assert.equal(limitsAtStar(conflict, 3).top_speed.epic, null);
  assert.equal(classifyStandardCompletion(filled, conflict), STANDARD_COMPLETION.UNKNOWN_UNSUPPORTED);
  assert.equal(
    applyPlayerPreset('fully_upgraded_current', {car, reference: conflict}).reason,
    'Unknown EIP limits',
  );
  assert.equal(deriveMissingEpics({raw: {}, parts: car.parts}, conflict, 3).reason, 'EIP cap conflict');
  const conflictSummary = garageResourceSummary({cars: [car], catalog: {'cap-car': conflict}});
  assert.equal(conflictSummary.installableEips.sum, null);
  assert.equal(conflictSummary.futureEips.sum, null);
});

test('a 4★ profile epic of 1 against schedule epic 2 is not an installable cap', () => {
  const ref = reference({
    maxStars: 4,
    profiles: {4: {epic: epic(1, 1, 1, 1)}},
    rows: [
      ...regularRows(4),
      ...METRICS.flatMap((metric) => [row(metric, 'epic', 1, 4), row(metric, 'epic', 2, 4)]),
    ],
  });
  const resolved = resolveOwnedStarSlotLimits(ref, 4);
  assert.equal(resolved.limits.top_speed.stage, 4, 'regular caps stay on the schedule');
  for (const metric of METRICS) {
    assert.equal(resolved.limits[metric].epic, null, metric);
    assert.equal(meta(resolved, metric).state, 'conflict', metric);
    assert.equal(meta(resolved, metric).profileCap, 1, metric);
    assert.equal(meta(resolved, metric).scheduleCap, 2, metric);
  }
  assert.equal(knownEpicCaps(resolved), null);

  const car = {
    active: true,
    maxStars: 4,
    raw: {carId: 'cap-car', star: 4, upgStar: 4, locked: false},
    parts: {},
  };
  const rejected = validateDraft({
    profile: 4,
    values: {top_speed: {stage: '4', epic: '2'}},
  }, {car, reference: ref});
  assert.equal(rejected.ok, false);
  assert.equal(rejected.parts, null);
  assert.equal(rejected.errors[0].field, 'top_speed.epic');
  assert.equal(rejected.errors[0].message, 'EIP cap conflict');

  const explicitZero = validateDraft({
    profile: 4,
    values: {top_speed: {epic: '0'}},
  }, {car, reference: ref});
  assert.equal(explicitZero.ok, false);
  assert.equal(explicitZero.errors[0].message, 'EIP cap conflict');

  const blank = validateDraft({
    profile: 4,
    values: {top_speed: {stage: '1', epic: ''}},
  }, {car, reference: ref});
  assert.equal(blank.ok, true);
  assert.equal(blank.parts.top_speed.epic, null);

  const preset = applyPlayerPreset('fully_upgraded_current', {car, reference: ref});
  assert.equal(preset.ok, false);
  assert.equal(preset.reason, 'Unknown EIP limits');
  const gold = applyPlayerPreset('gold_max', {car, reference: ref});
  assert.equal(gold.ok, false);
  assert.equal(gold.draft, null);
  assert.equal(gold.reason, 'EIP cap conflict');
});
