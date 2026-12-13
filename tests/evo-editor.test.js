import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeA9EvoDocument, normalizeAsecEvoDocument} from '../src/evo-reference.js';
import {
  createEvoConfiguration,
  setEquipped,
  setActiveMode,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {
  blankEvoConfiguration,
  evoDraftChanged,
  evoEditorReadiness,
  evoIncomplete,
  goldMaxStatus,
  initialEvoDraft,
  selectEvoProvider,
  setAllEvoComponentsToStock,
  setEvoActiveMode,
  setEvoOwnership,
} from '../src/evo-editor.js';
import {EVO_PRODUCT_GATE, evoCrossWorkspaceActivationEnabled, evoEditorEnabled} from '../src/evo-product-gate.js';
import {shelbyBundle} from './helpers/evo-shelby-fixture.js';

function shelbyDoc() {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: {
        basic: 40.88, time: 4, refill: 4.33, capacity: 9.03,
        nitro: {topSpeedBoost: 38, accelBoost: 0.5, accelBoostDur: 0.5, accelWait: 0.5},
      },
    },
    archetypes: [
      {id: 'Normal', minWeight: 0, maxWeight: 1749, effects: {}},
      {id: 'Heavy', minWeight: 1750, maxWeight: 99999, effects: {rank: -200, 'handling.main': -7}},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {id: 'engine_overload', type: 'overload', name: 'Cast Iron', effects: {weight: 120, rank: 200}},
      ],
      drivetrain: [
        {id: 'drivetrain_stock', type: 'stock', name: 'Standard', effects: {}},
        {id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT', effects: {weight: 105, rank: 150}},
      ],
      nitroSys: [{id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

test('product gate: editor on, Stage D cross-workspace surfaces on', () => {
  assert.equal(evoEditorEnabled(), true);
  assert.equal(EVO_PRODUCT_GATE.collectionAuto, true);
  assert.equal(evoCrossWorkspaceActivationEnabled(), true);
});

test('initialEvoDraft preserves saved configuration and does not infer equipped from raw.evo', () => {
  const car = {
    raw: {carId: 'ford-shelby-gt350r', evo: true},
    evoParts: {engine: 'legacy'},
  };
  const blank = initialEvoDraft(car);
  assert.equal(blank.active_mode, 'standard');
  assert.equal(blank.equipped.engine, null);
  assert.equal(blank.historical_raw_evo, true);

  let saved = createEvoConfiguration({carId: 'ford-shelby-gt350r', historicalRawEvo: true});
  saved = setActiveMode(saved, 'evo');
  saved = setEquipped(saved, 'engine', 'engine_stock');
  const restored = initialEvoDraft({...car, evo_configuration: saved});
  assert.equal(restored.active_mode, 'evo');
  assert.equal(restored.equipped.engine, 'engine_stock');
});

test('Standard/EVO mode switch retains equipped selections', () => {
  let draft = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  draft = setEquipped(draft, 'engine', 'engine_overload');
  draft = setEvoActiveMode(draft, 'evo');
  assert.equal(draft.active_mode, 'evo');
  assert.equal(draft.equipped.engine, 'engine_overload');
  draft = setEvoActiveMode(draft, 'standard');
  assert.equal(draft.active_mode, 'standard');
  assert.equal(draft.equipped.engine, 'engine_overload');
});

test('provider switch refuses unmappable equipped ids and retains prior configuration', () => {
  const asec = normalizeAsecEvoDocument(shelbyDoc(), {asecId: 21, acquiredAt: 'v-asec'});
  const a9raw = structuredClone(shelbyDoc());
  a9raw.parts.engine[1].id = 'engine_overlaod';
  const a9 = normalizeA9EvoDocument(a9raw, {displayName: 'Ford Shelby GT350R', acquiredAt: 'v-a9'});

  let draft = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  draft = setReferenceSelection(draft, {
    provider: 'asec', mode: 'asec_only', car_id: 'ford-shelby-gt350r', version: 'v-asec',
  });
  draft = setEquipped(draft, 'engine', 'engine_overload');

  const refused = selectEvoProvider(draft, {
    carId: 'ford-shelby-gt350r',
    provider: 'a9garage',
    bundles: {asec, a9garage: a9},
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'provider_component_map_ambiguous');
  assert.equal(refused.draft.reference_selection.provider, 'asec');
  assert.equal(refused.draft.equipped.engine, 'engine_overload');
});

test('explicit provider selection persists only via returned draft', () => {
  const asec = normalizeAsecEvoDocument(shelbyDoc(), {asecId: 21, acquiredAt: 'v1'});
  let draft = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  const selected = selectEvoProvider(draft, {
    carId: 'ford-shelby-gt350r',
    provider: 'asec',
    bundles: {asec},
  });
  assert.equal(selected.ok, true);
  assert.equal(selected.draft.reference_selection.provider, 'asec');
  assert.equal(selected.draft.reference_selection.version, 'v1');
  assert.equal(draft.reference_selection, null);
  assert.equal(evoDraftChanged(draft, selected.draft), true);
});

test('gold-max status does not auto-install parts', () => {
  const status = goldMaxStatus({}, null);
  assert.equal(status.ok, false);
});

test('setAllEvoComponentsToStock fills stock ids without touching ownership', () => {
  const draft = blankEvoConfiguration('ford-shelby-gt350r');
  const owned = setEvoOwnership(draft, 'engine', 'engine_overload', 'owned');
  assert.equal(evoIncomplete(setEvoActiveMode(owned, 'evo')), true);
  const result = setAllEvoComponentsToStock(owned, shelbyBundle());
  assert.equal(result.ok, true);
  for (const category of ['engine', 'drivetrain', 'nitroSys', 'nitroGainSys', 'specialPack']) {
    assert.equal(typeof result.draft.equipped[category], 'string');
    assert.match(result.draft.equipped[category], /stock/i);
  }
  assert.equal(result.draft.ownership?.engine?.engine_overload, 'owned');
  assert.equal(result.draft.ownership?.engine?.engine_stock, undefined);
});

test('evoEditorReadiness lists remaining requirements until calculable', () => {
  const draft = blankEvoConfiguration('ford-shelby-gt350r');
  const early = evoEditorReadiness({
    performanceSource: null,
    goldMaxOk: false,
    draft,
    bundle: null,
    evaluation: null,
  });
  assert.equal(early.ready, false);
  assert.ok(early.remaining.some((row) => row.id === 'performance_source'));
  assert.ok(early.remaining.some((row) => row.id === 'gold_max'));
  assert.ok(early.remaining.some((row) => row.id === 'reference'));
  assert.ok(early.remaining.some((row) => row.id === 'components'));

  const stocked = setAllEvoComponentsToStock(draft, shelbyBundle());
  const selected = selectEvoProvider(stocked.draft, {
    carId: 'ford-shelby-gt350r',
    provider: 'asec',
    bundles: {asec: shelbyBundle()},
  });
  const ready = evoEditorReadiness({
    performanceSource: 'calculated',
    goldMaxOk: true,
    draft: selected.draft,
    bundle: shelbyBundle(),
    evaluation: {available: true, tuned: {rank: 2698}},
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.calculable, true);
  assert.equal(ready.tunedRank, 2698);
});
