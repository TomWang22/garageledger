import test from 'node:test';
import assert from 'node:assert/strict';
import {PRESET_KINDS, presetDraft, presetOptions} from '../src/configuration-editor.js';
import {
  PLAYER_PRESET_KINDS,
  applyPlayerPreset,
  limitsAtStar,
  playerPresetOptions,
  retargetDraftProfile,
} from '../src/custom-build-presets.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KINDS = ['stage', 'common', 'rare', 'epic'];

const epic = (topSpeed, acceleration, handling, nitro) => ({
  top_speed: topSpeed,
  acceleration,
  handling,
  nitro,
});

const uniform = (stage, common, rare, epicCount) => Object.fromEntries(METRICS.map((metric) => [
  metric,
  {stage, common, rare, epic: epicCount},
]));

/**
 * One cost row per positive cap. Caps at a star are the highest slot unlocked
 * at that star — fixtures also carry lower slots and higher-star rows so a
 * sum across rows or stars cannot accidentally equal the expected cap.
 */
function reference({id, maxStars, epicsByStar, capsByStar, complete = true}) {
  const rows = [];
  for (const [star, byAttr] of Object.entries(capsByStar)) {
    for (const metric of METRICS) {
      for (const kind of KINDS) {
        const slot = byAttr[metric][kind];
        if (!Number.isInteger(slot) || slot < 1) continue;
        rows.push({metric, kind, slot, required_stars: Number(star), credits: 100});
        if (slot > 1) {
          rows.push({metric, kind, slot: slot - 1, required_stars: Number(star), credits: 50});
        }
      }
    }
  }
  const star_profiles = Object.fromEntries(Object.entries(epicsByStar).map(([star, epicMap]) => [star, {epic: epicMap}]));
  return {
    car_id: id,
    max_stars: maxStars,
    raw: {upgrade_costs_complete: complete, upgrade_costs: rows, star_profiles},
  };
}

function car({id, star, maxStars, parts = {}}) {
  return {
    active: true,
    maxStars,
    raw: {carId: id, star, upgStar: star, locked: false},
    parts,
  };
}

const kimera = reference({
  id: 'kimera-evo37',
  maxStars: 5,
  epicsByStar: {
    1: epic(0, 0, 0, 0),
    2: epic(0, 0, 0, 0),
    3: epic(0, 0, 0, 0),
    4: epic(0, 0, 0, 0),
    5: epic(2, 2, 2, 2),
  },
  capsByStar: {
    4: uniform(8, 4, 2, 0),
    5: uniform(12, 8, 4, 2),
  },
});

const jaguar = reference({
  id: 'jaguar-f-type-svr',
  maxStars: 4,
  epicsByStar: {
    1: epic(0, 0, 0, 0),
    2: epic(0, 0, 0, 0),
    3: epic(1, 0, 0, 1),
    4: epic(2, 2, 2, 2),
  },
  capsByStar: {
    3: {
      top_speed: {stage: 9, common: 6, rare: 3, epic: 1},
      acceleration: {stage: 9, common: 6, rare: 4, epic: 0},
      handling: {stage: 9, common: 6, rare: 4, epic: 0},
      nitro: {stage: 9, common: 6, rare: 3, epic: 1},
    },
    4: uniform(11, 6, 4, 2),
  },
});

const camaro = reference({
  id: 'chevrolet-camaro-lt',
  maxStars: 3,
  epicsByStar: {
    1: epic(0, 0, 0, 0),
    2: epic(0, 0, 0, 0),
    3: epic(0, 0, 0, 0),
  },
  capsByStar: {
    3: uniform(10, 5, 1, 0),
  },
});

const lotus = reference({
  id: 'lotus-e-r9',
  maxStars: 6,
  epicsByStar: {
    5: epic(1, 2, 2, 1),
    6: epic(3, 3, 3, 3),
  },
  capsByStar: {
    5: {
      top_speed: {stage: 12, common: 8, rare: 5, epic: 1},
      acceleration: {stage: 12, common: 7, rare: 3, epic: 2},
      handling: {stage: 12, common: 7, rare: 3, epic: 2},
      nitro: {stage: 12, common: 8, rare: 5, epic: 1},
    },
    6: uniform(13, 9, 6, 3),
  },
});

