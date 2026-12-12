import './helpers/component-dom.js';
import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright-core';
import {act, createElement, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';
import {empty, ingest, save} from '../src/model.js';

const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const workspace = fs.readFileSync(new URL('../src/CompareWorkspace.jsx', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../src/ComparePage.jsx', import.meta.url), 'utf8');
const selector = fs.readFileSync(new URL('../src/VehicleSelector.jsx', import.meta.url), 'utf8');

let server, CompareWorkspace;
before(async () => {
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  ({CompareWorkspace} = await server.ssrLoadModule('/src/CompareWorkspace.jsx'));
});
after(() => server?.close());

async function mountCompare(t, size, {catalog = {}, mode = null} = {}) {
  const ids = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
  let state = ingest(empty(), {a9garage_export: 1, cars: ids.map((carId) => ({
    carId, car: carId, locked: false, star: 5, upgStar: 5, manualRank: 1500,
  }))});
  [200, 210, 190, 200].forEach((speed, i) => {
    state = save(state, ids[i], {
      rank: 2500, top_speed_mph: speed, acceleration: 75, handling: 45, nitro: 35, stars: 5, class: 'B',
    }, true);
  });
  const storage = {getItem: () => mode, setItem: () => {}};
  function Workspace() {
    // Start in an order different from garage order and preserve it in the strip.
    const [selection, setSelection] = useState([ids[1], ids[0], ...ids.slice(2)].slice(0, size));
    const [filtered, setFiltered] = useState(state.cars);
    return createElement(CompareWorkspace, {
      cars: state.cars, filtered, catalog, selection, setSelection, storage,
      toggle: (car) => setSelection((current) => current.filter((id) => id !== car.raw.carId)),
      filters: createElement('button', {onClick: () => setFiltered(state.cars.slice(0, 1))}, 'Filter to alpha'),
    });
  }
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  t.after(() => {act(() => root.unmount()); el.remove();});
  await act(async () => root.render(createElement(Workspace)));
  const button = (name) => {
    const node = [...el.querySelectorAll('button')]
      .find((b) => (b.getAttribute('aria-label') || b.textContent) === name);
    assert.ok(node, `missing button ${name}`);
    return node;
  };
  const click = async (name) => act(async () => button(name).click());
  const change = async (label, value) => act(async () => {
    const select = el.querySelector(`[aria-label="${label}"]`);
    select.value = value;
    select.dispatchEvent(new window.Event('change', {bubbles: true}));
  });
  return {el, button, click, change};
}

test('adding a fifth vehicle switches the pressed view from Cards to Table', async (t) => {
  const {el, button, click} = await mountCompare(t, 4);
  assert.equal(el.querySelectorAll('article.vehicle-card').length, 4);
  assert.equal(button('Cards').getAttribute('aria-pressed'), 'true');
  await click('Select filtered');
  assert.equal(el.querySelectorAll('tbody tr').length, 5);
  assert.equal(el.querySelectorAll('article.vehicle-card').length, 0);
  assert.equal(button('Cards').getAttribute('aria-pressed'), 'false');
  assert.equal(button('Cards').disabled, true);
  assert.equal(button('Table').getAttribute('aria-pressed'), 'true');
  assert.equal(button('Heatmap').getAttribute('aria-pressed'), 'false');
});

test('growing the selection keeps Heatmap active when already chosen', async (t) => {
  const {el, button, click} = await mountCompare(t, 4);
  await click('Heatmap');
  await click('Select filtered');
  assert.equal(el.querySelectorAll('tbody tr').length, 5);
  assert.ok(el.querySelector('td.heatplus'));
  assert.equal(button('Heatmap').getAttribute('aria-pressed'), 'true');
  assert.equal(button('Table').getAttribute('aria-pressed'), 'false');
});

test('selected vehicle controls show the count, artwork and class, and update the shared selection', async (t) => {
  const {el, button, click} = await mountCompare(t, 2);
  const strip = () => [...el.querySelectorAll('ul[aria-label="Selected vehicles"] li')];
  const count = () => el.querySelector('[role="status"]')?.textContent ?? '';
  assert.match(count(), /2 vehicles selected/);
  assert.match(strip()[0].textContent, /beta/);
  assert.match(strip()[1].textContent, /alpha/);
  assert.equal(strip()[0].querySelector('.class-badge').textContent, 'B');
  assert.ok(strip()[0].querySelector('[data-artwork-size="thumb"]'));
  assert.ok(button('Add another vehicle').classList.contains('primary'));
  await click('Add another vehicle');
  const selectors = el.querySelectorAll('.compare-selectors [role="combobox"]');
  assert.equal(selectors.length, 3);
  assert.equal(document.getElementById(selectors[2].getAttribute('aria-labelledby')).textContent, 'Vehicle 3');
  assert.match(count(), /2 vehicles selected/);
  await click('Remove beta');
  assert.match(count(), /1 vehicle selected/);
  assert.equal(el.querySelectorAll('article.vehicle-card').length, 1);
  assert.equal(strip().length, 1);
  await click('Clear');
  assert.match(count(), /0 vehicles selected/);
  assert.equal(strip().length, 0);
});

test('baseline hint and markers follow the selected baseline in all views', async (t) => {
  const {el, click} = await mountCompare(t, 5);
  const baseline = el.querySelector('[aria-label="Baseline car"]');
  assert.equal(baseline.value, 'alpha');
  assert.match(el.textContent, /Deltas vs alpha/);
  await act(async () => {
    baseline.value = 'beta';
    baseline.dispatchEvent(new window.Event('change', {bubbles: true}));
  });
  assert.match(el.textContent, /Deltas vs beta/);
  assert.match(el.querySelector('.compare-selected-strip [data-baseline="true"]').textContent, /beta.*Baseline/);
  for (const view of ['Table', 'Heatmap']) {
    await click(view);
    const rows = el.querySelectorAll('tbody tr[data-baseline="true"]');
    assert.equal(rows.length, 1);
    assert.match(rows[0].cells[0].textContent, /^beta.*Baseline/);
  }
  await click('Remove epsilon');
  await click('Cards');
  assert.deepEqual([...el.querySelectorAll('article[data-baseline="true"]')]
    .map((card) => card.dataset.carId), ['beta']);
});

test('opposite-side modes sort the baseline by its displayed value in every view', async (t) => {
  const catalog = {alpha: {max_stars: 5, raw: {star_profiles: {5: {stats: {top_speed_mph: 240}}}}}};
  const {el, click, change} = await mountCompare(t, 3, {catalog, mode: 'current_vs_gold_max'});
  await change('Sort metric', 'top_speed_mph');
  for (const view of ['Cards', 'Table', 'Heatmap']) {
    await click(view);
    const speeds = () => [...el.querySelectorAll(view === 'Cards'
      ? 'article [data-stat="top_speed_mph"] b'
      : 'tbody tr td:nth-child(4) b')].map((cell) => Number.parseFloat(cell.textContent));
    assert.deepEqual(speeds(), [240, 210, 190], `${view} descending`);
    await click('Descending');
    assert.deepEqual(speeds(), [190, 210, 240], `${view} ascending`);
    await click('Ascending');
  }
});

test('removing the baseline announces the garage-order replacement, including bulk selection changes', async (t) => {
  const {el, click, change} = await mountCompare(t, 4);
  const baseline = () => el.querySelector('[aria-label="Baseline car"]').value;
  const status = () => [...el.querySelectorAll('[role="status"]')].map((node) => node.textContent).join(' ');
  assert.equal(baseline(), 'alpha');
  assert.doesNotMatch(status(), /baseline changed/i);

  await change('Baseline car', 'gamma');
  await change('Sort metric', 'top_speed_mph');
  await click('Descending');
  await click('Filter to alpha');
  assert.equal(baseline(), 'gamma');
  assert.doesNotMatch(status(), /baseline changed/i);

  await click('Remove gamma');
  assert.equal(baseline(), 'alpha');
  assert.match(status(), /baseline changed to alpha/i);
  await act(async () => el.querySelector('.pick input').click());
  assert.equal(baseline(), 'beta');
  assert.match(status(), /baseline changed to beta/i);

  await change('Baseline car', 'delta');
  assert.equal(baseline(), 'delta');
  assert.doesNotMatch(status(), /baseline changed/i);
});

test('Table and Heatmap disclose imported rank separately without a delta', async (t) => {
  const {el, click} = await mountCompare(t, 5);
  for (const view of ['Table', 'Heatmap']) {
    await click(view);
    const row = [...el.querySelectorAll('tbody tr')].find((r) => r.cells[0].textContent.startsWith('epsilon'));
    const rank = row.cells[2];
    assert.equal(rank.querySelector('b').textContent, '—');
    assert.match(rank.textContent, /Imported rank: 1,500/);
    assert.equal(rank.querySelector('[aria-label]'), null);
    assert.equal(rank.className, '');
    assert.equal([...el.querySelectorAll('tbody td')].filter((cell) => cell.textContent.includes('Imported rank:')).length, 1);
  }
});

test('numeric deltas retain signed text and expose their baseline relation across views', async (t) => {
  const {el, click} = await mountCompare(t, 4);
  for (const view of ['Cards', 'Table', 'Heatmap']) {
    await click(view);
    for (const [text, relation] of [['+10', 'higher than'], ['-10', 'lower than'], ['0', 'equal to']]) {
      const node = [...el.querySelectorAll('[role="img"][aria-label]')].find((delta) => (
        delta.textContent === text && delta.getAttribute('aria-label').includes(`${relation} baseline`)
      ));
      assert.ok(node, `${view}: missing label for ${text} (${relation} baseline)`);
    }
  }
});

function block(selectorText) {
  const start = css.indexOf(selectorText);
  assert.notEqual(start, -1, `missing selector ${selectorText}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('compare keeps searchable selectors and the table and heatmap', () => {
  assert.match(page, /compare-layout/);
  assert.match(page, /VehicleSelector/);
  assert.match(page, /data-vehicles=\{slots\.length\}/);
  assert.match(workspace, /className="cards compare-cards compare-scroll"/);
  assert.match(workspace, /data-vehicles=\{selected\.length\}/);
  assert.match(workspace, /compare-card-notes/);
  assert.match(workspace, /'Cards', 'Table', 'Heatmap'/);
});

test('compare workspace restores mode preference and labels Auto evidence axes', () => {
  assert.match(workspace, /readCompareMode\(prefStorage\)/);
  assert.match(workspace, /writeCompareMode\(next, prefStorage\)/);
  assert.match(workspace, /Source:/);
  assert.match(workspace, /Verification:/);
  assert.match(workspace, /Configuration:/);
  assert.match(workspace, /deltaDisclosure/);
});

test('compare cards share artwork, name, and metric tracks', () => {
  const card = block('.cards.compare-cards>.vehicle-card{');
  assert.match(card, /grid-template-rows:subgrid/);
  assert.match(card, /grid-row:span 5/);
  const stats = block('.cards.compare-cards .stat-display{');
  assert.match(stats, /minmax\(0,1fr\) minmax\(5\.75rem,max-content\) minmax\(3\.25rem,max-content\)/);
  assert.match(stats, /min-height:0/);
  assert.match(block('.cards.compare-cards .vehicle-delta:empty{'), /display:block/);
  assert.match(block('.vehicle-delta:empty{'), /display:none/);
});

test('four compare vehicles stay in a readable grid', () => {
  assert.match(block('.cards.compare-cards[data-vehicles="4"]{'), /repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@container compare \(min-width:84rem\)\{[^}]*repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css, /@container compare \(max-width:40rem\)\{/);
});

test('selector options keep a fixed artwork frame and a selected mark', () => {
  assert.match(selector, /is-selected/);
  const option = block('.vehicle-option{');
  assert.match(option, /4\.5rem 1\.75rem minmax\(0,1fr\) auto/);
  assert.match(block('.vehicle-option .vehicle-artwork{'), /aspect-ratio:16 \/ 9/);
});

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("Executable doesn't exist")) throw error;
    return chromium.launch({channel: 'chrome'});
  }
}

test('the selected strip stays compact and scrolls inside a mobile Compare workspace', async (t) => {
  const {el} = await mountCompare(t, 5);
  const browser = await launchBrowser();
  try {
    const view = await browser.newPage({viewport: {width: 390, height: 844}});
    await view.setContent(`<!doctype html><style>${css}</style><main class="app-main">${el.innerHTML}</main>`);
    const sizes = await view.locator('.compare-selected-strip').evaluate((strip) => ({
      width: strip.clientWidth,
      contentWidth: strip.scrollWidth,
      pageWidth: document.documentElement.scrollWidth,
      sameRow: strip.firstElementChild.offsetTop === strip.lastElementChild.offsetTop,
    }));
    assert.ok(sizes.contentWidth > sizes.width, 'the strip can scroll through the remaining vehicles');
    assert.equal(sizes.pageWidth, 390, 'the strip and table do not widen the page');
    assert.equal(sizes.sameRow, true);
  } finally {
    await browser.close();
  }
});

function statRow({key, label, value, delta}) {
  const deltaHtml = delta
    ? `<small class="vehicle-delta positive">${delta}</small>`
    : '<small class="vehicle-delta"></small>';
  return `<div class="stat vehicle-stat" data-stat="${key}"><span>${label}</span><b>${value}</b>${deltaHtml}</div>`;
}

function card({name, notes, rows}) {
  const noteHtml = notes.map((note) => `<p class="compare-card-note">${note}</p>`).join('');
  return `<article class="vehicle-card" data-name="${name}">
    <div class="vehicle-artwork" style="aspect-ratio:16/9"></div>
    <div class="vehicle-identity"><div class="vehicle-identity-title"><h2 class="vehicle-title">${name}</h2></div></div>
    <div class="compare-card-notes">${noteHtml}</div>
    <div class="stat-display">${rows.map(statRow).join('')}</div>
    <div class="vehicle-card-actions"><button type="button">Remove</button></div>
  </article>`;
}

const rows = [
  {key: 'top_speed_mph', label: 'Top speed', value: '124.9 mph', delta: '+20'},
  {key: 'acceleration', label: 'Acceleration', value: '80.50', delta: '+1.25'},
  {key: 'handling', label: 'Handling', value: '60.00', delta: '-2'},
  {key: 'nitro', label: 'Nitro', value: '40.00', delta: '-5'},
  {key: 'rank', label: 'Rank', value: '1500', delta: '-200'},
];

const baselineRows = rows.map((row) => ({...row, delta: ''}));

function layout(width, count) {
  const cards = [card({
    name: 'BMW i8 Roadster',
    notes: ['Baseline', 'Verified'],
    rows: baselineRows,
  })];
  for (let index = 1; index < count; index += 1) {
    cards.push(card({
      name: index === 2 ? 'Bentley Mulliner Batur with a long catalog name' : `Peer ${index}`,
      notes: index === 1
        ? ['Showing opposite evidence side for this mode (not the same source as the other cards).', 'Calculated · candidate']
        : ['Calculated'],
      rows,
    }));
  }
  return `<div class="compare-layout" style="width:${width}px"><div class="cards compare-cards" data-vehicles="${count}">${cards.join('')}</div></div>`;
}

async function measure(page, width, count) {
  await page.setViewportSize({width: width + 40, height: 900});
  await page.setContent(`<!doctype html><style>${css}</style>${layout(width, count)}`);
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll('article.vehicle-card')];
    return cards.map((cardNode) => {
      const cardBox = cardNode.getBoundingClientRect();
      const art = cardNode.querySelector('.vehicle-artwork').getBoundingClientRect();
      const title = cardNode.querySelector('.vehicle-title').getBoundingClientRect();
      const stats = [...cardNode.querySelectorAll('.vehicle-stat')].map((row) => {
        const box = row.getBoundingClientRect();
        const value = row.querySelector('b').getBoundingClientRect();
        const delta = row.querySelector('.vehicle-delta').getBoundingClientRect();
        return {
          key: row.dataset.stat,
          top: box.top,
          height: box.height,
          valueInset: cardBox.right - value.right,
          deltaInset: cardBox.right - delta.left,
          deltaTop: delta.top,
          deltaBottom: delta.bottom,
          rowBottom: box.bottom,
        };
      });
      return {
        artTop: art.top,
        artHeight: art.height,
        artWidth: art.width,
        titleTop: title.top,
        columns: getComputedStyle(cardNode.parentElement).gridTemplateColumns.split(' ').length,
        stats,
      };
    });
  });
}

function assertAligned(cards, label) {
  const first = cards[0];
  for (const cardNode of cards) {
    assert.ok(Math.abs(cardNode.artTop - first.artTop) < 1, `${label} artwork tops`);
    assert.ok(Math.abs(cardNode.artHeight - first.artHeight) < 1, `${label} artwork heights`);
    assert.ok(cardNode.artWidth > 120 && Math.abs(cardNode.artHeight / cardNode.artWidth - 9 / 16) < 0.04, `${label} artwork frame`);
    assert.ok(Math.abs(cardNode.titleTop - first.titleTop) < 1, `${label} names`);
    assert.equal(cardNode.stats.length, first.stats.length);
    for (let index = 0; index < first.stats.length; index += 1) {
      const base = first.stats[index];
      const stat = cardNode.stats[index];
      assert.equal(stat.key, base.key);
      assert.ok(Math.abs(stat.top - base.top) < 1, `${label} ${stat.key} row`);
      assert.ok(Math.abs(stat.valueInset - base.valueInset) < 1, `${label} ${stat.key} value edge`);
      assert.ok(Math.abs(stat.deltaInset - base.deltaInset) < 1, `${label} ${stat.key} delta edge`);
      assert.ok(stat.deltaTop >= stat.top - 1 && stat.deltaBottom <= stat.rowBottom + 1, `${label} ${stat.key} delta inside row`);
    }
  }
}

test('two- and four-vehicle compare rows line up', async () => {
  const browser = await launchBrowser();
  try {
    const view = await browser.newPage();
    const pair = await measure(view, 960, 2);
    assert.equal(pair.length, 2);
    assert.equal(pair[0].columns, 2);
    assertAligned(pair, 'two-up');

    const wide = await measure(view, 1280, 4);
    assert.equal(wide.length, 4);
    assert.equal(wide[0].columns, 4);
    assertAligned(wide, 'four-across');

    const stacked = await measure(view, 960, 4);
    assert.equal(stacked[0].columns, 2);
    assertAligned(stacked.slice(0, 2), 'four-vehicle first row');
    assertAligned(stacked.slice(2), 'four-vehicle second row');
    assert.ok(stacked[2].artTop > stacked[0].artTop + stacked[0].artHeight, 'second row sits below the first');
  } finally {
    await browser.close();
  }
});
