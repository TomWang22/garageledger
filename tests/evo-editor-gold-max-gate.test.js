/**
 * Editor: cost-conflict vehicles can confirm gold-max from the published package,
 * and a saved EVO unlock opens tuning without the gold-max gate.
 */
import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const LYKAN = 'w-motors-lykan-hypersport';
const PORSCHE = 'porsche-911-carrera-rs-3-8';
const C11 = 'mercedes-benz-c11';

function patternParts(stage, common, rare, epic) {
  return {
    stage,
    common: Object.fromEntries(METRICS.map((metric) => [metric, common])),
    rare: Object.fromEntries(METRICS.map((metric) => [metric, rare])),
    epic: Object.fromEntries(METRICS.map((metric) => [metric, epic])),
  };
}

function rows(maxStars, stage, common, rare, epic, credits) {
  const out = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= stage; slot += 1) out.push({metric, kind: 'stage', slot, required_stars: maxStars, credits});
    for (let slot = 1; slot <= common; slot += 1) out.push({metric, kind: 'common', slot, required_stars: maxStars, credits: credits + 1});
    for (let slot = 1; slot <= rare; slot += 1) out.push({metric, kind: 'rare', slot, required_stars: maxStars, credits: credits + 2});
    for (let slot = 1; slot <= epic; slot += 1) out.push({metric, kind: 'epic', slot, required_stars: maxStars, credits: credits + 3});
  }
  return out;
}

function conflictRef(carId, maxStars, stage, common, rare, epic, rank) {
  const profile = {...patternParts(stage, common, rare, epic), stats: {rank, top_speed_mph: 200, acceleration: 70, handling: 60, nitro: 50}};
  return {
    car_id: carId,
    max_stars: maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: false,
    star_profiles: {[maxStars]: profile},
    raw: {
      max_stars: maxStars,
      max_stats: profile.stats,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      calculation_blocked: false,
      star_profiles: {[maxStars]: profile},
      conflicts: [{
        path: 'upgrade_costs',
        alternatives: [
          {source: 'asec:live', value: rows(maxStars, stage, common, rare, epic, 1000)},
          {source: 'a9garage:details', value: rows(maxStars, stage, common, rare, epic, 2500)},
        ],
      }],
    },
  };
}

function scheduleRef(carId, maxStars, stage, common, rare, epic, rank) {
  const profile = {...patternParts(stage, common, rare, epic), stats: {rank, top_speed_mph: 200, acceleration: 70, handling: 60, nitro: 50}};
  const cost = rows(maxStars, stage, common, rare, epic, 1000);
  return {
    car_id: carId,
    max_stars: maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: true,
    upgrade_costs: cost,
    star_profiles: {[maxStars]: profile},
    raw: {
      max_stars: maxStars,
      max_stats: profile.stats,
      upgrade_costs: cost,
      upgrade_costs_complete: true,
      star_profiles: {[maxStars]: profile},
      conflicts: [],
    },
  };
}

function vehicle(carId, name, maxStars, {evo = true, configuration = null} = {}) {
  return {
    active: true,
    revision: 2,
    status: 'missing',
    current: null,
    history: [],
    class: 'S',
    maxStars,
    build: 'Unknown',
    evoParts: {},
    parts: {},
    raw: {
      carId,
      car: name,
      locked: false,
      star: maxStars,
      upgStar: maxStars,
      evo,
      performance_source: 'calculated',
    },
    ...(configuration ? {evo_configuration: configuration} : {}),
  };
}

function blankConfig(carId, overrides = {}) {
  return {
    schema: 'garageledger-evo-configuration-1',
    car_id: carId,
    catalog_capability: false,
    historical_raw_evo: true,
    legacy: {evo_supported: null, evoParts: {}, note: 'historical only'},
    unlock: 'unknown',
    ownership: {engine: {}, drivetrain: {}, nitroSys: {}, nitroGainSys: {}, specialPack: {}},
    equipped: {engine: null, drivetrain: null, nitroSys: null, nitroGainSys: null, specialPack: null},
    active_mode: 'standard',
    reference_selection: null,
    eligibility: null,
    standard_gold_max: null,
    incomplete: true,
    inference_policy: {do_not_infer_from_raw_evo: true},
    ...overrides,
  };
}

let server;
let ConfigurationEditor;

before(async () => {
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
  server = await createServer({
    configFile: false,
    optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false},
  });
  ({ConfigurationEditor} = await server.ssrLoadModule('/src/ConfigurationEditor.jsx'));
});

after(() => server?.close());