test('player preset kinds are the custom-build set and do not replace legacy kinds', () => {
  assert.deepEqual(PLAYER_PRESET_KINDS, [
    'stock',
    'regulars_maxed_current',
    'maxed_custom_eip',
    'fully_upgraded_current',
    'gold_max',
  ]);
  assert.deepEqual(PRESET_KINDS, ['stock', 'selected_profile', 'no_eip', 'gold_max']);
});

test('kimera-like at 5 stars: 2 epic per attribute; lower stars stay at their own caps', () => {
  assert.deepEqual(limitsAtStar(kimera, 5).top_speed, {stage: 12, common: 8, rare: 4, epic: 2});
  assert.equal(limitsAtStar(kimera, 5).handling.epic, 2);
  assert.equal(limitsAtStar(kimera, 4).top_speed.epic, 0);
  assert.equal(limitsAtStar(kimera, 4).top_speed.stage, 8);
  assert.notEqual(limitsAtStar(kimera, 5).top_speed.stage, 8 + 12);
});

test('jaguar-like at 3 stars: asymmetric epic and rare caps from that star only', () => {
  const at3 = limitsAtStar(jaguar, 3);
  assert.deepEqual(
    METRICS.map((metric) => at3[metric].epic),
    [1, 0, 0, 1],
  );
  assert.equal(at3.top_speed.rare, 3);
  assert.equal(at3.acceleration.rare, 4);
  assert.equal(at3.top_speed.stage, 9);
  assert.equal(at3.nitro.common, 6);
});

test('camaro-like epic limits are 0 on every attribute', () => {
  const limits = limitsAtStar(camaro, 3);
  for (const metric of METRICS) assert.equal(limits[metric].epic, 0);
  assert.equal(limits.top_speed.stage, 10);
  assert.equal(limits.nitro.rare, 1);
});

test('lotus-like at 5 stars: epic caps are 1/2/2/1 and not the 6-star map', () => {
  const at5 = limitsAtStar(lotus, 5);
  assert.deepEqual(METRICS.map((metric) => at5[metric].epic), [1, 2, 2, 1]);
  assert.equal(at5.top_speed.common, 8);
  assert.equal(at5.acceleration.common, 7);
  assert.equal(at5.acceleration.rare, 3);
  assert.equal(at5.top_speed.stage, 12);
  assert.notEqual(at5.top_speed.epic, 3);
});

test('limitsAtStar never sums cumulative caps across stars or cost rows', () => {
  const at3 = limitsAtStar(jaguar, 3);
  const at4 = limitsAtStar(jaguar, 4);
  assert.equal(at3.top_speed.epic, 1);
  assert.equal(at4.top_speed.epic, 2);
  assert.notEqual(at3.top_speed.epic + at4.top_speed.epic, at4.top_speed.epic);

  const summedProfiles = [1, 2, 3, 4].reduce((sum, star) => sum + jaguar.raw.star_profiles[star].epic.top_speed, 0);
  assert.equal(summedProfiles, 3);
  assert.notEqual(summedProfiles, at4.top_speed.epic);

  const stageRows = jaguar.raw.upgrade_costs.filter((row) => (
    row.metric === 'top_speed' && row.kind === 'stage' && row.required_stars <= 3
  ));
  const summedSlots = stageRows.reduce((sum, row) => sum + row.slot, 0);
  assert.ok(summedSlots > at3.top_speed.stage);
  assert.equal(at3.top_speed.stage, 9);
  assert.equal(at4.top_speed.stage, 11);
  assert.notEqual(at3.top_speed.stage + at4.top_speed.stage, at4.top_speed.stage);
});

test('epic caps come from that star profile, not a hardcoded 2 or 3 or the cost-row max', () => {
  const weird = reference({
    id: 'weird-epic',
    maxStars: 2,
    epicsByStar: {
      1: epic(0, 0, 0, 0),
      2: epic(7, 4, 0, 1),
    },
    capsByStar: {
      2: {
        top_speed: {stage: 5, common: 2, rare: 1, epic: 4},
        acceleration: {stage: 5, common: 2, rare: 1, epic: 9},
        handling: {stage: 5, common: 2, rare: 1, epic: 3},
        nitro: {stage: 5, common: 2, rare: 1, epic: 2},
      },
    },
  });
  const limits = limitsAtStar(weird, 2);
  assert.deepEqual(METRICS.map((metric) => limits[metric].epic), [7, 4, 0, 1]);
  const owned = car({
    id: 'weird-epic',
    star: 2,
    maxStars: 2,
    parts: {top_speed: {epic: 9}, acceleration: {epic: 4}, nitro: {epic: 0}},
  });
  const {ok, draft} = applyPlayerPreset('maxed_custom_eip', {car: owned, reference: weird, profile: 2});
  assert.equal(ok, true);
  assert.equal(draft.parts.top_speed.epic, 7);
  assert.equal(draft.parts.acceleration.epic, 4);
  assert.equal(draft.parts.nitro.epic, 0);
  assert.equal(draft.parts.handling.epic, null);
});

