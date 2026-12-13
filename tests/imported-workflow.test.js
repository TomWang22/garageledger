import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {empty, ingest} from '../src/model.js';
import {
  describeImportedEvoContext,
  importedConfigurationSummary,
  performanceDisplayForMode,
  readImportedPerformance,
} from '../src/performance-source.js';

function carState(rawOverrides = {}, {parts = {}, catalog = {}} = {}) {
  const garage = {
    a9garage_export: 1,
    cars: [{
      carId: 'ford-shelby-gt350r',
      car: 'Ford Shelby GT350R',
      locked: false,
      star: 4,
      upgStar: 4,
      evo: true,
      oc: false,
      manualRank: 3048,
      ...rawOverrides,
    }],
  };
  const state = ingest(empty(), garage);
  state.cars[0].parts = parts;
  state.catalog = catalog;
  return state;
}

test('imported performance is labeled as a historical snapshot with source and capture', () => {
  const state = carState();
  const car = state.cars[0];
  car.revision = 1;
  car.displayCapture = {
    revision: 1,
    captured_at: '2026-12-09T18:22:00.000Z',
    parsed: {
      speed_unit: 'mph',
      metrics: {
        top_speed: {stock: 171, displayed: 186.3, additional: null, ambiguous: false, extras: []},
        acceleration: {stock: 64, displayed: 75.06, additional: null, ambiguous: false, extras: []},
        handling: {stock: 47, displayed: 58.97, additional: null, ambiguous: false, extras: []},
        nitro: {stock: 34, displayed: 52.93, additional: null, ambiguous: false, extras: []},
      },
      field_issues: {},
    },
  };
  const imported = readImportedPerformance(car, {
    catalog: {'ford-shelby-gt350r': {stock_stats: {top_speed_mph: 171}, max_stats: {top_speed_mph: 186.3}}},
  });
  assert.equal(imported.historical, true);
  assert.equal(imported.rank, 3048);
  assert.equal(imported.capturedAt, '2026-12-09T18:22:00.000Z');
  assert.match(imported.disclosure, /historical/i);
  assert.match(imported.disclosure, /not your current installed/i);
  assert.doesNotMatch(imported.disclosure, /observation/i);
});

test('imported configuration summary never fabricates parts or EVO components', () => {
  const catalog = {
    'ford-shelby-gt350r': {
      car_id: 'ford-shelby-gt350r',
      max_stars: 4,
      max_stats: {rank: 2548},
      evo_supported: true,
    },
  };
  const state = carState({}, {catalog});
  const summary = importedConfigurationSummary(state.cars[0], catalog);
  assert.equal(summary.ownedStars, 4);
  assert.equal(summary.evoFlag, true);
  assert.equal(summary.partsStatus, 'unknown');
  assert.equal(summary.evoComponentsStatus, 'unknown');
  assert.equal(summary.fabricatesParts, false);
  assert.match(summary.note, /does not include installed regular upgrades/i);
});

test('EVO context distinguishes imported rank, gold-max rank, and unknown tuning', () => {
  const catalog = {
    'ford-shelby-gt350r': {
      car_id: 'ford-shelby-gt350r',
      max_stars: 4,
      max_stats: {rank: 2548},
      evo_supported: true,
    },
  };
  const state = carState({}, {catalog});
  const ctx = describeImportedEvoContext(state.cars[0], catalog);
  assert.equal(ctx.evoCapable, true);
  assert.equal(ctx.evoUnlocked, true);
  assert.equal(ctx.importedRank, 3048);
  assert.equal(ctx.originalGoldMaxRank, 2548);
  assert.equal(ctx.activeTuning, 'unknown');
  assert.notEqual(ctx.importedRank, ctx.originalGoldMaxRank);
  assert.match(ctx.disclosure, /unknown active tuning/i);
});

test('manual display disclosure avoids observation terminology', () => {
  const state = carState({evo: false, manualRank: null});
  const display = performanceDisplayForMode('manual', {car: state.cars[0]});
  assert.doesNotMatch(display.disclosure, /observation/i);
  assert.match(display.disclosure, /you type|user-entered/i);
});

test('Import Review copy separates configuration, performance, and catalog', () => {
  const src = fs.readFileSync(new URL('../src/ImportReview.jsx', import.meta.url), 'utf8');
  assert.match(src, /Import configuration/i);
  assert.match(src, /Import performance/i);
  assert.match(src, /Catalog reference/i);
  assert.match(src, /does not include installed regular upgrades/i);
  assert.doesNotMatch(src, /automatic refresh|auto-refresh/i);
});

test('ordinary Custom Build path keeps observations out of Imported\/Manual primary panel', () => {
  const editor = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  const buildStart = editor.indexOf('const buildPanel');
  const advancedStart = editor.indexOf('const advancedPanel');
  assert.ok(buildStart > 0 && advancedStart > buildStart);
  const primary = editor.slice(buildStart, advancedStart);
  assert.equal(primary.includes('<ObservationsSection'), false);
  assert.match(editor.slice(advancedStart), /ObservationsSection/);
});