function mount(t, car, catalog, evoVehicleRow = null) {
  const state = {schema: 'garageledger-1', cars: [car], imports: [], catalog: {}};
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {
    act(() => root.unmount());
    el.remove();
  });
  act(() => {
    root.render(createElement(ConfigurationEditor, {
      car,
      state,
      catalog,
      workspaceId: 'fixture',
      prefStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
      evoVehicleRow,
      onCommit: () => true,
      onClose: () => {},
    }));
  });
  const dialog = () => document.body.querySelector('dialog.custom-build');
  const button = (name) => [...dialog().querySelectorAll('button')].find((node) => node.textContent.trim() === name);
  const clickEvo = () => {
    const radio = [...dialog().querySelectorAll('input[name="evo-active-mode"]')].find((node) => node.value === 'evo');
    act(() => radio.click());
  };
  return {dialog, button, clickEvo};
}

test('Lykan cost conflict can confirm actual EVO without a merged schedule', (t) => {
  const car = vehicle(LYKAN, 'W Motors Lykan Hypersport', 5);
  const catalog = {[LYKAN]: conflictRef(LYKAN, 5, 12, 7, 5, 3, 4083)};
  const ui = mount(t, car, catalog);
  assert.equal(ui.dialog().querySelector('[aria-label="Confirm actual EVO Tuned"]'), null);
  ui.clickEvo();
  const section = ui.dialog().querySelector('[aria-label="Confirm actual EVO Tuned"]');
  assert.ok(section);
  assert.equal(ui.dialog().textContent.includes('Catalog gold-max package unavailable'), false);
  const confirm = ui.button('Confirm actual EVO Tuned and apply gold-max');
  assert.equal(confirm.disabled, false);
  act(() => confirm.click());
  assert.equal(ui.dialog().querySelector('[aria-label="Confirm actual EVO Tuned"]'), null);
  assert.equal(ui.dialog().querySelector('[aria-label="Gold-max reconciliation"]'), null);
  assert.ok(ui.dialog().querySelector('[aria-label="Gold-max complete"]'));
  assert.ok(ui.dialog().querySelector('[aria-label="EVO components"]'));
});

test('reopening confirmed Porsche EVO skips the gold-max gate and keeps eligibility', (t) => {
  const configuration = blankConfig(PORSCHE, {
    active_mode: 'evo',
    unlock: 'unlocked',
    eligibility: {
      operator_confirmed_a9_only: true,
      confirmed_at: '2026-12-14T12:00:00.000Z',
      confirmed_provider_scope: 'a9garage',
    },
    reference_selection: {
      provider: 'a9garage',
      mode: 'a9_only',
      car_id: PORSCHE,
      release_id: '42',
    },
    standard_gold_max: {
      explicit_complete: true,
      confirmed_at: '2026-12-14T12:00:00.000Z',
      max_stars: 4,
      package_source: 'upgrade_costs',
      cost_conflict: false,
    },
  });
  const car = vehicle(PORSCHE, 'Porsche 911 Carrera RS 3.8', 4, {configuration});
  const catalog = {[PORSCHE]: scheduleRef(PORSCHE, 4, 11, 7, 2, 1, 2339)};
  const ui = mount(t, car, catalog, {
    car_id: PORSCHE,
    bundles: {a9garage: {provider: 'a9garage', parts: {}, acquisition: {release_id: '42'}}},
    compatibility: {status: 'a9_only'},
  });
  const text = ui.dialog().textContent;
  assert.equal(ui.dialog().querySelector('[aria-label="Confirm actual EVO Tuned"]'), null);
  assert.equal(ui.dialog().querySelector('[aria-label="Gold-max reconciliation"]'), null);
  assert.equal(text.includes('Catalog gold-max package unavailable'), false);
  assert.equal(text.includes('A9-only eligibility gated'), false);
  assert.ok(ui.dialog().querySelector('[aria-label="EVO components"]'));
  assert.ok(ui.dialog().querySelector('[aria-label="Gold-max complete"]'));
  assert.equal(car.evo_configuration.eligibility.operator_confirmed_a9_only, true);
  assert.equal(car.evo_configuration.reference_selection.release_id, '42');
});

test('opening C11 does not auto-confirm EVO or A9 eligibility', (t) => {
  const car = vehicle(C11, 'Mercedes-Benz C11', 6, {evo: false});
  const catalog = {[C11]: scheduleRef(C11, 6, 13, 7, 5, 4, 4506)};
  const ui = mount(t, car, catalog, {
    car_id: C11,
    bundles: {a9garage: {provider: 'a9garage', parts: {}, acquisition: {release_id: '42'}}},
    compatibility: {status: 'a9_only'},
  });
  const text = ui.dialog().textContent;
  const evoRadio = [...ui.dialog().querySelectorAll('input[name="evo-active-mode"]')].find((node) => node.value === 'evo');
  assert.equal(evoRadio.checked, false);
  assert.equal(ui.dialog().querySelector('[aria-label="Confirm actual EVO Tuned"]'), null);
  assert.equal(text.includes('A9-only eligibility gated'), true);
  assert.equal(text.includes('Actual EVO Tuned confirmed'), false);
  assert.equal(car.evo_configuration, undefined);
});
