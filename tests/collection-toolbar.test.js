import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';
import {pathForPage} from '../src/app-routes.js';
import {catalogPolicyPrefKey} from '../src/catalog-policy-pref.js';
import {collectionClassCounts, readCollectionSortPreference} from '../src/collection-page.js';
import {empty, ingest} from '../src/model.js';
import {useAnalyticsCollectionScope} from '../src/use-analytics-collection-scope.js';
import {useAppRoute} from '../src/use-app-route.js';

let server, CollectionPage, standardCompletion;
before(async () => {
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  ({CollectionPage} = await server.ssrLoadModule('/src/CollectionPage.jsx'));
  ({standardCompletion} = await server.ssrLoadModule('/src/CollectionTable.jsx'));
});
after(() => server?.close());

async function mount(t, Workspace) {
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {act(() => root.unmount()); el.remove();});
  await act(async () => root.render(createElement(Workspace)));
  const button = name => {
    const node = [...el.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent).trim() === name);
    assert.ok(node, `missing button ${name}`);
    return node;
  };
  const click = name => act(async () => button(name).click());
  const change = (label, value) => act(async () => {
    const field = el.querySelector(`[aria-label="${label}"]`);
    if (field.tagName === 'INPUT') {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new window.Event('input', {bubbles: true}));
    } else {
      field.value = value;
      field.dispatchEvent(new window.Event('change', {bubbles: true}));
    }
  });
  return {el, button, click, change};
}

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
  const starred = {max_stars: 1, raw: {upgrade_costs_complete: true, upgrade_costs: raw.upgrade_costs.map((row) => ({...row, required_stars: 1}))}};
  assert.equal(standardCompletion({handling: {stage: 1, epic: 0}}, starred), '1/2');
  starred.raw.star_profiles = {1: {epic: {top_speed: 0, acceleration: 0, handling: 2, nitro: 0}}};
  assert.equal(standardCompletion({handling: {stage: 1, epic: 0}}, starred), null, 'profile/schedule epic conflict at max stars');
});

test('Collection composes views from the same rows; browsing reset never writes the workspace policy', async t => {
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
  const {el, button, click, change} = await mount(t, Workspace);
  const ids = () => [...el.querySelectorAll('[data-car-id]')].map(n => n.dataset.carId);
  const details = el.querySelector('.collection-advanced');
  assert.equal(details.open, false);
  for (const label of ['Collection display mode', 'Collection reference catalog policy']) {
    assert.ok(details.querySelector(`[aria-label="${label}"]`));
  }
  assert.match(details.querySelector('summary').textContent, /ASEC-only/);
  assert.deepEqual(collectionClassCounts([...roster, {class: 'unrecognized'}]), {All: 4, D: 1, C: 0, B: 0, A: 0, S: 2, Unknown: 1});
  await click('Class S (2)');
  await change('Search cars', 'Test');
  await click('EVO installed (2)');
  await change('Filter by progression', 'below_maximum');
  await change('Sort collection', 'name');
  await click('Ascending');
  assert.deepEqual(ids(), ['one', 'two']);
  await click('Compact cards');
  assert.deepEqual(ids(), ['one', 'two']);
  await click('Table');
  assert.deepEqual(ids(), ['one', 'two']);
  const cells = el.querySelector('tbody tr').cells;
  assert.match(cells[1].textContent, /100Imported/);
  assert.deepEqual([...cells].slice(2, 7).map(c => c.textContent), ['2/5', '—', 'Stock', '—', 'Installed (import)']);
  assert.deepEqual([...cells].slice(8, 12).map(c => c.textContent), ['—', '—', '—', '—']);
  assert.match(el.querySelector('.collection-results').textContent, /Class S.*Test.*EVO installed.*Below maximum/);
  await click('Reset browsing filters');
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

test('Collection selection survives every browsing filter and bulk select adds only visible unlocked IDs', async t => {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'coupe', car: 'Example Coupe', class: 'S', evo: true},
    {carId: 'gt', car: 'Example GT', class: 'S', star: 4},
    {carId: 'rally', car: 'Example Rally', class: 'D'},
    {carId: 'locked', car: 'Locked example', locked: true},
  ].map(c => ({star: 2, upgStar: 0, locked: false, ...c}))});
  state.cars.forEach(c => { c.class = c.raw.class; c.maxStars = 4; });
  const cars = state.cars.filter(c => c.active);
  const opened = [];
  function Workspace() {
    const [cls, setClass] = useState('All'), [search, setSearch] = useState('');
    const [selection, setSelection] = useState([]);
    return createElement(CollectionPage, {
      state, catalog: {}, garage: cars, classFilter: cls, search, onClassFilter: setClass, onSearch: setSearch,
      cars: cars.filter(c => (cls === 'All' || cls === c.class) && c.raw.car.includes(search)),
      selection, setSelection, onOpenCompare: () => opened.push(selection),
      onToggleCompare: ({raw: {carId}}) => setSelection((ids) => ids.includes(carId)
        ? ids.filter((id) => id !== carId) : [...ids, carId]),
    });
  }
  const {el, button, click, change} = await mount(t, Workspace);
  const status = () => [...el.querySelectorAll('.collection-toolbar [role="status"]')].map(n => n.textContent).join(' ');
  const compareToggle = id => el.querySelector(`[data-car-id="${id}"] button[aria-pressed]`);
  assert.equal(button('Compare selected (0)').disabled, true);
  assert.equal(button('Clear selection').disabled, true);
  await act(async () => compareToggle('rally').click());
  assert.equal(button('Compare selected (1)').disabled, true);

  await click('Class S (2)');
  assert.match(status(), /1 selected hidden by filters/);
  await click('Select filtered');
  assert.equal(button('Select filtered').disabled, true);
  await click('Select filtered');
  assert.equal(compareToggle('coupe').getAttribute('aria-pressed'), 'true');
  assert.equal(compareToggle('gt').getAttribute('aria-pressed'), 'true');
  assert.match(status(), /3 vehicles selected/);
  assert.ok(button('Compare selected (3)').classList.contains('primary'));
  assert.equal(button('Compare selected (3)').disabled, false);

  await click('EVO installed (1)');
  assert.match(status(), /2 selected hidden by filters/);
  await click('EVO installed (1)');
  await change('Filter by progression', 'maximum');
  assert.match(status(), /2 selected hidden by filters/);
  await change('Filter by progression', 'all');
  await change('Search cars', 'No match');
  assert.match(status(), /3 selected hidden by filters/);
  assert.equal(button('Select filtered').disabled, true);

  await click('Compare selected (3)');
  assert.equal(opened.length, 1);
  assert.equal(opened[0].length, 3);
  assert.deepEqual(new Set(opened[0]), new Set(['rally', 'coupe', 'gt']));
  await click('Clear selection');
  assert.equal(button('Compare selected (0)').disabled, true);
  assert.doesNotMatch(status(), /hidden by filters/);
  await click('Reset browsing filters');
  await change('Filter by progression', 'locked_or_key');
  assert.equal(compareToggle('locked').disabled, true);
  assert.equal(button('Select filtered').disabled, true);
});

