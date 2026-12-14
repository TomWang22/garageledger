import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cohortEvoSupported,
  evoCatalogCapable,
  hasUsableEvoSource,
  needsEvoHistoricalReconciliation,
  showEvoActiveConfiguration,
} from '../src/evo-editor-eligibility.js';

const bentley = {
  raw: {carId: 'bentley-continental-gt3', evo: false, car: 'Bentley Continental GT3'},
};
const bentleyRef = {car_id: 'bentley-continental-gt3', evo_supported: false, raw: {evo_supported: false}};

const shelby = {
  raw: {carId: 'ford-shelby-gt350r', evo: true, car: 'Ford Shelby GT350R'},
};
const shelbyRef = {car_id: 'ford-shelby-gt350r', evo_supported: true, raw: {evo_supported: true}};

const p1 = {raw: {carId: 'mclaren-p1', evo: true, car: 'McLaren P1'}};
const p1Ref = {car_id: 'mclaren-p1', evo_supported: false, raw: {evo_supported: false}};

const kimeraNamedEvo = {
  raw: {carId: 'kimera-evo37', evo: false, car: 'Kimera EVO37'},
};
const kimeraRef = {car_id: 'kimera-evo37', evo_supported: false, raw: {evo_supported: false}};

test('Bentley confirmed non-EVO: hide ActiveConfiguration', () => {
  assert.equal(cohortEvoSupported(bentleyRef), false);
  assert.equal(evoCatalogCapable(bentley, bentleyRef, null), false);
  assert.equal(showEvoActiveConfiguration(bentley, bentleyRef, null), false);
});

test('Shelby cohort-capable: show ActiveConfiguration', () => {
  assert.equal(cohortEvoSupported(shelbyRef), true);
  assert.equal(evoCatalogCapable(shelby, shelbyRef, {bundles: {asec: {parts: {}}}}), true);
  assert.equal(showEvoActiveConfiguration(shelby, shelbyRef, {bundles: {asec: {parts: {}}}}), true);
});

test('vehicle name with EVO does not establish capability', () => {
  assert.equal(showEvoActiveConfiguration(kimeraNamedEvo, kimeraRef, null), false);
  assert.equal(evoCatalogCapable(kimeraNamedEvo, kimeraRef, null), false);
});

test('historical raw.evo with unresolved capability still shows section for reconciliation', () => {
  assert.equal(needsEvoHistoricalReconciliation(p1, p1Ref), true);
  assert.equal(evoCatalogCapable(p1, p1Ref, {bundles: {a9garage: {parts: {}}}}), false);
  assert.equal(showEvoActiveConfiguration(p1, p1Ref, {bundles: {a9garage: {parts: {}}}}), true);
});

test('gated A9-only bundle alone is not catalog capable', () => {
  assert.equal(hasUsableEvoSource({bundles: {a9garage: {parts: {}}}}, 'mclaren-p1'), false);
  assert.equal(hasUsableEvoSource({bundles: {a9garage: {parts: {}}}}, 'ford-shelby-gt350r'), true);
  assert.equal(hasUsableEvoSource({bundles: {asec: {parts: {}}}}, 'mclaren-p1'), true);
});

test('saved evo_configuration shows ActiveConfiguration even when cohort false', () => {
  const car = {
    raw: {carId: 'some-car', evo: false},
    evo_configuration: {schema: 'garageledger-evo-configuration-1', active_mode: 'standard'},
  };
  assert.equal(showEvoActiveConfiguration(car, {evo_supported: false}, null), true);
});
