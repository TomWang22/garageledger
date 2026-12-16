/**
 * Stage I4c — 276-car calculation parity hard gate.
 * Synthetic fixture only. fakeLoad; Postgres is not required.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {hasEmbeddedCatalogTrees} from '../src/workspace-reference-pins.js';
import {
  REPRESENTATIVE_CAR_COUNT,
  SHELBY_CAR_ID,
  buildRepresentative276,
  runCalculationParity,
} from './fixtures/performance-catalog/representative-276.js';

const bundle = buildRepresentative276();

test('representative 276 fixture is legacy / dual-write / pins-only', () => {
  assert.equal(bundle.cars.length, REPRESENTATIVE_CAR_COUNT);
  assert.equal(bundle.cars.filter((car) => car.raw.locked !== true).length, REPRESENTATIVE_CAR_COUNT);
  assert.equal(bundle.cars.filter((car) => car.raw.carId === SHELBY_CAR_ID).length, 1);
  assert.equal(bundle.cars[0].raw.evo, true);
  assert.equal(bundle.cars[0].evo_configuration.active_mode, 'evo');
  assert.equal(Object.keys(bundle.asecBody).length, REPRESENTATIVE_CAR_COUNT);
  assert.equal(Object.keys(bundle.a9Body).length, REPRESENTATIVE_CAR_COUNT);
  assert.notEqual(bundle.asecSha256, bundle.a9Sha256);
  assert.equal(hasEmbeddedCatalogTrees(bundle.states.legacy), true);
  assert.equal(bundle.states.legacy.reference_pins, undefined);
  assert.equal(hasEmbeddedCatalogTrees(bundle.states.dual), true);
  assert.equal(bundle.states.dual.workspace_storage, 'pins-v1');
  assert.equal(hasEmbeddedCatalogTrees(bundle.states.pinsOnly), false);
  assert.equal(bundle.states.pinsOnly.workspace_storage, 'pins-v1');
  assert.equal(bundle.states.pinsOnly.catalog, undefined);
  const legacyBytes = Buffer.byteLength(JSON.stringify(bundle.states.legacy));
  const dualBytes = Buffer.byteLength(JSON.stringify(bundle.states.dual));
  const pinsBytes = Buffer.byteLength(JSON.stringify(bundle.states.pinsOnly));
  assert.ok(pinsBytes < legacyBytes);
  assert.ok(dualBytes > legacyBytes);
});

test('calculation parity 276/276 legacy embedded vs expand(pins)', {timeout: 180_000}, async () => {
  const report = await runCalculationParity(bundle);
  assert.equal(report.ok, true, JSON.stringify({
    matched: report.matched,
    total: report.total,
    calculated_merged_ranks: report.calculated_merged_ranks,
    catalog_equal: report.catalog_equal,
    dual_write_catalog_equal: report.dual_write_catalog_equal,
    dual_write_error: report.dual_write_error,
    shelby_evo: report.shelby_evo,
    sort_equal: report.sort_equal,
    failures: report.failures,
  }, null, 2));
  assert.equal(report.matched, REPRESENTATIVE_CAR_COUNT);
  assert.equal(report.total, REPRESENTATIVE_CAR_COUNT);
  assert.equal(report.shelby_evo_calculated, true);
  assert.equal(report.shelby_evo.ground_provenance, 'evo_tuned_calculated');
  assert.equal(report.sort_equal.garage_rank, true);
  assert.equal(report.sort_equal.gold_max_rank, true);
});
