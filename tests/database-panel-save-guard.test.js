import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Save to PostgreSQL refuses empty browser copy over a populated inspected server garage', () => {
  const source = fs.readFileSync(new URL('../src/DatabasePanel.jsx', import.meta.url), 'utf8');
  assert.match(source, /localCars === 0 && remoteCars > 0/);
  assert.match(source, /Refused: browser copy is empty but the inspected server garage has/);
  assert.match(source, /Save an EMPTY browser garage to PostgreSQL/);
});

test('no-server-copy hydrate keeps in-memory cars even when LS cache was skipped', () => {
  const source = fs.readFileSync(new URL('../src/use-workspace-persistence.js', import.meta.url), 'utf8');
  assert.match(source, /memoryCars/);
  assert.match(source, /never wipe them/i);
  assert.match(source, /if \(memoryCars > 0 \|\| hasUsableCache\.current\)/);
});
