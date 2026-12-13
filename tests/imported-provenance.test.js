import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {candidateFields} from '../src/display-capture.js';
import {readImportedPerformance} from '../src/performance-source.js';

function carWithCapture({
  capturedAt = '2026-12-09T18:22:00.000Z',
  speedUnit = 'km/h',
  displayedSpeed = 184.7,
} = {}) {
  const car = {
    revision: 1,
    raw: {
      carId: 'kimera',
      car: 'Kimera EVO37',
      manualRank: 3064,
    },
    displayCapture: {
      revision: 1,
      captured_at: capturedAt,
      parsed: {
        speed_unit: speedUnit,
        metrics: {
          top_speed: {stock: 180, displayed: displayedSpeed, additional: null, ambiguous: false, extras: []},
          acceleration: {stock: 70, displayed: 80.73, additional: null, ambiguous: false, extras: []},
          handling: {stock: 70, displayed: 77.81, additional: null, ambiguous: false, extras: []},
          nitro: {stock: 50, displayed: 56.79, additional: null, ambiguous: false, extras: []},
        },
        field_issues: {},
      },
    },
  };
  return car;
}

const catalog = {
  kimera: {
    stock_stats: {top_speed_mph: 180},
    max_stats: {top_speed_mph: 185},
  },
};

test('candidateFields passes capturedAt through for Imported disclosure', () => {
  const fields = candidateFields(carWithCapture(), {catalog});
  assert.ok(fields);
  assert.equal(fields.capturedAt, '2026-12-09T18:22:00.000Z');
  assert.equal(fields.captured_at, '2026-12-09T18:22:00.000Z');
  assert.equal(fields.top_speed_mph, 184.7);
});

test('readImportedPerformance discloses A9Garage card provenance and capture time', () => {
  const imported = readImportedPerformance(carWithCapture(), {catalog});
  assert.equal(imported.source, 'tracker');
  assert.equal(imported.capturedAt, '2026-12-09T18:22:00.000Z');
  assert.equal(imported.rank, 3064);
  assert.equal(imported.top_speed_mph, 184.7);
  assert.match(imported.disclosure, /A9Garage card · displayed column/);
  assert.match(imported.disclosure, /captured 2026-12-09T18:22:00\.000Z/);
  assert.match(imported.disclosure, /independent of draft/);
  assert.match(imported.disclosure, /not personal live performance/i);
  assert.match(imported.disclosure, /speed resolved as mph/);
});

test('missing capture time is never invented', () => {
  const car = carWithCapture({capturedAt: null});
  delete car.displayCapture.captured_at;
  const imported = readImportedPerformance(car, {catalog});
  assert.equal(imported.capturedAt, null);
  assert.doesNotMatch(imported.disclosure, /captured /);
});

test('ConfigurationEditor exposes Import & Review refresh CTA for Imported mode', () => {
  const source = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  assert.match(source, /Refresh(?: \/ reconcile)? via Import &amp; Review|Refresh(?: \/ reconcile)? via Import & Review/);
  assert.match(source, /onOpenImportReview/);
  assert.match(source, /performanceMode === 'imported'/);
});
