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

function car({star = 5, upgStar = Math.min(star, 4), locked = false, performance_source = undefined} = {}) {
  const raw = {carId: ID, car: 'Alfa Romeo Giulia GTAm', locked, star, manualRank: 2844};
  // null clears historical upgStar so progressive disclosure can require an explicit package pick.
  if (upgStar !== null) raw.upgStar = upgStar;
  if (performance_source != null) raw.performance_source = performance_source;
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
    raw,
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

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

/**
 * performanceSource fixture:
 * - 'calculated' | 'imported' | 'manual': seed a saved preference on the vehicle when
 *   none exists, so the editor restores it (explicit fixture, not a silent UI default).
 * - 'unset': leave the first-open chooser (no chip selected; no saved preference).
 * Tests that exercise draft chooser→Save must pass performanceSource:'unset' and call chooseSource.
 */
function mount(t, {
  vehicle = car(),
  catalog = {[ID]: reference()},
  commits = [],
  closes = [],
  collection = false,
  prefStorage = memoryStorage(),
  workspaceId = 'fixture',
  performanceSource = 'calculated',
  onPersistDurable = null,
  /** When true, re-render with the last committed car so the editor sees applied WC. */
  syncCarAfterCommit = false,
} = {}) {
  if (
    performanceSource !== 'unset'
    && (performanceSource === 'calculated' || performanceSource === 'imported' || performanceSource === 'manual')
    && vehicle.raw?.performance_source == null
  ) {
    vehicle = {...vehicle, raw: {...vehicle.raw, performance_source: performanceSource}};
  }
  const state = {schema: 'garageledger-1', cars: [vehicle], imports: [], catalog: {}};
  const before = structuredClone(state);
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {
    act(() => root.unmount());
    el.remove();
  });
  let liveCar = vehicle;
  let liveState = state;
  const render = () => {
    const props = {
      car: liveCar,
      state: liveState,
      catalog,
      workspaceId,
      prefStorage,
      onCommit: (next) => {
        commits.push(next);
        if (syncCarAfterCommit) {
          liveState = next;
          liveCar = next.cars.find((row) => row.raw.carId === ID) || liveCar;
          render();
        }
        return true;
      },
      onClose: () => closes.push(true),
      ...(onPersistDurable ? {onPersistDurable} : {}),
    };
    root.render(collection
      ? createElement(CollectionPage, {...props, cars: [liveCar], artworkMode: null, storage: prefStorage})
      : createElement(ConfigurationEditor, props));
  };
  act(() => render());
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
  const statusOptions = () => [...(find('[aria-label="Installed package options"]')?.querySelectorAll('button') ?? [])];
  const status = (label) => {
    act(() => {
      const chip = statusOptions().find((b) => b.textContent === label);
      assert.ok(chip, `missing package option: ${label}`);
      chip.click();
    });
    // Stock / N★ packages require a second act so the fill confirm row mounts.
    act(() => {
      const fill = [...(find('[aria-label="Confirm package fill"]')?.querySelectorAll('button') ?? [])]
        .find((b) => b.textContent === 'Fill compatible counts');
      fill?.click();
    });
  };
  const type = (label, value) => act(() => {
    const field = byLabel(label);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new window.Event('input', {bubbles: true}));
  });
  const chooseSource = (mode) => {
    const group = find('[aria-label="Performance source mode"]');
    const chip = [...group.querySelectorAll('button')].find((b) => b.textContent === ({
      calculated: 'Calculated',
      imported: 'Imported',
      manual: 'Manual',
    }[mode]));
    act(() => chip.click());
  };
  return {
    state, before, el, dialog, find, byLabel, button, click, select, statusOptions, status, type,
    chooseSource, commits, closes,
  };
}

const ownedStars = (ui) => ui.find('[aria-label="Owned stars"] output').textContent;
const installedMax = (ui, attribute) => ui.find(`li[data-attribute="${attribute}"] .cb-installed-max`).textContent;
const recordBox = (ui) => [...ui.find('.cb-confirm').querySelectorAll('label')]
  .find((label) => label.textContent.includes('freshly observed'))?.querySelector('input');

