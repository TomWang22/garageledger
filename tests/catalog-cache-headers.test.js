import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('shared catalog routes override the default no-store cache header', async () => {
  const src = await readFile(new URL('../server/local.mjs', import.meta.url), 'utf8');
  assert.match(src, /pathname === '\/catalog'/);
  assert.match(src, /Cache-Control': 'public, max-age=60, stale-while-revalidate=300'/);
  assert.match(src, /PERFORMANCE_RELEASE_ROUTE/);
  assert.match(src, /Cache-Control': 'public, max-age=300, stale-while-revalidate=3600'/);
  assert.match(src, /'Cache-Control': 'no-store'/);
});
