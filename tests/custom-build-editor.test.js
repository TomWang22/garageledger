import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const ID = 'giulia';
const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function schedule() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000 * slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 500});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3, credits: 700});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 900});
  }
  rows.push({metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
  rows.push({metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
  return rows;
}

function reference() {
  const noEpic = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  return {
    car_id: ID,
    release_id: 'asec:test',
    max_stars: 5,
    stock_stats: stats(1000, 180),
    no_eip_stats: stats(2761, 194.365),
    max_stats: stats(2895, 195.11),
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        1: {stats: stats(1500, 184), epic: noEpic},
        2: {stats: stats(1800, 186), epic: noEpic},
        3: {stats: stats(2100, 189), epic: noEpic},
        4: {stats: stats(2386, 191.942), epic: {...noEpic, top_speed: 1}},
        5: {stats: stats(2895, 195.11), epic: {...noEpic, top_speed: 2}},
      },
    },
  };
}

function car({star = 5} = {}) {
  return {
    active: true,
    revision: 3,
    status: 'missing',
    current: null,
    history: [],
    class: 'B',
    maxStars: 5,
    build: 'Unknown',
    evoParts: {},
    raw: {carId: ID, car: 'Alfa Romeo Giulia GTAm', locked: false, star, upgStar: 4, manualRank: 2844},
    parts: {},
  };
}

let server, ConfigurationEditor, CollectionPage;
before(async () => {
  // jsdom has no modal dialog implementation.
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  ({ConfigurationEditor} = await server.ssrLoadModule('/src/ConfigurationEditor.jsx'));
  ({CollectionPage} = await server.ssrLoadModule('/src/CollectionPage.jsx'));
});
after(() => server?.close());

function mount(t, {vehicle = car(), catalog = {[ID]: reference()}, commits = [], closes = [], collection = false} = {}) {
  const state = {schema: 'garageledger-1', cars: [vehicle], imports: [], catalog: {}};
  const before = structuredClone(state);
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {
    act(() => root.unmount());
    el.remove();
  });
  const props = {
    car: vehicle,
    state,
    catalog,
    workspaceId: 'fixture',
    onCommit: (next) => { commits.push(next); return true; },
    onClose: () => closes.push(true),
  };
  act(() => root.render(collection
    ? createElement(CollectionPage, {...props, cars: [vehicle], artworkMode: null})
    : createElement(ConfigurationEditor, props)));
  const dialog = () => document.body.querySelector('dialog.custom-build');
  const find = (selector) => dialog().querySelector(selector);
  const byLabel = (label) => find(`[aria-label="${label}"]`) ??
    [...dialog().querySelectorAll('label')].find((item) => item.firstChild?.nodeValue?.trim() === label)?.control ?? null;
  const button = (name) => [...dialog().querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === name);
  const click = (name) => act(() => button(name).click());
  const select = (label, value) => act(() => {
    const field = byLabel(label);
    field.value = value;
    field.dispatchEvent(new window.Event('change', {bubbles: true}));
  });
  const preset = (kind) => select('Apply build preset', kind);
  const type = (label, value) => act(() => {
    const field = byLabel(label);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new window.Event('input', {bubbles: true}));
  });
  const tick = (label) => act(() => byLabel(label).click());
  return {state, before, el, dialog, find, byLabel, button, click, select, preset, type, tick, commits, closes};
}

const FRESH = 'I confirm these values were freshly observed in-game for this configuration.';
const freshness = (ui) => [...ui.dialog().querySelectorAll('label')].find((l) => l.textContent.includes('freshly observed')).querySelector('input');