test('primary Custom Build follows the source-first hierarchy after an explicit Calculated choice', (t) => {
  // No historical upgStar — package must be chosen before preview/cost unlock.
  const ui = mount(t, {vehicle: car({star: 4, upgStar: null}), performanceSource: 'unset'});
  assert.equal(ui.find('small').textContent, 'CUSTOM BUILD');
  let primary = ui.find('.cb-primary');
  const source = primary.querySelector('[aria-label="Performance source"]');
  assert.ok(source);
  assert.match(source.textContent, /How should performance be shown/);
  assert.equal(primary.querySelector('[aria-label="Owned stars"]') == null, true, 'stars wait for a performance source');
  assert.equal(primary.querySelector('[aria-label="Build summary"]') == null, true, 'Calculated panels wait for an explicit choice');
  assert.equal(primary.querySelector('[aria-label="Attribute calculator"]') == null, true);
  assert.ok(primary.querySelector('[aria-label="Next steps"]'), 'next-steps hint while source unset');

  ui.chooseSource('calculated');
  primary = ui.find('.cb-primary');
  const stars = primary.querySelector('[aria-label="Owned stars"]');
  assert.ok(stars, 'Owned stars unlock after source');
  assert.ok(
    primary.querySelector('[aria-label="Performance source"]').compareDocumentPosition(stars)
      & window.Node.DOCUMENT_POSITION_FOLLOWING,
    'Performance source above Owned stars',
  );
  assert.ok(primary.querySelector('[aria-label="Installed upgrade package"]'), 'Installed package unlocks after source');
  assert.equal(primary.querySelector('[aria-label="Build summary"]') == null, true, 'preview waits for installed package');
  assert.equal(primary.querySelector('[aria-label="Attribute calculator"]') == null, true, 'components wait for installed package');
  assert.equal(primary.querySelector('[aria-label="Cost targets"]') == null, true, 'cost waits for installed package');
  assert.ok(primary.querySelector('[aria-label="Next steps"]'), 'next-steps hint while package unset');

  ui.status('Custom');
  primary = ui.find('.cb-primary');
  const sections = [
    'Performance source',
    'Owned stars',
    'Installed upgrade package',
    'Build summary',
    'Attribute calculator',
    'Cost targets',
  ].map((label) => [label, primary.querySelector(`[aria-label="${label}"]`)]);
  for (const [label, node] of sections) assert.ok(node, `${label} section present`);
  for (let i = 1; i < sections.length; i++) {
    const [prev, node] = [sections[i - 1][1], sections[i][1]];
    assert.ok(prev.compareDocumentPosition(node) & window.Node.DOCUMENT_POSITION_FOLLOWING, `${sections[i][0]} after ${sections[i - 1][0]}`);
  }
  assert.equal(primary.querySelector('[aria-label="Epic imports"]') == null, true, 'EIP rows live in the attribute calculator in Calculated mode');
  assert.equal(primary.querySelector('[aria-label="Build performance"]') == null, true);
  assert.equal(primary.querySelector('[aria-label="Performance observations"]') == null, true, 'observations live in Advanced only');
  assert.doesNotMatch(primary.textContent, /candidate/i);
  assert.doesNotMatch(primary.textContent, /reference profile/i);
  assert.equal(ui.byLabel('Selected reference profile') == null, true, 'reference profile lives in Advanced only');

  const footer = ui.find('footer');
  assert.doesNotMatch(footer.textContent, /candidate/i);
  assert.deepEqual([...footer.querySelectorAll('button')].map((b) => b.textContent), ['Cancel', 'Apply to working garage']);

  const tabs = [...ui.find('[aria-label="Vehicle editor"]').querySelectorAll('button')].map((b) => b.textContent);
  assert.deepEqual(tabs, ['Custom Build', 'Advanced configuration', 'Blueprint progression', 'Artwork']);
  ui.click('Advanced configuration');
  const advanced = ui.find('.cb-advanced');
  const observations = advanced.querySelector('details[aria-label="Performance observations"]');
  assert.ok(observations, 'observations section is under Advanced');
  assert.equal(observations.open, false, 'observations collapsed by default');
  assert.ok(ui.byLabel('Selected reference profile'));
  assert.ok([...advanced.querySelectorAll('label')].some((label) => label.textContent.includes('Also write a fresh candidate')));
  assert.ok(advanced.querySelector('[aria-label="Calculated candidate (supported only)"]'));
  assert.ok(ui.byLabel('Top speed stage'), 'existing 4x4 grid is preserved');
  assert.ok(ui.byLabel('Top speed epic'));
  assert.equal(ui.byLabel('Nitro epic') == null, true, 'zero-slot cells stay N/A');
  ui.click('Custom Build');
  assert.equal(ui.find('.cb-advanced') == null, true);
});

test('first-open chooser stays unset until Save; Cancel does not migrate to Calculated', (t) => {
  const commits = [];
  const closes = [];
  const ui = mount(t, {vehicle: car({star: 4}), commits, closes, performanceSource: 'unset'});
  const group = ui.find('[aria-label="Performance source mode"]');
  assert.ok([...group.querySelectorAll('button')].every((b) => b.getAttribute('aria-checked') === 'false'));
  ui.chooseSource('imported');
  assert.equal([...group.querySelectorAll('button')].find((b) => b.textContent === 'Imported').getAttribute('aria-checked'), 'true');
  ui.click('Cancel');
  assert.equal(commits.length, 0);
  assert.equal(closes.length, 1);
  assert.deepEqual(ui.state, ui.before, 'Cancel must leave live state untouched');
  assert.equal(ui.state.cars[0].raw.performance_source, undefined, 'no silent Calculated migration');
});