test('maxed_custom_eip fills current-star regulars and leaves epic unknown when parts are empty', () => {
  const owned = car({id: 'kimera-evo37', star: 5, maxStars: 5, parts: {}});
  const {ok, draft} = applyPlayerPreset('maxed_custom_eip', {car: owned, reference: kimera, profile: 5});
  assert.equal(ok, true);
  assert.equal(draft.profile, 5);
  assert.equal(draft.parts.top_speed.stage, 12);
  assert.equal(draft.parts.top_speed.common, 8);
  assert.equal(draft.parts.top_speed.rare, 4);
  for (const metric of METRICS) {
    assert.equal(draft.parts[metric].epic, null);
    assert.notEqual(draft.parts[metric].epic, draft.limits[metric].epic);
  }
  assert.deepEqual(owned.parts, {});
});

test('jaguar at 3 stars: maxed_custom_eip keeps asymmetric recorded epics and clamps to that star', () => {
  const owned = car({
    id: 'jaguar-f-type-svr',
    star: 3,
    maxStars: 4,
    parts: {
      top_speed: {stage: 2, common: 1, rare: 1, epic: 1},
      acceleration: {stage: 2, common: 1, rare: 1, epic: 4},
      handling: {stage: 1, common: 0, rare: 0, epic: null},
      nitro: {stage: 2, common: 1, rare: 1, epic: 1},
    },
  });
  const {ok, draft} = applyPlayerPreset('maxed_custom_eip', {car: owned, reference: jaguar, profile: 1});
  assert.equal(ok, true);
  assert.equal(draft.profile, 3);
  assert.equal(draft.parts.top_speed.stage, 9);
  assert.equal(draft.parts.acceleration.rare, 4);
  assert.equal(draft.parts.top_speed.epic, 1);
  assert.equal(draft.parts.nitro.epic, 1);
  assert.equal(draft.parts.acceleration.epic, 0);
  assert.equal(draft.parts.handling.epic, null);
  assert.equal(draft.limits.top_speed.epic, 1);
  assert.equal(draft.limits.handling.epic, 0);
});

test('regulars_maxed_current fills regulars and preserves recorded epic, including explicit zero', () => {
  const owned = car({
    id: 'kimera-evo37',
    star: 5,
    maxStars: 5,
    parts: {
      top_speed: {stage: 1, common: 0, rare: 0, epic: 1},
      acceleration: {epic: 9},
      nitro: {epic: 0},
    },
  });
  const {ok, draft} = applyPlayerPreset('regulars_maxed_current', {car: owned, reference: kimera, profile: 5});
  assert.equal(ok, true);
  assert.equal(draft.parts.top_speed.stage, 12);
  assert.equal(draft.parts.handling.common, 8);
  assert.equal(draft.parts.top_speed.epic, 1);
  assert.equal(draft.parts.acceleration.epic, 9);
  assert.equal(draft.parts.nitro.epic, 0);
  assert.equal(draft.parts.handling.epic, null);
});

test('fully_upgraded_current maxes regulars at owned stars and sets epic to explicit zero', () => {
  const owned = car({id: 'jaguar-f-type-svr', star: 3, maxStars: 4, parts: {top_speed: {epic: 1}}});
  const {ok, draft} = applyPlayerPreset('fully_upgraded_current', {car: owned, reference: jaguar, profile: 3});
  assert.equal(ok, true);
  assert.equal(draft.profile, 3);
  assert.equal(draft.parts.top_speed.stage, 9);
  assert.equal(draft.parts.nitro.rare, 3);
  for (const metric of METRICS) assert.equal(draft.parts[metric].epic, 0);
  assert.notEqual(draft.parts.top_speed.stage, 11);
});

