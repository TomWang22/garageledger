/**
 * Export builders stay usable on a few hundred vehicles.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {buildExportCsv, buildExportDocument, buildExportVehicle} from '../src/garage-export.js';

function syntheticCar(index) {
  const classes = ['D', 'C', 'B', 'A', 'S'];
  return {
    active: true,
    revision: 0,
    class: classes[index % classes.length],
    maxStars: 4,
    raw: {
      carId: `scale-${index}`,
      car: `Scale Car ${index}`,
      star: (index % 4) + 1,
      locked: false,
      class: classes[index % classes.length],
    },
    parts: {
      top_speed: {stage: index % 3, common: 0, rare: 0, epic: 0},
      acceleration: {stage: 1, common: 1, rare: 0, epic: 0},
      handling: {stage: 0, common: 0, rare: 0, epic: 0},
      nitro: {stage: 2, common: 0, rare: 1, epic: 0},
    },
  };
}

test('building a document and CSV for 300 vehicles finishes within 2 seconds', () => {
  const cars = Array.from({length: 300}, (_, index) => syntheticCar(index));
  const started = performance.now();
  const vehicles = cars.map((car) => buildExportVehicle(car, {}, {includeExtended: true}));
  const doc = buildExportDocument({
    vehicles,
    meta: {
      exported_at: '2026-12-14T00:00:00.000Z',
      scope: 'roster',
      source: 'working_copy',
      workspace_revision: 1,
      workspace_id: 'scale',
      include_extended: true,
    },
  });
  const csv = buildExportCsv(vehicles, {includeExtended: true});
  const elapsed = performance.now() - started;
  assert.equal(doc.vehicle_count, 300);
  assert.equal(doc.schema, 'garageledger-export-1');
  assert.equal(csv.split('\n').length > 300, true);
  assert.ok(elapsed < 2000, `export took ${elapsed}ms`);
});