test('saved performance source is restored on reopen', (t) => {
  const ui = mount(t, {
    vehicle: car({star: 4, performance_source: 'imported'}),
    performanceSource: 'unset',
  });
  const group = ui.find('[aria-label="Performance source mode"]');
  assert.equal([...group.querySelectorAll('button')].find((b) => b.textContent === 'Imported').getAttribute('aria-checked'), 'true');
  assert.equal([...group.querySelectorAll('button')].find((b) => b.textContent === 'Calculated').getAttribute('aria-checked'), 'false');
  assert.match(ui.find('[aria-label="Imported performance"]').textContent, /Imported/);
});

const statusLabels = (ui) => ui.statusOptions().map((b) => b.textContent);

test('installed package consolidates stock, star packages, and maxed options at max stars', (t) => {
  const atMax = mount(t, {vehicle: car({star: 5})});
  assert.deepEqual(statusLabels(atMax), [
    'Stock', '1★ package', '2★ package', '3★ package', '4★ package', '5★ package',
    'Maxed without EIPs', 'Maxed with custom EIPs', 'Custom',
  ]);
});

test('installed package lists owned-star packages below max without a separate gold-max chip', (t) => {
  const below = mount(t, {vehicle: car({star: 4})});
  assert.deepEqual(statusLabels(below), [
    'Stock', '1★ package', '2★ package', '3★ package', '4★ package',
    'Maxed without EIPs', 'Maxed with custom EIPs', 'Custom',
  ]);
  assert.equal(below.statusOptions().some((b) => /gold-max/i.test(b.textContent)), false);
});

test('owned stars stepper is a draft: bounds, retargeted caps, nothing saved', (t) => {
  const commits = [];
  const ui = mount(t, {vehicle: car({star: 4, upgStar: null}), commits});
  assert.equal(ownedStars(ui), '4★ / 5★');
  // Unknown package: calculator stays locked until an installed package is chosen.
  assert.equal(ui.find('[aria-label="Attribute calculator"]') == null, true);
  ui.status('Maxed with custom EIPs');
  assert.equal(installedMax(ui, 'top_speed'), '0/1');
  ui.click('Increase owned stars');
  assert.equal(ownedStars(ui), '5★ / 5★');
  assert.equal(ui.button('Increase owned stars').disabled, true);
  assert.match(ui.find('[aria-label="Owned stars"]').textContent, /Saved 4★/);
  assert.equal(installedMax(ui, 'top_speed'), '0/2', 'EIP caps follow the draft stars');
  assert.ok(ui.statusOptions().some((b) => b.textContent === '5★ package'), 'star packages follow the draft stars');
  assert.match(ui.find('[aria-label="Build summary"]').textContent, /Planning estimates/);
  assert.match(ui.find('[aria-label="Attribute calculator"]').textContent, /5★ owned/);
  for (let i = 0; i < 4; i++) ui.click('Decrease owned stars');
  assert.equal(ownedStars(ui), '1★ / 5★');
  assert.equal(ui.button('Decrease owned stars').disabled, true);
  assert.equal(commits.length, 0);
  assert.deepEqual(ui.state, ui.before);
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Selected reference profile').value, '4', 'stars never rewrite the reference profile');
});

test('reducing owned stars keeps parts, lists conflicts, and blocks save until resolved', (t) => {
  const commits = [];
  const ui = mount(t, {vehicle: car({star: 4}), commits});
  ui.status('4★ package');
  assert.equal(installedMax(ui, 'top_speed'), '1/1');
  ui.click('Decrease owned stars');
  const conflicts = ui.find('.cb-conflicts');
  assert.ok(conflicts, 'conflicts are shown');
  assert.match(conflicts.textContent, /Top speed stage: 4 recorded · 3 max/);
  assert.match(conflicts.textContent, /Top speed epic: 1 recorded · 0 max/);
  assert.match(conflicts.textContent, /Reference profile 4★ is above 3★ owned/);
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Top speed stage').value, '4', 'parts are not silently discarded');
  ui.click('Custom Build');
  ui.click('Apply to working garage');
  assert.match(ui.find('footer [role="alert"]').textContent, /Resolve the 3★ conflicts/);
  assert.equal(ui.find('.cb-confirm') == null, true);
  assert.equal(commits.length, 0);

  ui.click('Fit parts to 3★ caps');
  assert.equal(ui.find('.cb-conflicts') == null, true);
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Top speed stage').value, '3');
  assert.equal(ui.byLabel('Selected reference profile').value, '3');
  ui.click('Custom Build');
  ui.click('Apply to working garage');
  assert.match(ui.find('.cb-confirm').textContent, /Owned stars: 4★ → 3★/);
  ui.click('Confirm apply');
  const saved = commits[0].cars[0];
  assert.equal(saved.raw.star, 3);
  assert.equal(saved.parts.top_speed.stage, 3);
  assert.equal(saved.parts.top_speed.epic, 0);
  assert.equal(saved.revision, 4);
});