test('stock clears every part and selects profile 0', () => {
  const owned = car({
    id: 'kimera-evo37',
    star: 5,
    maxStars: 5,
    parts: {top_speed: {stage: 12, common: 8, rare: 4, epic: 2}},
  });
  const {ok, draft} = applyPlayerPreset('stock', {car: owned, reference: kimera, profile: 5});
  assert.equal(ok, true);
  assert.equal(draft.profile, 0);
  for (const metric of METRICS) {
    for (const kind of KINDS) assert.equal(draft.parts[metric][kind], 0);
  }
});

test('gold_max is gated until the car owns max stars, then fills the full schedule', () => {
  const below = car({id: 'kimera-evo37', star: 4, maxStars: 5, parts: {}});
  const blocked = applyPlayerPreset('gold_max', {car: below, reference: kimera, profile: 4});
  assert.equal(blocked.ok, false);
  assert.equal(blocked.draft, null);
  assert.match(blocked.reason, /max stars/);

  const options = playerPresetOptions(below, kimera, 4);
  assert.equal(options.find((option) => option.kind === 'gold_max').ok, false);
  assert.equal(options.find((option) => option.kind === 'maxed_custom_eip').ok, true);
  assert.deepEqual(options.map((option) => option.label), [
    'Stock',
    'Regular upgrades maxed at current stars',
    'Maxed with custom EIPs',
    'Fully upgraded at current stars',
    'Full gold-max',
  ]);

  const owned = car({id: 'kimera-evo37', star: 5, maxStars: 5, parts: {}});
  const gold = applyPlayerPreset('gold_max', {car: owned, reference: kimera, profile: 5});
  assert.equal(gold.ok, true);
  assert.equal(gold.draft.profile, 5);
  assert.deepEqual(gold.draft.parts.top_speed, {stage: 12, common: 8, rare: 4, epic: 2});
  assert.equal(gold.draft.parts.handling.epic, 2);
});

test('lotus below max cannot gold-max; camaro gold-max epic stays 0', () => {
  const lotusCar = car({id: 'lotus-e-r9', star: 5, maxStars: 6, parts: {}});
  assert.equal(applyPlayerPreset('gold_max', {car: lotusCar, reference: lotus, profile: 5}).ok, false);
  const camaroCar = car({id: 'chevrolet-camaro-lt', star: 3, maxStars: 3, parts: {}});
  const gold = applyPlayerPreset('gold_max', {car: camaroCar, reference: camaro, profile: 3});
  assert.equal(gold.ok, true);
  for (const metric of METRICS) assert.equal(gold.draft.parts[metric].epic, 0);
  assert.equal(gold.draft.parts.top_speed.stage, 10);
});

test('empty parts are unknown, not a full EIP install, including when every epic limit is 0', () => {
  const kimeraCar = car({id: 'kimera-evo37', star: 5, maxStars: 5});
  const custom = applyPlayerPreset('maxed_custom_eip', {car: kimeraCar, reference: kimera, profile: 5});
  assert.equal(custom.draft.parts.nitro.epic, null);
  assert.equal(custom.draft.limits.nitro.epic, 2);

  const camaroCar = car({id: 'chevrolet-camaro-lt', star: 3, maxStars: 3, parts: {}});
  const camaroCustom = applyPlayerPreset('maxed_custom_eip', {car: camaroCar, reference: camaro, profile: 3});
  assert.equal(camaroCustom.ok, true);
  assert.equal(camaroCustom.draft.parts.top_speed.stage, 10);
  for (const metric of METRICS) assert.equal(camaroCustom.draft.parts[metric].epic, null);
  const upgraded = applyPlayerPreset('fully_upgraded_current', {car: camaroCar, reference: camaro, profile: 3});
  for (const metric of METRICS) assert.equal(upgraded.draft.parts[metric].epic, 0);
});

test('current-star presets refuse a missing reference, zero stars, or an incomplete schedule', () => {
  const owned = car({id: 'kimera-evo37', star: 5, maxStars: 5, parts: {}});
  assert.equal(applyPlayerPreset('stock', {car: owned, reference: null, profile: 5}).reason, 'Reference missing');
  const zero = car({id: 'kimera-evo37', star: 0, maxStars: 5, parts: {}});
  assert.equal(applyPlayerPreset('fully_upgraded_current', {car: zero, reference: kimera, profile: 0}).ok, false);

  const incomplete = reference({
    id: 'kimera-evo37',
    maxStars: 5,
    epicsByStar: {5: epic(2, 2, 2, 2)},
    capsByStar: {5: uniform(12, 8, 4, 2)},
    complete: false,
  });
  assert.equal(applyPlayerPreset('maxed_custom_eip', {car: owned, reference: incomplete, profile: 5}).reason, 'Reference schedule incomplete');
  assert.equal(applyPlayerPreset('regulars_maxed_current', {car: owned, reference: incomplete, profile: 5}).reason, 'Reference schedule incomplete');
});