test('Custom Build is the primary sheet: presets, tabs and collapsed reference details', (t) => {
  const ui = mount(t);
  assert.equal(ui.find('small').textContent, 'CUSTOM BUILD');
  const presets = [...ui.byLabel('Apply build preset').options].slice(1).map((option) => option.textContent);
  assert.deepEqual(presets, [
    'Stock',
    'Regular upgrades maxed at current stars',
    'Maxed with custom EIPs',
    'Fully upgraded at current stars',
    'Full gold-max',
  ]);
  const tabs = [...ui.find('[aria-label="Vehicle editor"]').querySelectorAll('button')].map((b) => b.textContent);
  assert.deepEqual(tabs, ['Custom Build', 'Advanced configuration', 'Blueprint progression', 'Artwork']);
  assert.equal(ui.find('details.cb-reference').open, false, 'Reference details collapsed by default');
  assert.ok(ui.find('details.cb-reference [aria-label="Calculated candidate (supported only)"]'));
  assert.equal(ui.find('.cb-advanced'), null, 'Advanced grid hidden until disclosed');
  ui.click('Advanced configuration');
  assert.ok(ui.byLabel('Top speed stage'), 'existing 4x4 grid is preserved');
  assert.ok(ui.byLabel('Top speed epic'));
  assert.equal(ui.byLabel('Nitro epic'), null, 'zero-slot cells stay N/A');
  assert.ok(ui.button('Cancel').closest('footer'));
  ui.click('Custom Build');
  assert.equal(ui.find('.cb-advanced'), null);
});

test('attribute rows pair owned-star EIP slots with their own observation, references and gap', (t) => {
  const ui = mount(t, {vehicle: car({star: 4})});
  const rows = [...ui.dialog().querySelectorAll('[data-attribute]')];
  assert.deepEqual(rows.map((row) => row.dataset.attribute), METRICS);
  const [speed, acceleration, handling, nitro] = rows;
  for (const [row, label] of [[speed, 'top speed (mph)'], [acceleration, 'acceleration'], [handling, 'handling'], [nitro, 'nitro']]) {
    assert.ok(row.querySelector(`[aria-label="Observed ${label}"]`));
  }
  assert.ok(speed.querySelector('[aria-label="Top speed EIP count"]'));
  assert.match(speed.textContent, /1 available · missing unknown/);
  assert.match(speed.textContent, /Current-star\s*191\.9/);
  assert.match(speed.textContent, /Gold-max\s*195\.1/);
  assert.match(speed.textContent, /Observed gap\s*—/);
  assert.match(acceleration.textContent, /N\/A · no EIP slots/);
  assert.equal(acceleration.querySelector('[aria-label="Acceleration EIP count"]'), null);
  ui.type('Top speed EIP count', '0');
  assert.match(speed.textContent, /1 available · missing 1/);
  ui.type('Observed top speed (mph)', '190');
  assert.match(speed.textContent, /Observed gap\s*\+1\.9/);
  assert.equal(ui.byLabel('Observed acceleration').value, '');
});

test('estimate is OFF by default, labeled when shown, and never writes into observed fields', (t) => {
  const ui = mount(t);
  const speed = ui.find('[data-attribute="top_speed"]');
  const toggle = [...ui.dialog().querySelectorAll('.cb-reference label')].find((l) => l.textContent.includes('experimental estimate')).querySelector('input');
  assert.equal(toggle.checked, false);
  assert.equal(ui.find('.cb-estimate-note'), null);
  assert.doesNotMatch(speed.textContent, /Estimated per EIP/);
  ui.preset('maxed_custom_eip');
  ui.type('Top speed EIP count', '1');
  act(() => toggle.click());
  assert.match(ui.find('.cb-estimate-note').textContent, /equal-increment assumption/);
  assert.match(speed.textContent, /Estimated per EIP\s*0\.4/);
  assert.match(speed.textContent, /Observed gap\s*—/);
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '');
  const rankRow = ui.find('tr[data-stat="rank"]');
  assert.match(rankRow.textContent, /never estimated/);
  act(() => toggle.click());
  assert.doesNotMatch(speed.textContent, /Estimated per EIP/);
});