test('EIP rows show installed/max, ± steppers, missing, and N/A for zero slots', (t) => {
  const ui = mount(t, {vehicle: car({star: 4})});
  const speed = ui.find('li[data-attribute="top_speed"]');
  assert.equal(installedMax(ui, 'top_speed'), 'unknown/1');
  assert.match(speed.textContent, /missing unknown/);
  assert.equal(ui.button('Decrease Top speed EIPs').disabled, true, 'unknown cannot be decremented into a number');
  ui.click('Increase Top speed EIPs');
  assert.equal(installedMax(ui, 'top_speed'), '1/1');
  assert.equal(ui.button('Increase Top speed EIPs').disabled, true);
  ui.click('Decrease Top speed EIPs');
  assert.equal(installedMax(ui, 'top_speed'), '0/1');
  assert.match(speed.textContent, /missing 1/);
  const acceleration = ui.find('li[data-attribute="acceleration"]');
  assert.equal(installedMax(ui, 'acceleration'), 'N/A');
  assert.match(acceleration.textContent, /N\/A · no EIP slots/);
  assert.equal(ui.button('Increase Acceleration EIPs'), undefined);
  assert.equal(acceleration.querySelector('[aria-label="Acceleration EIP count"]') == null, true);
});

test('attribute calculator shows configured/target cells; estimates default ON', (t) => {
  const ui = mount(t, {vehicle: car({star: 4})});
  const summary = ui.find('[aria-label="Build summary"]');
  const calc = ui.find('[aria-label="Attribute calculator"]');
  const toggle = [...summary.querySelectorAll('label')].find((l) => /Planning estimates/i.test(l.textContent)).querySelector('input');
  assert.equal(toggle.checked, true, 'estimate on by default when unset');
  assert.match(summary.textContent, /≈ values are planning estimates/);
  const speed = calc.querySelector('li[data-attribute="top_speed"]');
  assert.match(speed.querySelector('[data-field="build"]').textContent, /Unknown/);
  assert.match(speed.querySelector('[data-field="target"]').textContent, /191\.9/);
  assert.match(calc.querySelector('li[data-attribute="acceleration"]').textContent, /N\/A/);
});

test('estimate preference defaults ON, persists false, and never writes into observed fields', (t) => {
  const prefStorage = memoryStorage();
  const ui = mount(t, {prefStorage, workspaceId: 'ws-a'});
  const summary = ui.find('[aria-label="Build summary"]');
  const calc = ui.find('[aria-label="Attribute calculator"]');
  const toggle = [...summary.querySelectorAll('label')].find((l) => /Planning estimates/i.test(l.textContent)).querySelector('input');
  assert.equal(toggle.checked, true);
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  const speed = calc.querySelector('li[data-attribute="top_speed"]');
  assert.match(speed.querySelector('[data-field="build"]').textContent, /194\.7/);
  assert.match(speed.querySelector('[data-field="build"]').textContent, /Estimated/);
  assert.doesNotMatch(speed.querySelector('[data-field="build"]').textContent, /≈/);
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '');
  ui.click('Custom Build');
  act(() => toggle.click());
  assert.equal(toggle.checked, false);
  assert.equal(prefStorage.getItem('garageledger.ui.customBuildEstimates.v1:ws-a'), 'false');
  assert.match(summary.textContent, /published endpoints only/i);
  assert.match(speed.querySelector('[data-field="build"]').textContent, /Unknown/);
});

test('performance observations pair each observed field with endpoint gaps', (t) => {
  const ui = mount(t, {vehicle: car({star: 4})});
  ui.click('Advanced configuration');
  const observations = ui.find('[aria-label="Performance observations"]');
  assert.match(observations.querySelector('.cb-source').textContent, /Import rank \(manualRank\)/);
  assert.equal(ui.byLabel('Observed rank').value, '2844');
  const speed = observations.querySelector('[data-observe="top_speed"]');
  assert.ok(speed.querySelector('[aria-label="Observed top speed (mph)"]'));
  assert.match(speed.textContent, /Gap to 4★ endpoint\s*—/);
  ui.type('Observed top speed (mph)', '190');
  assert.match(speed.textContent, /Gap to 4★ endpoint\s*\+1\.9/);
  assert.match(speed.textContent, /Gap to gold-max\s*\+5\.1/);
  assert.equal(ui.byLabel('Observed acceleration').value, '');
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

test('Apply to working garage with no changes does not mutate or open a confirmation', (t) => {
  const commits = [];
  // Restored explicit selection — draft matches saved; nothing else edited.
  const ui = mount(t, {
    commits,
    vehicle: car({performance_source: 'calculated'}),
    performanceSource: 'unset',
  });
  ui.click('Apply to working garage');
  assert.match(ui.find('footer [role="alert"]').textContent, /Nothing changed/);
  assert.equal(ui.find('.cb-confirm') == null, true);
  assert.equal(commits.length, 0);
  assert.deepEqual(ui.state, ui.before);
});

test('choosing a source then Save persists performance_source', (t) => {
  const commits = [];
  const ui = mount(t, {commits, vehicle: car({star: 4}), performanceSource: 'unset'});
  ui.chooseSource('calculated');
  ui.click('Apply to working garage');
  const confirm = ui.find('.cb-confirm');
  assert.ok(confirm, 'explicit source choice must open save confirmation');
  assert.match(confirm.textContent, /Performance source: save Calculated/);
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].cars[0].raw.performance_source, 'calculated');
});

