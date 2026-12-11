import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';
import {catalogPolicyPrefKey} from '../src/catalog-policy-pref.js';
import {collectionClassCounts, readCollectionSortPreference} from '../src/collection-page.js';
import {empty, ingest} from '../src/model.js';

let server, CollectionPage, standardCompletion;
before(async () => {
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  ({CollectionPage} = await server.ssrLoadModule('/src/CollectionPage.jsx'));
  ({standardCompletion} = await server.ssrLoadModule('/src/CollectionTable.jsx'));
});
after(() => server?.close());

test('a saved acceleration alias selects the visible acceleration sort option', () => {
  const saved = {sortKey: 'acceleration', direction: 'asc', groupByClass: false};
  assert.deepEqual(readCollectionSortPreference({getItem: () => JSON.stringify(saved)}), {...saved, sortKey: 'accel'});
});

test('standard slots require known counts and an undisputed complete schedule; zero is meaningful', () => {
  const raw = {upgrade_costs_complete: true, upgrade_costs: [
    {metric: 'handling', kind: 'stage', slot: 1, credits: 40},
    {metric: 'handling', kind: 'epic', slot: 1, credits: 100},
  ]};
  const slots = (parts, patch) => standardCompletion({handling: parts}, {raw: {...raw, ...patch}});
  assert.equal(slots({stage: 0}), null);
  assert.equal(slots({stage: 0, epic: 0}), '0/2');
  assert.equal(slots({stage: 1, epic: 0}), '1/2');
  assert.equal(slots({stage: 2, epic: 0}), null);
  assert.equal(slots({stage: 1, epic: 1}, {upgrade_costs_complete: false}), null);
  assert.equal(slots({stage: 1, epic: 1}, {conflicts: [{path: 'upgrade_costs'}]}), null);
});

test('Collection composes views from the same rows; browsing reset never writes the workspace policy', t => {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'one', car: 'Test One', class: 'S', manualRank: 100, evo: true},
    {carId: 'two', car: 'Test Two', class: 'S', manualRank: 800, evo: true},
    {carId: 'three', car: 'Test Three', class: 'D', evo: false},
    {carId: 'four', car: 'Archived lock', locked: true},
  ].map(c => ({star: 2, upgStar: 0, locked: false, ...c}))});
  state.cars.forEach(c => { c.class = c.raw.class; c.maxStars = 5; });
  const roster = state.cars.filter(c => c.active);
  const calls = [];
  const policyKey = catalogPolicyPrefKey('fixture');
  const storage = {getItem: key => key === policyKey ? 'asec_only' : null,
    setItem: (key, value) => calls.push([key, value])};
  function Workspace() {
    const [cls, setClass] = useState('All'), [search, setSearch] = useState('');
    return createElement(CollectionPage, {garage: roster, state, catalog: {}, storage, workspaceId: 'fixture',
      classFilter: cls, search, onClassFilter: setClass, onSearch: setSearch,
      catalogPolicy: 'asec_only', catalogPolicyOptions: [{value: 'asec_only', label: 'ASEC-only profiles'}],
      onCatalogPolicy: () => assert.fail('Unexpected policy change'),
      cars: roster.filter(c => (cls === 'All' || cls === c.class) && c.raw.car.includes(search))});
  }
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {act(() => root.unmount()); el.remove();});
  act(() => root.render(createElement(Workspace)));
  const button = name => [...el.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent) === name);
  const click = name => act(() => button(name).click());
  const change = (label, value) => act(() => {
    const field = el.querySelector(`[aria-label="${label}"]`);
    if (field.tagName === 'INPUT') {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new window.Event('input', {bubbles: true}));
    } else {
      field.value = value;
      field.dispatchEvent(new window.Event('change', {bubbles: true}));
    }
  });
  const ids = () => [...el.querySelectorAll('[data-car-id]')].map(n => n.dataset.carId);
  const details = el.querySelector('.collection-advanced');
  assert.equal(details.open, false);
  for (const label of ['Collection display mode', 'Collection reference catalog policy']) {
    assert.ok(details.querySelector(`[aria-label="${label}"]`));
  }
  assert.match(details.querySelector('summary').textContent, /ASEC-only/);
  assert.deepEqual(collectionClassCounts([...roster, {class: 'unrecognized'}]), {All: 4, D: 1, C: 0, B: 0, A: 0, S: 2, Unknown: 1});
  click('Class S (2)');
  change('Search cars', 'Test');
  click('EVO installed (2)');
  change('Filter by progression', 'below_maximum');
  change('Sort collection', 'name');
  click('Ascending');
  assert.deepEqual(ids(), ['one', 'two']);
  click('Compact cards');
  assert.deepEqual(ids(), ['one', 'two']);
  click('Table');
  assert.deepEqual(ids(), ['one', 'two']);
  const cells = el.querySelector('tbody tr').cells;
  assert.match(cells[1].textContent, /100Imported/);
  assert.deepEqual([...cells].slice(2, 7).map(c => c.textContent), ['2/5', '—', 'Stock', '—', 'Installed (import)']);
  assert.deepEqual([...cells].slice(8, 12).map(c => c.textContent), ['—', '—', '—', '—']);
  assert.match(el.querySelector('.collection-results').textContent, /Class S.*Test.*EVO installed.*Below maximum/);
  click('Reset browsing filters');
  assert.equal(el.querySelector('[aria-label="Search cars"]').value, '');
  assert.equal(el.querySelector('[aria-label="Filter by progression"]').value, 'all');
  assert.equal(el.querySelector('[aria-label="Sort collection"]').value, 'garage_rank');
  assert.equal(el.querySelector('.collection-grid').dataset.density, 'comfortable');
  assert.equal(button('All classes (3)').getAttribute('aria-pressed'), 'true');
  assert.equal(button('Descending').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(ids(), ['three', 'two', 'one']);
  assert.equal(el.querySelector('.collection-page').dataset.catalogPolicy, 'asec_only');
  assert.equal(calls.some(([key]) => key === policyKey), false);
});