test('Collection cards, table, and editor show catalog Class D when Kimera was saved as S', async (t) => {
  const id = 'kimera-evo37';
  const vehicle = car();
  vehicle.raw = {...vehicle.raw, carId: id, car: 'Kimera EVO37'};
  vehicle.class = 'S';
  const ui = mount(t, {vehicle, catalog: {[id]: {...reference(), car_id: id, class: 'D'}}, collection: true});
  await act(async () => {});
  const click = (name) => act(async () => [...ui.el.querySelectorAll('button')].find((button) => button.textContent === name).click());
  assert.ok(ui.el.querySelector('article [aria-label="Class D"]'));
  assert.ok(ui.el.querySelector('button[aria-label="Class D (1)"]'));
  await click('Table');
  assert.ok(ui.el.querySelector('tbody [aria-label="Class D"]'));
  await click('Edit');
  assert.match(ui.find('.cb-subtitle').textContent, /Class D$/);
  assert.equal(vehicle.class, 'S', 'display resolution must not rewrite saved metadata');
});

for (const optedOut of [false, true]) {
  test(`supported candidate write is ${optedOut ? 'opt-outable' : 'on by default'} beside Save`, (t) => {
    const ui = mount(t);
    // Choose a supported exact endpoint directly through the preset control.
    ui.preset('stock');
    assert.equal(ui.find('details.cb-reference').open, false);
    const footer = ui.button('Save parts only').closest('footer');
    const candidate = footer && [...footer.querySelectorAll('label')]
      .find((label) => label.textContent.includes('Also write a fresh candidate'))?.querySelector('input');
    assert.ok(candidate, 'candidate choice must be visible beside Save without expanding Reference details');
    assert.equal(candidate.disabled, false);
    assert.equal(candidate.checked, true);
    if (optedOut) {
      act(() => candidate.click());
      ui.preset('gold_max');
      assert.equal(candidate.checked, false, 'editing the draft does not undo an explicit opt-out');
    }
    ui.click('Save parts only');
    const saved = ui.commits[0]?.cars[0];
    assert.ok(saved);
    assert.equal(saved.quickCandidate?.revision === saved.revision, !optedOut);
  });
}

test('EIP edits are independent of observed performance; unknown stays distinct from zero', (t) => {
  const ui = mount(t);
  assert.equal(ui.byLabel('Observed rank').value, '2844', 'manualRank prefill');
  assert.match(ui.find('.cb-source').textContent, /Import rank \(manualRank\)/);
  ui.preset('maxed_custom_eip');
  // Unknown EIP: chips are unknown, not installed or missing.
  assert.equal(ui.byLabel('Top speed EIP count').value, '');
  assert.equal(ui.byLabel('Top speed EIP slot 1: unknown').dataset.status, 'unknown');
  ui.type('Observed top speed (mph)', '193.5');
  ui.type('Top speed EIP count', '1');
  assert.equal(ui.byLabel('Top speed EIP slot 1: installed').dataset.status, 'installed');
  assert.equal(ui.byLabel('Top speed EIP slot 2: missing').dataset.status, 'missing');
  assert.match(ui.find('.cb-eip-total').textContent, /Total installed 1 \/ 2 available · missing 1/);
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '193.5');
  assert.equal(ui.byLabel('Observed rank').value, '2844');
  assert.equal(ui.find('[data-attribute="acceleration"]').dataset.state, 'na');
  ui.type('Top speed EIP count', '0');
  assert.match(ui.find('.cb-eip-total').textContent, /missing 2/, 'explicit zero is known, not unknown');
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '193.5');
});

test('changing the selected profile keeps recorded parts', (t) => {
  const ui = mount(t);
  ui.preset('maxed_custom_eip');
  ui.type('Top speed EIP count', '2');
  ui.click('Advanced configuration');
  const stage = ui.byLabel('Top speed stage').value;
  assert.equal(stage, '5');
  ui.select('Selected reference profile', '2');
  assert.equal(ui.byLabel('Selected reference profile').value, '2');
  assert.equal(ui.byLabel('Top speed stage').value, '5');
  assert.equal(ui.byLabel('Top speed EIP count').value, '2');
});