/**
 * Acceptance matrix for performance-source Save (canConfirm / sourceSelectionChanged).
 * Changing the source alone is a valid configuration change. Dedicated unset fixtures
 * keep first-open chooser coverage; seeded preferences cover restore/revert rows.
 */
test('acceptance: Unset → Calculated enables Confirm apply', (t) => {
  const commits = [];
  const ui = mount(t, {commits, vehicle: car({star: 4}), performanceSource: 'unset'});
  assert.ok([...ui.find('[aria-label="Performance source mode"]').querySelectorAll('button')]
    .every((b) => b.getAttribute('aria-checked') === 'false'));
  ui.chooseSource('calculated');
  ui.click('Apply to working garage');
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  assert.equal(commits[0].cars[0].raw.performance_source, 'calculated');
});

test('acceptance: Unset → Imported enables Confirm apply', (t) => {
  const commits = [];
  const ui = mount(t, {commits, vehicle: car({star: 4}), performanceSource: 'unset'});
  ui.chooseSource('imported');
  ui.click('Apply to working garage');
  assert.ok(ui.find('.cb-confirm'));
  assert.match(ui.find('.cb-confirm').textContent, /Performance source: save Imported/);
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  assert.equal(commits[0].cars[0].raw.performance_source, 'imported');
});

test('acceptance: Calculated → Manual enables Confirm apply', (t) => {
  const commits = [];
  const ui = mount(t, {
    commits,
    vehicle: car({star: 4, performance_source: 'calculated'}),
    performanceSource: 'unset',
  });
  ui.chooseSource('manual');
  ui.click('Apply to working garage');
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  assert.equal(commits[0].cars[0].raw.performance_source, 'manual');
});

test('acceptance: Imported → Calculated enables Confirm apply', (t) => {
  const commits = [];
  const ui = mount(t, {
    commits,
    vehicle: car({star: 4, performance_source: 'imported'}),
    performanceSource: 'unset',
  });
  ui.chooseSource('calculated');
  ui.click('Apply to working garage');
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  assert.equal(commits[0].cars[0].raw.performance_source, 'calculated');
});

test('acceptance: change source then revert disables Save (Nothing changed)', (t) => {
  const commits = [];
  const ui = mount(t, {
    commits,
    vehicle: car({star: 4, performance_source: 'calculated'}),
    performanceSource: 'unset',
  });
  ui.chooseSource('imported');
  ui.chooseSource('calculated');
  ui.click('Apply to working garage');
  assert.match(ui.find('footer [role="alert"]').textContent, /Nothing changed/);
  assert.equal(ui.find('.cb-confirm') == null, true);
  assert.equal(commits.length, 0);
});

test('acceptance: change source then Cancel preserves previous selection', (t) => {
  const commits = [];
  const closes = [];
  const ui = mount(t, {
    commits,
    closes,
    vehicle: car({star: 4, performance_source: 'imported'}),
    performanceSource: 'unset',
  });
  ui.chooseSource('calculated');
  ui.click('Cancel');
  assert.equal(commits.length, 0);
  assert.equal(closes.length, 1);
  assert.deepEqual(ui.state, ui.before);
  assert.equal(ui.state.cars[0].raw.performance_source, 'imported');
});

test('acceptance: saved source restores after commit reopen', (t) => {
  const commits = [];
  const ui = mount(t, {commits, vehicle: car({star: 4}), performanceSource: 'unset'});
  ui.chooseSource('imported');
  ui.click('Apply to working garage');
  ui.click('Confirm apply');
  const saved = commits[0].cars[0];
  assert.equal(saved.raw.performance_source, 'imported');
  const again = mount(t, {vehicle: saved, performanceSource: 'unset'});
  const group = again.find('[aria-label="Performance source mode"]');
  assert.equal([...group.querySelectorAll('button')].find((b) => b.textContent === 'Imported').getAttribute('aria-checked'), 'true');
  assert.equal([...group.querySelectorAll('button')].find((b) => b.textContent === 'Calculated').getAttribute('aria-checked'), 'false');
});

