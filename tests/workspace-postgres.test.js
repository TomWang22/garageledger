import test from 'node:test';
import assert from 'node:assert/strict';
import {fingerprintWorkspaceReferences} from '../src/workspace-reference-fingerprint.js';
import {putWorkspaceSnapshot, settleDurableWorkspaceSave, workspacePutErrorMessage} from '../src/workspace-postgres.js';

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

test('workspacePutErrorMessage does not treat a reference mismatch as a revision conflict', () => {
  const msg = workspacePutErrorMessage(
    {status: 409},
    {error: 'Catalog reference fingerprint does not match the server copy; send a full snapshot', code: 'REFERENCE_FINGERPRINT_MISMATCH'},
  );
  assert.match(msg, /full snapshot/i);
  assert.doesNotMatch(msg, /Revision conflict/);
});

test('putWorkspaceSnapshot omits unchanged references and retries one explicit full save', async () => {
  const state = {
    schema: 'garageledger-1',
    cars: [{raw: {carId: 'alpha'}}],
    imports: [],
    catalog: {alpha: {rank: 3}},
    catalogViews: {asec: {alpha: {rank: 5}}},
  };
  const acknowledged = await fingerprintWorkspaceReferences(state);
  const bodies = [];
  const result = await putWorkspaceSnapshot({
    apiBase: 'http://example.test',
    path: '/workspace',
    revision: 4,
    state,
    acknowledgedReferenceFingerprint: acknowledged,
    fetchImpl: async (_url, opts) => {
      bodies.push(JSON.parse(opts.body));
      if (bodies.length === 1) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: 'Catalog reference fingerprint does not match the server copy; send a full snapshot',
            code: 'REFERENCE_FINGERPRINT_MISMATCH',
          }),
        };
      }
      return {ok: true, status: 200, json: async () => ({revision: 5, reference_fingerprint: acknowledged})};
    },
  });
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].omit_unchanged_references, true);
  assert.equal(Object.hasOwn(bodies[0].state, 'catalog'), false);
  assert.equal(Object.hasOwn(bodies[0].state, 'catalogViews'), false);
  assert.equal(bodies[1].omit_unchanged_references, undefined);
  assert.deepEqual(bodies[1].state.catalog, state.catalog);
  assert.deepEqual(bodies[1].state.catalogViews, state.catalogViews);
  assert.equal(result.ok, true);
  assert.equal(result.revision, 5);
  assert.equal(result.referenceFingerprint, acknowledged);
});

test('putWorkspaceSnapshot does not retry a revision conflict', async () => {
  let calls = 0;
  const result = await putWorkspaceSnapshot({
    apiBase: 'http://example.test',
    path: '/workspace',
    revision: 3,
    state: {schema: 'garageledger-1', cars: [], imports: [], catalog: {a: 1}},
    fetchImpl: async () => {
      calls += 1;
      return {ok: false, status: 409, json: async () => ({error: 'Revision conflict', current: 9, code: 'REVISION_CONFLICT'})};
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'REVISION_CONFLICT');
  assert.match(result.error, /Revision conflict/);
});

test('settleDurableWorkspaceSave acknowledges only a successful PostgreSQL save', () => {
  const calls = [];
  const database = {
    onDbStatus: (patch) => calls.push(['status', patch]),
    acknowledgePostgresSave: (revision, meta) => calls.push(['ack', revision, meta]),
  };
  const notices = [];
  const failed = settleDurableWorkspaceSave(database, (message) => notices.push(message), {
    ok: false,
    error: 'Catalog reference fingerprint does not match the server copy; send a full snapshot',
  });
  assert.equal(failed.ok, false);
  assert.deepEqual(notices, []);
  assert.deepEqual(calls, [['status', {saving: false, saveError: failed.error}]]);

  calls.length = 0;
  const saved = settleDurableWorkspaceSave(database, (message) => notices.push(message), {
    ok: true,
    revision: '8',
    referenceFingerprint: 'abc',
  });
  assert.equal(saved.ok, true);
  assert.deepEqual(notices, ['Saved to PostgreSQL (revision 8).']);
  assert.deepEqual(calls, [['ack', '8', {referenceFingerprint: 'abc'}]]);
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