test('parts + stats requires the freshness attestation and saves a draft observation', (t) => {
  const commits = [];
  const ui = mount(t, {commits});
  ui.preset('maxed_custom_eip');
  ui.type('Top speed EIP count', '1');
  ui.type('Observed rank', '3000');
  ui.type('Observed top speed (mph)', '193.5');
  const both = ui.button('Save parts + confirmed stats');
  assert.equal(both.disabled, true, 'needs freshness confirmation');
  act(() => freshness(ui).click());
  assert.equal(both.disabled, false);
  ui.click('Save parts + confirmed stats');
  assert.equal(commits.length, 1);
  const saved = commits[0].cars[0];
  assert.equal(saved.status, 'draft');
  assert.notEqual(saved.status, 'verified');
  assert.equal(saved.current.rank, 3000);
  assert.equal(saved.current.top_speed_mph, 193.5);
  assert.equal(saved.parts.top_speed.epic, 1);
  assert.equal(saved.raw.manualRank, 2844, 'import rank preserved');
  assert.ok(FRESH.includes('freshly observed'));
});

test('parts only saves parts, preserves manualRank, and does not write observation numbers', (t) => {
  const commits = [];
  const vehicle = car();
  vehicle.status = 'verified';
  vehicle.current = {rank: 2900, top_speed_mph: 194, acceleration: 50, handling: 40, nitro: 30};
  const ui = mount(t, {commits, vehicle});
  assert.equal(ui.byLabel('Observed rank').value, '2900', 'current observation prefill');
  ui.preset('maxed_custom_eip');
  assert.match(ui.find('footer .cb-stale').textContent, /Reconfirm/);
  assert.match(ui.find('footer .cb-stale').textContent, /saving parts only.*stale/i);
  ui.type('Top speed EIP count', '2');
  ui.type('Observed rank', '1');
  ui.click('Save parts only');
  assert.equal(commits.length, 1);
  const saved = commits[0].cars[0];
  assert.equal(saved.status, 'stale');
  assert.equal(saved.current.rank, 2900, 'observation numbers untouched');
  assert.equal(saved.raw.manualRank, 2844);
  assert.equal(saved.revision, 4);
});

test('cancel and close never mutate or commit', (t) => {
  const commits = [];
  const closes = [];
  const ui = mount(t, {commits, closes});
  ui.preset('maxed_custom_eip');
  ui.type('Top speed EIP count', '1');
  ui.type('Observed rank', '3000');
  ui.click('Cancel');
  assert.equal(commits.length, 0);
  assert.equal(closes.length, 1);
  assert.deepEqual(ui.state, ui.before);
});

test('cost panel keeps current-star and gold-max targets separate and unknown stays unknown', (t) => {
  const ui = mount(t);
  const panel = ui.find('[aria-label="Cost targets"]');
  assert.match(panel.textContent, /Finish current owned stars/);
  assert.match(panel.textContent, /Reach full gold-max/);
  assert.equal(panel.querySelector('details').open, false);
  assert.match(panel.querySelector('details').textContent, /Future slots/);
  for (const summary of panel.querySelectorAll('dl dd')) {
    assert.equal(summary.textContent, 'unknown credits · Imports remaining: unknown');
  }
});

test('collapsed gold-max costs include imports gated by future stars', (t) => {
  const ui = mount(t, {vehicle: car({star: 2})});
  ui.preset('fully_upgraded_current');
  const panel = ui.find('[aria-label="Cost targets"]');
  const [current, gold] = panel.querySelectorAll('dl dd');
  assert.equal(panel.querySelector('details').open, false);
  assert.equal(gold.textContent, '61,800 credits · Imports remaining: 4 common · 0 rare · 2 epic');
  assert.equal(current.textContent, '0 credits · Imports remaining: 0 common · 0 rare · 0 epic');

  ui.preset('stock');
  assert.equal(current.textContent, '17,600 credits · Imports remaining: 4 common · 4 rare · 0 epic');
  assert.equal(gold.textContent, '79,400 credits · Imports remaining: 8 common · 4 rare · 2 epic');
});