test('source-only Manual selection keeps prior manual_performance revision stamp', (t) => {
  const commits = [];
  const vehicle = car({star: 4, performance_source: 'calculated'});
  // car() only accepts known fields — seed the channel on raw directly.
  vehicle.raw.manual_performance = {
    rank: 2500,
    top_speed_mph: 190,
    acceleration: null,
    handling: null,
    nitro: null,
    source: 'user_entered',
    updated_at: '2026-01-01T00:00:00.000Z',
    configuration_revision: 1,
  };
  const prior = structuredClone(vehicle.raw.manual_performance);
  const ui = mount(t, {commits, vehicle, performanceSource: 'unset'});
  ui.chooseSource('manual');
  ui.click('Apply to working garage');
  ui.click('Confirm apply');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].cars[0].raw.performance_source, 'manual');
  assert.deepEqual(commits[0].cars[0].raw.manual_performance, prior);
  assert.equal(commits[0].cars[0].revision, 3, 'source-only save must not bump configuration revision');
});

test('source-only preference Save does not invent a fresh Collection candidate', (t) => {
  const commits = [];
  const vehicle = car({star: 4, performance_source: 'calculated'});
  vehicle.status = 'verified';
  vehicle.current = {rank: 2844, top_speed_mph: 194, acceleration: 50, handling: 40, nitro: 30};
  vehicle.quickCandidate = {revision: 1, release: 'old', stats: {rank: 1}, marker: 'keep'};
  const priorCandidate = structuredClone(vehicle.quickCandidate);
  const priorCurrent = structuredClone(vehicle.current);
  const ui = mount(t, {commits, vehicle, performanceSource: 'unset'});
  ui.chooseSource('imported');
  ui.click('Advanced configuration');
  const candidate = [...ui.find('.cb-advanced').querySelectorAll('label')]
    .find((label) => label.textContent.includes('Also write a fresh candidate'))?.querySelector('input');
  assert.ok(candidate);
  assert.equal(candidate.checked, true, 'checkbox may stay on; source-only save must still skip write');
  ui.click('Apply to working garage');
  ui.click('Confirm apply');
  assert.equal(commits.length, 1);
  const saved = commits[0].cars[0];
  assert.equal(saved.raw.performance_source, 'imported');
  assert.deepEqual(saved.quickCandidate, priorCandidate);
  assert.equal(saved.status, 'verified', 'source-only must not stale matched observations');
  assert.deepEqual(saved.current, priorCurrent);
  assert.equal(saved.raw.manualRank, 2844);
  assert.equal(saved.revision, 3);
});

test('confirmation summarizes stars, EIP and part changes; confirming saves parts only', (t) => {
  const commits = [];
  const ui = mount(t, {vehicle: car({star: 4}), commits});
  ui.click('Increase owned stars');
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  ui.click('Apply to working garage');
  const confirm = ui.find('.cb-confirm');
  assert.ok(confirm);
  assert.match(confirm.textContent, /Owned stars: 4★ → 5★/);
  assert.match(confirm.textContent, /Top speed EIPs: unknown → 1\/2/);
  assert.match(confirm.textContent, /12 regular upgrade fields/);
  assert.doesNotMatch(confirm.textContent, /Acceleration EIPs/, 'zero-slot EIPs are not listed as changes');
  assert.match(confirm.textContent, /observation attestation is not part of ordinary save/i);
  assert.match(confirm.textContent, /working garage only/i);
  assert.match(confirm.textContent, /Save changes for a durable PostgreSQL write/);
  assert.doesNotMatch(confirm.textContent, /candidate/i);
  assert.equal(recordBox(ui), undefined, 'ordinary confirm has no observation attestation checkbox');
  assert.equal(commits.length, 0, 'opening the confirmation writes nothing');
  ui.click('Confirm apply');
  assert.equal(commits.length, 1);
  const saved = commits[0].cars[0];
  assert.equal(saved.raw.star, 5);
  assert.equal(saved.raw.upgStar, 5);
  assert.equal(saved.revision, 4);
  assert.equal(saved.parts.top_speed.epic, 1);
  assert.equal(saved.current, null, 'no observation was invented');
  assert.equal(saved.raw.manualRank, 2844);
});

test('Back and Cancel from the confirmation are mutation-free; editing closes it', (t) => {
  const commits = [];
  const closes = [];
  const ui = mount(t, {commits, closes});
  ui.status('Maxed with custom EIPs');
  ui.click('Apply to working garage');
  ui.click('Back to editing');
  assert.equal(ui.find('.cb-confirm') == null, true);
  ui.click('Apply to working garage');
  // Maxed-with-custom-EIP init already zeros unrecorded slots; change to 1 so the draft edits.
  ui.type('Top speed EIP count', '1');
  assert.equal(ui.find('.cb-confirm') == null, true, 'draft edits invalidate an open confirmation');
  ui.click('Apply to working garage');
  ui.click('Cancel');
  assert.equal(commits.length, 0);
  assert.equal(closes.length, 1);
  assert.deepEqual(ui.state, ui.before);
});

