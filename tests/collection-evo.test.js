import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const moduleUrl = new URL('../src/collection-evo.js', import.meta.url);

async function loadEvoModule() {
  return import(moduleUrl).catch(() => ({}));
}

test('recorded EVO requires the strict imported boolean', async () => {
  const {evoRecordedInstalled} = await loadEvoModule();
  assert.equal(typeof evoRecordedInstalled, 'function');
  assert.equal(evoRecordedInstalled({raw: {evo: true}}), true);
  for (const car of [
    {raw: {evo: false}},
    {raw: {evo: null}},
    {raw: {evo: 1}},
    {raw: {evo: 'true'}},
    {raw: {evo_supported: true}},
    {raw: {manualRank: 5000}},
    {raw: {goldMax: {rank: 5000}}},
    {raw: {}},
    {},
    null,
  ]) {
    assert.equal(evoRecordedInstalled(car), false);
  }
});

test('Collection page composes the EVO toggle after incoming filters and before sorting', () => {
  const page = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  assert.match(page, /evoRecordedInstalled/);
  assert.match(page, /EVO installed \(\{evoCount\}\)/);
  assert.match(page, /aria-pressed=\{evoOnly\}/);
  assert.match(page, /evoOnly \? cars\.filter\(evoRecordedInstalled\) : cars/);
  assert.match(page, /sortCollectionCars\(\s*evoFilteredCars,/);
});

test('active configuration indicator distinguishes Standard and EVO Tuned from the import flag', async () => {
  const {evoActiveIndicator} = await loadEvoModule();
  assert.equal(typeof evoActiveIndicator, 'function');
  assert.equal(evoActiveIndicator({raw: {evo: true}}), null);
  assert.equal(evoActiveIndicator(null), null);
  const standard = evoActiveIndicator({raw: {evo: true}, evo_configuration: {active_mode: 'standard'}});
  assert.equal(standard.mode, 'standard');
  assert.equal(standard.label, 'Standard');
  const tuned = evoActiveIndicator({
    raw: {evo: true},
    evo_configuration: {active_mode: 'evo', reference_selection: {provider: 'asec'}},
  }, {savedBuild: {evo: {active: true, available: true}}});
  assert.equal(tuned.mode, 'evo');
  assert.equal(tuned.label, 'EVO Tuned');
  assert.equal(tuned.calculable, true);
  const withheld = evoActiveIndicator({evo_configuration: {active_mode: 'evo'}}, {
    savedBuild: {evo: {active: true, available: false, reason: 'missing_selection'}},
  });
  assert.equal(withheld.calculable, false);
  assert.match(withheld.title, /One or more EVO components not recorded/);
});

test('vehicle cards and table show the active configuration indicator', () => {
  const card = fs.readFileSync(new URL('../src/VehicleCard.jsx', import.meta.url), 'utf8');
  const headline = fs.readFileSync(new URL('../src/VehicleRankHeadline.jsx', import.meta.url), 'utf8');
  const table = fs.readFileSync(new URL('../src/CollectionTable.jsx', import.meta.url), 'utf8');
  for (const source of [card, table]) assert.match(source, /evoActiveIndicator\(/);
  assert.match(card, /<VehicleRankHeadline headline=\{headline\} activeConfig=\{activeConfig\}/);
  for (const source of [headline, table]) assert.match(source, /data-evo-mode/);
});

test('vehicle cards disclose recorded EVO as imported, not confirmed', () => {
  const card = fs.readFileSync(new URL('../src/VehicleCard.jsx', import.meta.url), 'utf8');
  assert.match(card, /evoRecordedInstalled\(car\)/);
  assert.match(card, /Imported EVO flag/);
  assert.doesNotMatch(card, /Installed \(import\)/);
  assert.doesNotMatch(card, /EVO operator-confirmed/);
});
