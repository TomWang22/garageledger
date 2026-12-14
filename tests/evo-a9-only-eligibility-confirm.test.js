/**
 * Slice 1a: explicit per-vehicle A9Garage-only eligibility confirmation.
 * Disposable fixtures only — no personal workspace, catalog publish, or release edits.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createEvoReferenceSelection,
  getA9OnlyReferencePolicy,
  resolveSelectedEvoReference,
} from '../src/evo-reference.js';
import {
  evoCatalogCapable,
  hasUsableEvoSource,
  isA9OnlySelectionGated,
  showEvoActiveConfiguration,
} from '../src/evo-editor-eligibility.js';
import {resolveEvoProviderForDraft} from '../src/evo-provider-preference.js';
import {
  createEvoConfiguration,
  deriveEvoConfigurationFromCar,
  evoConfigurationPersistencePayload,
  parseEvoConfiguration,
  serializeEvoConfiguration,
} from '../src/evo-configuration.js';
import {selectEvoProvider, initialEvoDraft} from '../src/evo-editor.js';
import {evaluateProductionEvo} from '../src/evo-evaluate.js';
import {evoReconciliationRow} from '../src/evo-reconciliation.js';

const PORSCHE = 'porsche-911-carrera-rs-3-8';
const P1 = 'mclaren-p1';
const C11 = 'mercedes-benz-c11';
const CONFIRMED_AT = '2026-12-14T12:00:00.000Z';

const CONFIRMED = Object.freeze({
  operator_confirmed_a9_only: true,
  confirmed_at: CONFIRMED_AT,
  confirmed_provider_scope: 'a9garage',
});

function a9Parts() {
  return {
    engine: [{id: 'engine_stock', stock: true}, {id: 'engine_overload'}],
    drivetrain: [{id: 'drivetrain_stock', stock: true}],
    nitroSys: [{id: 'nitroSys_stock', stock: true}],
    nitroGainSys: [{id: 'nitroGainSys_stock', stock: true}],
    specialPack: [{id: 'specialPack_stock', stock: true}],
  };
}

function a9OnlyRow(carId) {
  return {
    car_id: carId,
    bundles: {
      a9garage: {
        provider: 'a9garage',
        car_id: carId,
        parts: a9Parts(),
        eligibility: {a9_only: true, source_supported: true},
        acquisition: {release_id: '42', acquired_at: 'retained'},
      },
    },
    compatibility: {status: 'a9_only'},
  };
}

function confirmedConfig(carId, {historicalRawEvo = null} = {}) {
  const config = createEvoConfiguration({carId, historicalRawEvo});
  config.eligibility = {...CONFIRMED};
  return config;
}

test('global A9-only policies stay gated; raw.evo does not open selection', () => {
  for (const carId of [PORSCHE, P1, C11]) {
    const policy = getA9OnlyReferencePolicy(carId);
    assert.equal(policy.allow_reference_selection, false);
    assert.equal(policy.a9_catalog_retained, true);
    const fromFlag = createEvoReferenceSelection({
      carId,
      provider: 'a9garage',
      mode: 'a9_only',
      historicalRawEvo: true,
    });
    assert.equal(fromFlag.ok, false);
    assert.equal(fromFlag.reason, 'a9_only_vehicle_policy_gated');
    const partial = createEvoReferenceSelection({
      carId,
      provider: 'a9garage',
      mode: 'a9_only',
      eligibility: {operator_confirmed_a9_only: true},
    });
    assert.equal(partial.ok, false);
    assert.equal(partial.reason, 'a9_only_vehicle_policy_gated');
  }
});

test('Porsche and P1 explicit confirmation unlocks A9Garage selection and components', () => {
  for (const carId of [PORSCHE, P1]) {
    const created = createEvoReferenceSelection({
      carId,
      provider: 'a9garage',
      mode: 'a9_only',
      eligibility: CONFIRMED,
    });
    assert.equal(created.ok, true, carId);
    assert.equal(created.selection.provider, 'a9garage');
    assert.equal(created.policy.allow_reference_selection, false);

    const row = a9OnlyRow(carId);
    const stillGated = resolveSelectedEvoReference(row, {
      provider: 'a9garage',
      mode: 'a9_only',
      car_id: carId,
    });
    assert.equal(stillGated.status, 'a9_only_vehicle_policy_gated');

    const resolved = resolveSelectedEvoReference(row, {
      provider: 'a9garage',
      mode: 'a9_only',
      car_id: carId,
    }, {eligibility: CONFIRMED});
    assert.equal(resolved.status, 'ok', carId);
    assert.equal(resolved.bundle.provider, 'a9garage');
    assert.deepEqual(resolved.bundle.parts.engine.map((part) => part.id), ['engine_stock', 'engine_overload']);
    assert.equal(resolved.bundle.acquisition.release_id, '42');
  }
});

test('C11 is not auto-confirmed from a missing raw.evo flag and stays gated', () => {
  const car = {raw: {carId: C11, evo: false, car: 'Mercedes-Benz C11'}};
  const reference = {car_id: C11, evo_supported: false};
  const row = a9OnlyRow(C11);
  const derived = deriveEvoConfigurationFromCar(car, {catalogCapability: false, evoSupported: false});
  assert.notEqual(derived.eligibility?.operator_confirmed_a9_only, true);
  assert.equal(derived.historical_raw_evo, false);
  assert.equal(isA9OnlySelectionGated(C11, derived), true);
  assert.equal(hasUsableEvoSource(row, C11, derived), false);
  assert.equal(evoCatalogCapable(car, reference, row), false);

  const draft = initialEvoDraft(car);
  const selected = selectEvoProvider(draft, {
    carId: C11,
    provider: 'a9garage',
    bundles: row.bundles,
  });
  assert.equal(selected.ok, false);
  assert.equal(selected.reason, 'a9_only_vehicle_policy_gated');

  const resolved = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: row.bundles,
    preferredProvider: 'a9garage',
    carId: C11,
    eligibility: derived.eligibility ?? null,
  });
  assert.deepEqual(resolved, {provider: null, reason: 'no_compatible_provider'});
});

test('C11 explicit confirmation is allowed and does not invent ownership', () => {
  const row = a9OnlyRow(C11);
  const draft = confirmedConfig(C11, {historicalRawEvo: false});
  assert.equal(isA9OnlySelectionGated(C11, draft), false);
  const selected = selectEvoProvider(draft, {
    carId: C11,
    provider: 'a9garage',
    bundles: row.bundles,
  });
  assert.equal(selected.ok, true);
  assert.equal(selected.draft.reference_selection.provider, 'a9garage');
  assert.equal(selected.draft.unlock, 'unknown');
  assert.equal(selected.draft.active_mode, 'standard');
  assert.equal(selected.draft.equipped.engine, null);
  assert.deepEqual(selected.draft.ownership, draft.ownership);
  assert.equal(selected.draft.eligibility.operator_confirmed_a9_only, true);
  assert.equal(selected.draft.eligibility.confirmed_provider_scope, 'a9garage');
});

test('confirmed retained A9 is a usable source without flipping cohort policy', () => {
  const row = a9OnlyRow(PORSCHE);
  const car = {
    raw: {carId: PORSCHE, evo: true, car: 'Porsche 911 Carrera RS 3.8'},
    evo_configuration: confirmedConfig(PORSCHE, {historicalRawEvo: true}),
  };
  const reference = {car_id: PORSCHE, evo_supported: false, raw: {evo_supported: false}};
  assert.equal(hasUsableEvoSource(row, PORSCHE), false);
  assert.equal(hasUsableEvoSource(row, PORSCHE, car.evo_configuration), true);
  assert.equal(isA9OnlySelectionGated(PORSCHE, car), false);
  assert.equal(evoCatalogCapable(
    {raw: car.raw},
    reference,
    row,
  ), false);
  assert.equal(evoCatalogCapable(car, reference, row), true);
  assert.equal(reference.evo_supported, false);
});

test('C11 with retained A9 shows the editor for an explicit confirm and stays incapable until then', () => {
  const car = {raw: {carId: C11, evo: false, car: 'Mercedes-Benz C11'}};
  const reference = {car_id: C11, evo_supported: false};
  const row = a9OnlyRow(C11);
  assert.equal(evoCatalogCapable(car, reference, row), false);
  assert.equal(showEvoActiveConfiguration(car, reference, row), true);
  assert.equal(showEvoActiveConfiguration(car, reference, {bundles: {}}), false);
});

test('saved compatible provider wins over preference, draft override, and A9Garage default', () => {
  const resolved = resolveEvoProviderForDraft({
    savedProvider: 'asec',
    draftOverride: 'a9garage',
    bundles: {asec: {parts: {}}, a9garage: {parts: {}}},
    preferredProvider: 'a9garage',
    carId: 'ford-shelby-gt350r',
    eligibility: CONFIRMED,
  });
  assert.deepEqual(resolved, {provider: 'asec', reason: 'saved_selection'});
});

test('draft override then workspace preference then A9Garage then ASEC', () => {
  const both = {asec: {parts: {}}, a9garage: {parts: {}}};
  const override = resolveEvoProviderForDraft({
    bundles: both,
    draftOverride: 'asec',
    preferredProvider: 'a9garage',
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(override, {provider: 'asec', reason: 'draft_override'});

  const preference = resolveEvoProviderForDraft({
    bundles: both,
    preferredProvider: 'asec',
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(preference, {provider: 'asec', reason: 'workspace_preference'});

  const a9Default = resolveEvoProviderForDraft({
    bundles: both,
    preferredProvider: null,
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(a9Default, {provider: 'a9garage', reason: 'compatible_a9garage'});

  const onlyAsec = resolveEvoProviderForDraft({
    bundles: {asec: {parts: {}}, a9garage: null},
    carId: 'ford-shelby-gt350r',
  });
  assert.deepEqual(onlyAsec, {provider: 'asec', reason: 'single_compatible_provider'});
});

test('confirmed Porsche draft resolves A9Garage and select exposes components without ownership changes', () => {
  const row = a9OnlyRow(PORSCHE);
  const draft = confirmedConfig(PORSCHE, {historicalRawEvo: true});
  const resolved = resolveEvoProviderForDraft({
    savedProvider: null,
    bundles: row.bundles,
    preferredProvider: null,
    carId: PORSCHE,
    eligibility: draft.eligibility,
  });
  assert.deepEqual(resolved, {provider: 'a9garage', reason: 'single_compatible_provider'});
  const selected = selectEvoProvider(draft, {
    carId: PORSCHE,
    provider: resolved.provider,
    bundles: row.bundles,
  });
  assert.equal(selected.ok, true);
  assert.equal(selected.draft.reference_selection.provider, 'a9garage');
  assert.equal(selected.draft.reference_selection.release_id, '42');
  assert.equal(selected.draft.equipped.engine, null);
  assert.equal(selected.draft.unlock, 'unknown');
  const reloadedSelection = resolveSelectedEvoReference(row, selected.draft.reference_selection, {
    eligibility: selected.draft.eligibility,
  });
  assert.equal(reloadedSelection.status, 'ok');
  assert.ok(reloadedSelection.bundle.parts.engine.some((part) => part.id === 'engine_overload'));
});

test('saved provider on a confirmed car is not replaced by the A9Garage default', () => {
  const row = a9OnlyRow(P1);
  row.bundles.asec = {provider: 'asec', parts: a9Parts(), acquisition: {release_id: '43'}};
  const draft = confirmedConfig(P1, {historicalRawEvo: true});
  draft.reference_selection = {
    provider: 'asec',
    mode: 'asec_only',
    car_id: P1,
    release_id: '43',
  };
  const resolved = resolveEvoProviderForDraft({
    savedProvider: draft.reference_selection.provider,
    bundles: row.bundles,
    preferredProvider: 'a9garage',
    carId: P1,
    eligibility: draft.eligibility,
  });
  assert.deepEqual(resolved, {provider: 'asec', reason: 'saved_selection'});
});

test('eligibility confirmation round-trips through the persistence payload without a schema bump', () => {
  const config = confirmedConfig(PORSCHE, {historicalRawEvo: true});
  const payload = evoConfigurationPersistencePayload(config);
  assert.equal(payload.schema, 'garageledger-evo-configuration-1');
  assert.deepEqual(payload.eligibility, CONFIRMED);
  const stored = JSON.parse(JSON.stringify(payload));
  const reparsed = parseEvoConfiguration(serializeEvoConfiguration({
    ...stored,
    legacy: config.legacy,
    inference_policy: config.inference_policy,
  }));
  assert.equal(reparsed.eligibility.operator_confirmed_a9_only, true);
  assert.equal(reparsed.eligibility.confirmed_at, CONFIRMED_AT);
  assert.equal(reparsed.eligibility.confirmed_provider_scope, 'a9garage');
  const draft = initialEvoDraft({
    raw: {carId: PORSCHE, evo: true},
    evo_configuration: stored,
  });
  assert.equal(draft.eligibility.operator_confirmed_a9_only, true);
  assert.equal(draft.historical_raw_evo, true);
  assert.equal(draft.equipped.engine, null);
  assert.equal(draft.unlock, 'unknown');
  assert.deepEqual(draft.ownership, config.ownership);
});

test('production evaluation accepts confirmation and still blocks an unconfirmed A9-only bundle', () => {
  const bundle = a9OnlyRow(PORSCHE).bundles.a9garage;
  const blocked = evaluateProductionEvo({
    referenceBundle: bundle,
    equipped: {engine: 'engine_stock'},
    options: {eligibility: {operator_confirmed_a9_only: true}},
  });
  assert.equal(blocked.reason, 'a9_only_eligibility_gated');
  const opened = evaluateProductionEvo({
    referenceBundle: bundle,
    equipped: {engine: 'engine_stock'},
    options: {eligibility: CONFIRMED},
  });
  assert.notEqual(opened.reason, 'a9_only_eligibility_gated');
});

test('confirmed Porsche is no longer policy-gated in reconciliation; unconfirmed C11 stays blocked', () => {
  const lookup = (carId) => a9OnlyRow(carId);
  const porsche = {
    raw: {carId: PORSCHE, evo: true, car: 'Porsche 911 Carrera RS 3.8'},
    parts: {},
    evo_configuration: confirmedConfig(PORSCHE, {historicalRawEvo: true}),
  };
  const porscheRow = evoReconciliationRow(porsche, {}, {lookup});
  assert.equal(porscheRow.reference.gated, false);
  assert.deepEqual(porscheRow.reference.usable_providers, ['a9garage']);
  assert.equal(porscheRow.ownership.owned, 0);
  assert.equal(porscheRow.unlock, 'unknown');

  const c11 = {
    raw: {carId: C11, evo: false, car: 'Mercedes-Benz C11'},
    parts: {},
    evo_configuration: createEvoConfiguration({carId: C11, historicalRawEvo: false}),
  };
  const c11Row = evoReconciliationRow(c11, {}, {lookup});
  assert.equal(c11Row.reference.gated, true);
  assert.deepEqual(c11Row.reference.usable_providers, []);
  assert.ok(c11Row.steps.includes('provider_gated'));
  assert.equal(c11Row.unlock, 'unknown');
  assert.equal(c11Row.ownership.owned, 0);
});

test('editor surfaces an explicit A9Garage-only confirm control and does not treat raw.evo as confirmation', () => {
  const panel = fs.readFileSync(new URL('../src/EvoTuningPanels.jsx', import.meta.url), 'utf8');
  const editor = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  assert.match(panel, /Confirm actual EVO eligibility \(A9Garage-only\)/);
  assert.match(panel, /onConfirmA9OnlyEligibility/);
  assert.match(editor, /a9OnlyGateForCar\(carId,\s*evoDraft\)/);
  assert.doesNotMatch(editor, /raw\.evo\s*===?\s*true[\s\S]{0,80}operator_confirmed_a9_only/);
  assert.doesNotMatch(panel, /raw\.evo[\s\S]{0,80}operator_confirmed_a9_only/);
});