test('observations are recorded only from Advanced with explicit freshness confirmation', (t) => {
  const commits = [];
  const ui = mount(t, {commits});
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  ui.click('Advanced configuration');
  ui.type('Observed rank', '3000');
  ui.type('Observed top speed (mph)', '193.5');
  ui.click('Apply to working garage');
  const confirm = ui.find('.cb-confirm');
  assert.match(confirm.textContent, /edited observed values will not be saved/i);
  act(() => recordBox(ui).click());
  assert.match(confirm.textContent, /Observations will be recorded as an operator draft/);
  ui.click('Confirm apply');
  const saved = commits[0].cars[0];
  assert.equal(saved.status, 'draft');
  assert.equal(saved.current.rank, 3000);
  assert.equal(saved.current.top_speed_mph, 193.5);
  assert.equal(saved.parts.top_speed.epic, 1);
  assert.equal(saved.raw.manualRank, 2844, 'import rank preserved');
});

test('an observation-only edit needs Advanced attestation before anything saves', (t) => {
  const commits = [];
  const ui = mount(t, {commits});
  ui.click('Advanced configuration');
  ui.type('Observed rank', '3100');
  ui.click('Apply to working garage');
  assert.match(ui.find('.cb-confirm').textContent, /No configuration changes/);
  assert.equal(ui.button('Confirm apply').disabled, true);
  act(() => recordBox(ui).click());
  assert.equal(ui.button('Confirm apply').disabled, false);
  ui.click('Confirm apply');
  const saved = commits[0].cars[0];
  assert.equal(saved.current.rank, 3100);
  assert.equal(saved.status, 'draft');
  assert.equal(saved.revision, 3, 'unchanged configuration does not bump the revision');
});

test('saving parts without observations stales the saved observation and keeps its numbers', (t) => {
  const commits = [];
  const vehicle = car();
  vehicle.status = 'verified';
  vehicle.current = {rank: 2900, top_speed_mph: 194, acceleration: 50, handling: 40, nitro: 30};
  const ui = mount(t, {commits, vehicle});
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Observed rank').value, '2900', 'current observation prefill');
  ui.click('Custom Build');
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '2');
  ui.click('Advanced configuration');
  ui.type('Observed rank', '1');
  ui.click('Custom Build');
  ui.click('Apply to working garage');
  assert.match(ui.find('.cb-confirm').textContent, /Existing observations are kept and marked stale/i);
  ui.click('Confirm apply');
  const saved = commits[0].cars[0];
  assert.equal(saved.status, 'stale');
  assert.equal(saved.current.rank, 2900, 'observation numbers untouched');
  assert.equal(saved.raw.manualRank, 2844);
  assert.equal(saved.revision, 4);
});

for (const optedOut of [false, true]) {
  test(`supported candidate write is ${optedOut ? 'opt-outable' : 'on by default'} from Advanced`, (t) => {
    const ui = mount(t);
    ui.status('Stock');
    ui.click('Advanced configuration');
    const candidate = [...ui.find('.cb-advanced').querySelectorAll('label')]
      .find((label) => label.textContent.includes('Also write a fresh candidate'))?.querySelector('input');
    assert.ok(candidate);
    assert.equal(candidate.disabled, false);
    assert.equal(candidate.checked, true);
    if (optedOut) {
      act(() => candidate.click());
      ui.click('Custom Build');
      ui.status('5★ package');
      ui.click('Advanced configuration');
      const again = [...ui.find('.cb-advanced').querySelectorAll('label')]
        .find((label) => label.textContent.includes('Also write a fresh candidate')).querySelector('input');
      assert.equal(again.checked, false, 'editing the draft does not undo an explicit opt-out');
    }
    ui.click('Apply to working garage');
    ui.click('Confirm apply');
    const saved = ui.commits[0]?.cars[0];
    assert.ok(saved);
    assert.equal(saved.quickCandidate?.revision === saved.revision, !optedOut);
  });
}

test('EIP edits are independent of observed performance; custom-EIP init zeros unrecorded slots', (t) => {
  const ui = mount(t);
  ui.status('Maxed with custom EIPs');
  assert.equal(ui.byLabel('Top speed EIP count').value, '0');
  assert.equal(ui.byLabel('Top speed EIP slot 1: missing').dataset.status, 'missing');
  ui.click('Advanced configuration');
  ui.type('Observed top speed (mph)', '193.5');
  ui.click('Custom Build');
  ui.type('Top speed EIP count', '1');
  assert.equal(ui.byLabel('Top speed EIP slot 1: installed').dataset.status, 'installed');
  assert.equal(ui.byLabel('Top speed EIP slot 2: missing').dataset.status, 'missing');
  assert.match(ui.find('.cb-eip-total').textContent, /Total installed 1 \/ 2 available · missing 1/);
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '193.5');
  assert.equal(ui.byLabel('Observed rank').value, '2844');
  ui.click('Custom Build');
  assert.equal(ui.find('li[data-attribute="acceleration"]').dataset.state, 'na');
  ui.type('Top speed EIP count', '0');
  assert.match(ui.find('.cb-eip-total').textContent, /missing 2/, 'explicit zero is known, not unknown');
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Observed top speed (mph)').value, '193.5');
});