test('regulars_maxed_current preserves recorded epic when the reference has no epic map', () => {
  const noEpic = reference({
    id: 'kimera-evo37',
    maxStars: 5,
    epicsByStar: {},
    capsByStar: {5: uniform(12, 8, 4, 2)},
  });
  const recorded = car({
    id: 'kimera-evo37',
    star: 5,
    maxStars: 5,
    parts: {
      top_speed: {stage: 1, epic: 1},
      acceleration: {epic: 0},
      handling: {epic: null},
    },
  });
  const regulars = applyPlayerPreset('regulars_maxed_current', {car: recorded, reference: noEpic, profile: 5});
  assert.equal(regulars.ok, true);
  assert.equal(regulars.reason, null);
  assert.equal(regulars.draft.parts.top_speed.stage, 12);
  assert.equal(regulars.draft.parts.top_speed.common, 8);
  assert.equal(regulars.draft.parts.top_speed.rare, 4);
  assert.equal(regulars.draft.parts.top_speed.epic, 1);
  assert.equal(regulars.draft.parts.acceleration.epic, 0);
  assert.equal(regulars.draft.parts.handling.epic, null);
  assert.equal(regulars.draft.parts.nitro.epic, null);
  assert.equal(regulars.draft.limits.top_speed.epic, null);
  assert.equal(applyPlayerPreset('maxed_custom_eip', {car: recorded, reference: noEpic, profile: 5}).reason, 'Unknown EIP limits');
  const upgraded = applyPlayerPreset('fully_upgraded_current', {car: recorded, reference: noEpic, profile: 5});
  assert.equal(upgraded.ok, true);
  assert.equal(upgraded.draft.parts.top_speed.epic, 0);
  assert.equal(upgraded.draft.parts.top_speed.stage, 12);
});

test('changing the draft profile updates limits and keeps recorded installed parts', () => {
  const owned = car({
    id: 'jaguar-f-type-svr',
    star: 4,
    maxStars: 4,
    parts: {top_speed: {stage: 3, epic: 2}, nitro: {epic: 1}},
  });
  const applied = applyPlayerPreset('regulars_maxed_current', {car: owned, reference: jaguar, profile: 4});
  assert.equal(applied.draft.parts.top_speed.stage, 11);
  assert.equal(applied.draft.parts.top_speed.epic, 2);
  assert.equal(applied.draft.parts.nitro.epic, 1);
  const next = retargetDraftProfile({
    ...applied.draft,
    values: {top_speed: {stage: '11', epic: '2'}},
  }, 3, jaguar);
  assert.equal(next.profile, 3);
  assert.equal(next.parts.top_speed.stage, 11);
  assert.equal(next.parts.top_speed.epic, 2);
  assert.equal(next.parts.nitro.epic, 1);
  assert.equal(next.parts.acceleration.epic, null);
  assert.equal(next.values.top_speed.epic, '2');
  assert.equal(next.limits.top_speed.epic, 1);
  assert.equal(next.limits.top_speed.stage, 9);
  assert.equal(next.limits.acceleration.epic, 0);
  assert.equal(applied.draft.profile, 4);
  assert.equal(applied.draft.limits.top_speed.epic, 2);
});

test('legacy presetDraft bridges player-only kinds without treating unknown epic as installed', () => {
  const owned = car({id: 'kimera-evo37', star: 5, maxStars: 5, parts: {}});
  const bridged = presetDraft('maxed_custom_eip', {car: owned, reference: kimera, profile: 5});
  assert.equal(bridged.ok, true);
  assert.equal(bridged.draft.profile, 5);
  assert.equal(bridged.draft.values.top_speed.stage, '12');
  assert.equal(bridged.draft.values.top_speed.epic, '');
  const options = presetOptions(owned, kimera, 5);
  assert.ok(options.some((option) => option.kind === 'maxed_custom_eip' && option.ok));
  assert.equal(options.filter((option) => option.kind === 'gold_max').length, 1);
  assert.throws(() => applyPlayerPreset('mystery', {car: owned, reference: kimera, profile: 5}), /Unknown player preset/);
});
