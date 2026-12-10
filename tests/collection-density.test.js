import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright-core';

const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

function rule(selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing selector ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('comfortable collection cards use a 22rem content-driven floor', () => {
  const body = rule('.cards.collection-grid{');
  assert.match(body, /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,22rem\),1fr\)\)/);
});

test('compact collection cards use a 186px content-driven floor', () => {
  const body = rule('.cards.collection-grid[data-density="compact"]{');
  assert.match(body, /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,186px\),1fr\)\)/);
});

test('collection density css does not define a table mode', () => {
  assert.doesNotMatch(css, /data-density="table"/);
});

test('provenance chips stay visible without a reserved two-line block', () => {
  assert.match(rule('.vehicle-card-meta{'), /min-height:0/);
  assert.doesNotMatch(rule('.vehicle-source,.vehicle-source-note,.vehicle-config{'), /display:none/);
});

test('metric rows stay single-line with a fixed height and right-aligned numbers', () => {
  const row = rule('.vehicle-stat{');
  assert.match(row, /min-height:2\.4rem/);
  assert.match(row, /white-space:nowrap/);
  assert.match(row, /grid-template-columns:subgrid/);
  const label = rule('.vehicle-stat>span{');
  assert.match(label, /white-space:nowrap/);
  const numbers = rule('.vehicle-stat b,.vehicle-delta{');
  assert.match(numbers, /text-align:right/);
  assert.match(numbers, /tabular-nums/);
  assert.match(rule('.vehicle-delta:empty{'), /display:none/);
  assert.match(rule('.stat-display{'), /grid-template-columns:minmax\(0,1fr\) max-content/);
  assert.match(rule('.stat-display{'), /align-content:start/);
  assert.doesNotMatch(rule('.stat-display{'), /max-content max-content/);
  assert.match(
    rule('.stat-display:has(.vehicle-delta:not(:empty)){'),
    /grid-template-columns:minmax\(0,1fr\) max-content max-content/,
  );
  assert.doesNotMatch(css, /\.vehicle-stat:has\(\.vehicle-delta:not\(:empty\)\)/);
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

function statRows(rows) {
  return rows.map((row) => {
    const delta = row.delta
      ? `<small class="vehicle-delta positive">${row.delta}</small>`
      : '<small class="vehicle-delta"></small>';
    return `<div class="stat vehicle-stat" data-stat="${row.key}"><span>${row.label}</span><b>${row.value}</b>${delta}</div>`;
  }).join('');
}

test('compare rows share one value edge when any delta is shown', async () => {
  const compare = statRows([
    {key: 'top_speed_mph', label: 'Top speed', value: '124.9 mph', delta: '+20'},
    {key: 'acceleration', label: 'Acceleration', value: '80.50', delta: '+1.25'},
    {key: 'rank', label: 'Rank', value: '1500'},
  ]);
  const collection = statRows([
    {key: 'top_speed_mph', label: 'Top speed', value: '124.9 mph'},
    {key: 'acceleration', label: 'Acceleration', value: '80.50'},
    {key: 'rank', label: 'Rank', value: '1500'},
  ]);
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><style>${css}</style>
      <div id="compare" style="width:280px"><div class="stat-display">${compare}</div></div>
      <div id="collection" style="width:280px"><div class="stat-display">${collection}</div></div>`);
    const measured = await page.evaluate(() => {
      function inkRight(node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect().right;
      }
      function block(root) {
        const display = root.getBoundingClientRect();
        const rows = [...root.querySelectorAll('.vehicle-stat')].map((row) => {
          const delta = row.querySelector('.vehicle-delta');
          const shown = delta && getComputedStyle(delta).display !== 'none';
          const deltaBox = shown ? delta.getBoundingClientRect() : null;
          return {
            key: row.dataset.stat,
            valueRight: inkRight(row.querySelector('b')),
            deltaLeft: deltaBox ? deltaBox.left : null,
          };
        });
        return {right: display.right, rows};
      }
      return {
        compare: block(document.querySelector('#compare .stat-display')),
        collection: block(document.querySelector('#collection .stat-display')),
      };
    });

    const compareRows = Object.fromEntries(measured.compare.rows.map((row) => [row.key, row]));
    const valueRights = ['top_speed_mph', 'acceleration', 'rank'].map((key) => compareRows[key].valueRight);
    const spread = Math.max(...valueRights) - Math.min(...valueRights);
    assert.ok(spread < 0.5, `compare value edges diverged by ${spread}px: ${JSON.stringify(measured.compare)}`);
    assert.equal(compareRows.rank.deltaLeft, null);
    assert.ok(compareRows.top_speed_mph.deltaLeft != null);
    assert.ok(Math.abs(compareRows.top_speed_mph.deltaLeft - compareRows.acceleration.deltaLeft) < 0.5);
    assert.ok(
      measured.compare.right - compareRows.rank.valueRight > 8,
      'empty delta collapsed the shared track',
    );

    const collectionRights = measured.collection.rows.map((row) => row.valueRight);
    const collectionSpread = Math.max(...collectionRights) - Math.min(...collectionRights);
    assert.ok(collectionSpread < 0.5, `collection value edges diverged by ${collectionSpread}px`);
    for (const row of measured.collection.rows) {
      assert.equal(row.deltaLeft, null);
      assert.ok(Math.abs(measured.collection.right - row.valueRight) < 1, `${row.key} left a delta gap`);
    }
  } finally {
    await browser.close();
  }
});
