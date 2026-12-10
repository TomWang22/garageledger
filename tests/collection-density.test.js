import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
  const label = rule('.vehicle-stat>span{');
  assert.match(label, /white-space:nowrap/);
  const numbers = rule('.vehicle-stat b,.vehicle-delta{');
  assert.match(numbers, /text-align:right/);
  assert.match(numbers, /tabular-nums/);
  assert.match(rule('.vehicle-delta:empty{'), /display:none/);
});
