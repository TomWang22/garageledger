import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/Workspaces.jsx', import.meta.url), 'utf8');

test('Investment separates acceptance-prepared records from operator confirmation', () => {
  assert.match(source, /Acceptance-prepared \(tooling\)/);
  assert.match(source, /Operator-confirmed/);
  assert.match(source, /not operator confirmation/);
  assert.doesNotMatch(source, /Pending · acceptance tooling/);
});

test('Investment compacts credits while retaining exact amounts', () => {
  assert.match(source, /function CreditAmount/);
  assert.match(source, /notation: 'compact'/);
  assert.match(source, /title=\{exact\}/);
  assert.match(source, /Exact credit amounts/);
});

test('Investment documents the shared installed and remaining cohort', () => {
  assert.match(source, /same .*exact-cost cohort/);
  assert.match(source, /owned cars as (?:the )?denominator/);
});
