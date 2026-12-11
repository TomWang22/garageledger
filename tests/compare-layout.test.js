import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright-core';

const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const workspace = fs.readFileSync(new URL('../src/CompareWorkspace.jsx', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../src/ComparePage.jsx', import.meta.url), 'utf8');
const selector = fs.readFileSync(new URL('../src/VehicleSelector.jsx', import.meta.url), 'utf8');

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
