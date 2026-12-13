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

test('Investment mixed-provenance configuration tallies say recorded, not confirmed', () => {
  for (const [recorded, confirmed] of [
    ['Stock config recorded', 'Stock config confirmed'],
    ['Gold-max config recorded', 'Gold-max config confirmed'],
    ['No-EIP config recorded', 'No-EIP config confirmed'],
    ['Selected-profile recorded', 'Selected-profile confirmed'],
    ['Manual config recorded', 'Manual config confirmed'],
  ]) {
    assert.match(source, new RegExp(recorded));
    assert.doesNotMatch(source, new RegExp(confirmed));
  }
});

test('Investment compacts credits while retaining exact amounts', () => {
  assert.match(source, /function CreditAmount/);
  assert.match(source, /formatCredits\(value, \{style: 'compact'\}\)/);
  assert.match(source, /title=\{formatted\.title\}/);
  assert.match(source, /Exact credit amounts/);
});

test('Investment documents the shared installed and remaining cohort', () => {
  assert.match(source, /same .*exact-cost cohort/);
  assert.match(source, /owned cars as (?:the )?denominator/);
});

test('Investment lists EVO component acquisition separately from standard credits', () => {
  assert.match(source, /evoInvestmentCoverage\(cars\)/);
  assert.match(source, /EVO component acquisition/);
  assert.match(source, /never added to these totals/);
  assert.match(source, /lower bound, not a total/);
  assert.match(source, /Currencies are not combined/);
});