test('changing the selected profile keeps recorded parts', (t) => {
  const ui = mount(t);
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '2');
  ui.click('Advanced configuration');
  assert.equal(ui.byLabel('Top speed stage').value, '5');
  ui.select('Selected reference profile', '2');
  assert.equal(ui.byLabel('Selected reference profile').value, '2');
  assert.equal(ui.byLabel('Top speed stage').value, '5');
  ui.click('Custom Build');
  assert.equal(ui.byLabel('Top speed EIP count').value, '2');
});

test('locked vehicles do not offer the owned-star stepper', (t) => {
  const ui = mount(t, {vehicle: car({star: 2, locked: true})});
  assert.equal(ui.button('Increase owned stars'), undefined);
  assert.match(ui.find('[aria-label="Owned stars"]').textContent, /Blueprint progression/);
});

test('cancel and close never mutate or commit', (t) => {
  const commits = [];
  const closes = [];
  const ui = mount(t, {commits, closes});
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  ui.click('Advanced configuration');
  ui.type('Observed rank', '3000');
  ui.click('Custom Build');
  ui.click('Increase owned stars');
  ui.click('Cancel');
  assert.equal(commits.length, 0);
  assert.equal(closes.length, 1);
  assert.deepEqual(ui.state, ui.before);
});

test('cost panel keeps current-star and gold-max targets separate and unknown stays unknown', (t) => {
  const ui = mount(t);
  // Custom leaves parts unknown so remaining cost stays unknown.
  ui.status('Custom');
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
  ui.status('2★ package');
  const panel = ui.find('[aria-label="Cost targets"]');
  const [current, gold] = panel.querySelectorAll('dl dd');
  assert.equal(panel.querySelector('details').open, false);
  assert.equal(gold.textContent, '61,800 credits · Imports remaining: 4 common · 0 rare · 2 epic');
  assert.equal(current.textContent, '0 credits · Imports remaining: 0 common · 0 rare · 0 epic');

  ui.status('Stock');
  assert.equal(current.textContent, '17,600 credits · Imports remaining: 4 common · 4 rare · 0 epic');
  assert.equal(gold.textContent, '79,400 credits · Imports remaining: 8 common · 4 rare · 2 epic');
});

test('durable PostgreSQL failure keeps WC, stays on confirm, and Confirm retries without a second commit', async (t) => {
  const commits = [];
  const persists = [];
  let failNext = true;
  const onPersistDurable = async (next) => {
    persists.push(next);
    if (failNext) {
      failNext = false;
      return {ok: false, error: 'simulated network failure'};
    }
    return {ok: true, revision: 42};
  };
  const ui = mount(t, {
    vehicle: car({star: 4}),
    commits,
    onPersistDurable,
    syncCarAfterCommit: true,
  });
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  ui.click('Save changes');
  assert.ok(ui.find('.cb-confirm'));
  await act(async () => {
    ui.button('Confirm and save to PostgreSQL').click();
  });
  assert.equal(commits.length, 1, 'working copy applied once before failed durable write');
  assert.equal(persists.length, 1);
  assert.ok(ui.find('.cb-confirm'), 'confirm stays open after durable failure');
  assert.match(ui.find('footer [role="alert"]').textContent, /simulated network failure|Working garage kept/);
  assert.equal(ui.closes.length, 0);
  assert.equal(ui.button('Confirm and save to PostgreSQL').disabled, false, 'retry remains enabled');
  await act(async () => {
    ui.button('Confirm and save to PostgreSQL').click();
  });
  assert.equal(commits.length, 1, 'retry must not re-commit working copy');
  assert.equal(persists.length, 2);
  assert.equal(ui.closes.length, 1);
  assert.match(ui.find('footer [role="status"]').textContent, /Saved to PostgreSQL \(revision 42\)/);
});

test('overlapping Confirm clicks while durableBusy fire only one PostgreSQL write', async (t) => {
  const commits = [];
  const persists = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const onPersistDurable = async (next) => {
    persists.push(next);
    await gate;
    return {ok: true, revision: 7};
  };
  const ui = mount(t, {
    vehicle: car({star: 4}),
    commits,
    onPersistDurable,
    syncCarAfterCommit: true,
  });
  ui.status('Maxed with custom EIPs');
  ui.type('Top speed EIP count', '1');
  ui.click('Save changes');
  act(() => { void ui.button('Confirm and save to PostgreSQL').click(); });
  await act(async () => {
    for (let i = 0; i < 20 && persists.length === 0; i++) await Promise.resolve();
  });
  assert.equal(persists.length, 1);
  assert.equal(ui.button('Saving…')?.disabled, true);
  act(() => { void ui.button('Saving…')?.click(); });
  assert.equal(persists.length, 1, 'second click must not start another PUT');
  await act(async () => {
    release();
    await gate;
    for (let i = 0; i < 20 && ui.closes.length === 0; i++) await Promise.resolve();
  });
  assert.equal(commits.length, 1);
  assert.equal(persists.length, 1);
  assert.equal(ui.closes.length, 1);
});
