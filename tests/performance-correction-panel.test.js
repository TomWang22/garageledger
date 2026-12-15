/**
 * Disposable UI smoke for Correct values… — no operator workspace, no PostgreSQL.
 */
import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';
import {
  SHELBY_ID,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyRaw,
} from './helpers/evo-shelby-fixture.js';

if (window.HTMLDialogElement?.prototype) {
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
}

const storage = {
  getItem() { return null; },
  setItem() {},
  removeItem() {},
};

function setNativeValue(element, value) {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  descriptor.set.call(element, value);
  element.dispatchEvent(new window.Event('input', {bubbles: true}));
}

let server;
let VehicleDetailsPanel;
let setEvoReferenceIndex;
let clearSavedBuildResolutionCache;
let buildEvoReferenceDocument;
let normalizeA9EvoDocument;

before(async () => {
  server = await createServer({
    configFile: false,
    optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false},
  });
  ({VehicleDetailsPanel} = await server.ssrLoadModule('/src/VehicleDetailsPanel.jsx'));
  ({setEvoReferenceIndex} = await server.ssrLoadModule('/src/evo-reference-index.js'));
  ({clearSavedBuildResolutionCache} = await server.ssrLoadModule('/src/saved-build-resolution.js'));
  ({buildEvoReferenceDocument, normalizeA9EvoDocument} = await server.ssrLoadModule('/src/evo-reference.js'));
});

after(async () => {
  setEvoReferenceIndex?.(null);
  clearSavedBuildResolutionCache?.();
  await server?.close();
});

test('Details Correct values applies max air, Cancel writes nothing, and raw Lab tokens stay out of the primary UI', async () => {
  const doc = structuredClone(shelbyRaw());
  const a9 = normalizeA9EvoDocument(doc, {displayName: 'Ford Shelby GT350R', acquiredAt: 'fixture-t0'});
  const built = buildEvoReferenceDocument({a9Vehicles: [a9], acquiredAt: 'fixture-t0'});
  setEvoReferenceIndex({[SHELBY_ID]: built.vehicles[0]});
  clearSavedBuildResolutionCache();

  const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})});
  let state = {schema: 'garageledger-1', cars: [car], imports: [], catalog: shelbyCatalog()};
  const commits = [];
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);

  async function render() {
    await act(async () => {
      root.render(createElement(VehicleDetailsPanel, {
        car: state.cars[0],
        catalog: shelbyCatalog(),
        state,
        prefStorage: storage,
        onCommit(next) {
          commits.push(next);
          state = next;
          return true;
        },
        onClose() {},
      }));
    });
  }

  try {
    await render();
    const primary = host.textContent;
    assert.match(primary, /A9Garage Lab formula/);
    assert.equal(primary.includes('a9_lab_unproductized'), false);
    assert.equal(primary.includes('a9_lab_corrected'), false);
    assert.match(host.querySelector('[data-nitro-mode="nitro"]').textContent, /198/);

    await act(async () => { host.querySelector('[data-action="correct-values"]').click(); });
    const air = host.querySelector('[data-metric="maximum_air_speed"] input');
    assert.ok(air);
    await act(async () => { setNativeValue(air, '241'); });
    const cancel = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Cancel');
    await act(async () => { cancel.click(); });
    assert.equal(commits.length, 0);
    assert.equal(state.cars[0].raw.performance_corrections, undefined);
    assert.ok(host.querySelector('[data-action="correct-values"]'));

    await act(async () => { host.querySelector('[data-action="correct-values"]').click(); });
    await act(async () => {
      setNativeValue(host.querySelector('[data-metric="maximum_air_speed"] input'), '241');
    });
    await act(async () => { host.querySelector('[data-action="apply-corrections"]').click(); });
    assert.equal(commits.length, 1);
    assert.equal(state.cars[0].raw.performance_source, undefined);
    assert.equal(state.cars[0].raw.performance_corrections.entries.maximum_air_speed.value, 241);
    assert.equal(state.cars[0].raw.performance_corrections.entries.maximum_air_speed.source, 'manual_entry');

    await render();
    const airCard = host.querySelector('[data-metric="maximum_air_speed"]');
    assert.match(airCard.textContent, /241/);
    assert.match(airCard.textContent, /manual/i);
    assert.equal(host.textContent.includes('a9_lab_corrected'), false);
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
  }
});
