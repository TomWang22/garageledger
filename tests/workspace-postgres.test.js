import test from 'node:test';
import assert from 'node:assert/strict';
import {putWorkspaceSnapshot, workspacePutErrorMessage} from '../src/workspace-postgres.js';

test('workspacePutErrorMessage explains revision conflicts', () => {
  const msg = workspacePutErrorMessage(
    {status: 409},
    {error: 'Revision conflict', current: 12},
  );
  assert.match(msg, /Revision conflict/);
  assert.match(msg, /12/);
  assert.match(msg, /working copy was kept/i);
});

test('putWorkspaceSnapshot returns ok with revision', async () => {
  const result = await putWorkspaceSnapshot({
    apiBase: 'http://example.test',
    path: '/workspace',
    revision: 3,
    state: {cars: []},
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({revision: 4}),
    }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.revision, 4);
});

test('putWorkspaceSnapshot keeps failure without throwing', async () => {
  const result = await putWorkspaceSnapshot({
    apiBase: 'http://example.test',
    path: '/workspace',
    revision: 3,
    state: {cars: []},
    fetchImpl: async () => ({
      ok: false,
      status: 409,
      json: async () => ({error: 'Revision conflict', current: 9}),
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.match(result.error, /Revision conflict/);
  assert.match(result.error, /9/);
});