test('Analytics drill-downs show the resolved catalog class in cards and the table', async t => {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'catalog-only', car: 'Catalog Only', star: 2, upgStar: 0, locked: false},
  ]});
  const catalog = {'catalog-only': {class: 'D'}};
  const before = structuredClone(state);
  const {el, click} = await mount(t, () => createElement(CollectionPage, {
    state, catalog, garage: state.cars, completionFilter: {kind: 'unlocked', classFilter: 'D'},
  }));
  const badge = () => el.querySelector('[data-car-id="catalog-only"] .class-badge');
  assert.equal(badge().textContent, 'D');
  await click('Compact cards');
  assert.equal(badge().textContent, 'D');
  await click('Table');
  assert.equal(badge().textContent, 'D');
  assert.equal(badge().getAttribute('aria-label'), 'Class D');
  assert.deepEqual(state, before);
});

test('Analytics Collection scopes restore from history and on a fresh mount', async t => {
  const {history, location} = window;
  const originalUrl = location.href;
  history.replaceState(null, '', '/app/overview?workspace=fixture');
  t.after(() => history.replaceState(null, '', originalUrl));
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'one', car: 'Test D', star: 2, upgStar: 0, locked: false, class: 'D'},
    {carId: 'two', car: 'Test B', star: 2, upgStar: 0, locked: false, class: 'B'},
  ]});
  const catalog = {one: {class: 'D'}, two: {class: 'B'}};
  const before = structuredClone(state);
  function Workspace() {
    const router = useAppRoute({ready: true, workspaceId: 'fixture'});
    const [, setTab] = useState('Collection');
    const [cls, setCls] = useState('All'), [search, setSearch] = useState('');
    const {openCollectionFromAnalytics, collectionScopeProps} = useAnalyticsCollectionScope({
      router, setTab, setCls, setSearch,
      nav: (page, options) => {router.navigate(pathForPage(page), options); return true;},
    });
    return createElement('div', null,
      ...['D', 'B'].map(classFilter => createElement('button', {
        key: classFilter, onClick: () => openCollectionFromAnalytics({kind: 'unlocked', classFilter}),
      }, `Open Class ${classFilter}`)),
      router.page === 'My Garage' && createElement(CollectionPage, {
        state, catalog, garage: state.cars, cars: state.cars, classFilter: cls, search,
        onClassFilter: setCls, onSearch: setSearch, ...collectionScopeProps,
      }),
    );
  }
  const first = await mount(t, Workspace);
  const chip = ({el}) => el.querySelector('.collection-scope-chip')?.getAttribute('aria-label');
  const ids = ({el}) => [...el.querySelectorAll('[data-car-id]')].map(n => n.dataset.carId);
  await first.click('Open Class D');
  const classDUrl = location.href;
  assert.equal(chip(first), 'Clear Analytics filter: Class D · Unlocked');
  assert.deepEqual(ids(first), ['one']);
  await first.click('Open Class B');
  assert.equal(chip(first), 'Clear Analytics filter: Class B · Unlocked');
  assert.deepEqual(ids(first), ['two']);
  assert.notEqual(location.href, classDUrl, 'different scopes need distinct history URLs');

  await act(async () => {
    const done = new Promise(resolve => window.addEventListener('popstate', resolve, {once: true}));
    history.back();
    await done;
  });
  assert.equal(location.href, classDUrl);
  assert.equal(location.search, '?workspace=fixture');
  assert.equal(chip(first), 'Clear Analytics filter: Class D · Unlocked');
  assert.deepEqual(ids(first), ['one']);

  const reloaded = await mount(t, Workspace);
  assert.equal(chip(reloaded), 'Clear Analytics filter: Class D · Unlocked');
  assert.deepEqual(ids(reloaded), ['one']);
  await reloaded.click('Clear Analytics filter: Class D · Unlocked');
  assert.equal(location.hash, '');
  assert.equal(chip(reloaded), undefined);
  assert.deepEqual(state, before);
});
