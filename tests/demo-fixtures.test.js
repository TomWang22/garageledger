import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {empty, ingest} from '../src/model.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {COMPARE_MODES, compareValue} from '../src/compare-modes.js';

const garage = JSON.parse(fs.readFileSync('fixtures/demo-garage.json', 'utf8'));
const catalogDoc = JSON.parse(fs.readFileSync('fixtures/demo-catalog.json', 'utf8'));

test('demo fixtures are marked synthetic and importable', () => {
  assert.equal(garage.demo, true);
  assert.equal(catalogDoc.provider, 'garageledger-demo');
  const state = ingest(empty(), garage);
  assert.equal(state.cars.filter((c) => c.active).length, 4);
  assert.equal(state.cars.filter((c) => c.raw.locked).length, 1);
});

test('demo catalog exercises stock, missing EIP, unknown fields, and compare bases', () => {
  const state = ingest(empty(), garage);
  state.catalog = Object.fromEntries(catalogDoc.cars.map((c) => [c.car_id, {...c, raw: c}]));
  const stock = preview(state.cars.find((c) => c.raw.carId === 'demo-stock-sprint'), state.catalog['demo-stock-sprint'], 0, {});
  assert.ok(Object.values(stock.stats).every((x) => typeof x === 'number'));
  const mid = state.cars.find((c) => c.raw.carId === 'demo-mid-eip');
  assert.equal(mid.raw.noEip, true);
  const plans = planBatch(state.cars, state.catalog);
  assert.ok(plans.some((p) => p.id === 'demo-stock-sprint' && !p.reason));
  assert.ok(plans.some((p) => p.id === 'demo-mid-eip' && p.reason));
  const gold = state.cars.find((c) => c.raw.carId === 'demo-gold-max');
  const refBasis = compareValue(gold, state.catalog, 'reference_vs_reference', 'rank').basis;
  assert.match(refBasis, /reference_profile/);
  assert.ok(COMPARE_MODES.includes('current_vs_gold_max'));
});
