import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  annotateWorkspaceRead,
  buildWorkspacePutBody,
  fingerprintWorkspaceReferences,
  mergePreservedReferences,
  resolveWorkspaceSaveState,
} from '../src/workspace-reference-fingerprint.js';

function car(id, star = 1) {
  return {
    raw: {carId: id, car: id, locked: false, star, upgStar: 0, evo: false, oc: false, noEip: false},
    revision: 0,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

function workspace(overrides = {}) {
  return {
    schema: 'garageledger-1',
    cars: [car('alpha', 2)],
    imports: [{at: '2026-01-01T00:00:00.000Z', source: {kind: 'fixture'}}],
    catalog: {zeta: {rank: 9, name: 'Z'}, alpha: {rank: 3, name: 'A'}},
    catalogViews: {a9: {alpha: {rank: 4}}, asec: {alpha: {rank: 5, note: 'view'}}},
    meta: {policy: 'merged_strict'},
    ...overrides,
  };
}

test('reference fingerprint is a stable hash of catalog and catalogViews only', async () => {
  const state = workspace();
  const reordered = workspace({
    catalog: {alpha: {name: 'A', rank: 3}, zeta: {name: 'Z', rank: 9}},
    catalogViews: {asec: {alpha: {note: 'view', rank: 5}}, a9: {alpha: {rank: 4}}},
    cars: [car('alpha', 6), car('beta', 1)],
    imports: [],
    meta: {policy: 'asec_only'},
  });
  const first = await fingerprintWorkspaceReferences(state);
  const second = await fingerprintWorkspaceReferences(reordered);
  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);

  const catalogChanged = workspace({catalog: {...state.catalog, alpha: {rank: 8, name: 'A'}}});
  assert.notEqual(await fingerprintWorkspaceReferences(catalogChanged), first);
  const viewsChanged = workspace({catalogViews: {...state.catalogViews, asec: {alpha: {rank: 1}}}});
  assert.notEqual(await fingerprintWorkspaceReferences(viewsChanged), first);
  const roundTrip = JSON.parse(JSON.stringify(state));
  assert.equal(await fingerprintWorkspaceReferences(roundTrip), first);
});

test('matching fingerprint keeps stored catalog and catalogViews while applying car and meta edits', async () => {
  const stored = workspace({prefs: {old: true}});
  const fingerprint = await fingerprintWorkspaceReferences(stored);
  const incoming = workspace({
    cars: [car('alpha', 5)],
    imports: [{at: '2026-02-02T00:00:00.000Z', source: {kind: 'edit'}}],
    meta: {policy: 'asec_only'},
    catalog: {replaced: true},
    catalogViews: {asec: {replaced: true}},
  });
  delete incoming.prefs;

  const merged = await mergePreservedReferences(incoming, stored, fingerprint);
  assert.equal(merged.catalog, stored.catalog);
  assert.equal(merged.catalogViews, stored.catalogViews);
  assert.deepEqual(merged.cars, incoming.cars);
  assert.deepEqual(merged.imports, incoming.imports);
  assert.deepEqual(merged.meta, incoming.meta);
  assert.equal(Object.hasOwn(merged, 'prefs'), false);
  assert.equal(merged.cars[0].raw.star, 5);
});

test('fingerprint mismatch rejects and does not produce an empty catalog', async () => {
  const stored = workspace();
  const incoming = workspace({cars: [car('alpha', 4)], catalog: {}, catalogViews: undefined});
  delete incoming.catalogViews;
  await assert.rejects(
    () => mergePreservedReferences(incoming, stored, 'f'.repeat(64)),
    (error) => {
      assert.equal(error.code, 'REFERENCE_FINGERPRINT_MISMATCH');
      assert.equal(error.status, 409);
      assert.equal(error.state, undefined);
      assert.equal(Object.hasOwn(error, 'catalog'), false);
      return true;
    },
  );
});

test('missing retained catalog rejects an omit instead of writing an empty catalog', async () => {
  const incoming = workspace({cars: [car('alpha', 3)]});
  const fingerprint = await fingerprintWorkspaceReferences(incoming);
  for (const stored of [null, {schema: 'garageledger-1', cars: [], imports: []}, {catalog: null}]) {
    await assert.rejects(
      () => mergePreservedReferences(incoming, stored, fingerprint),
      (error) => {
        assert.equal(error.code, 'FULL_SAVE_REQUIRED');
        assert.equal(error.status, 409);
        return true;
      },
    );
  }
  await assert.rejects(
    () => mergePreservedReferences(incoming, workspace(), ''),
    (error) => {
      assert.equal(error.code, 'FULL_SAVE_REQUIRED');
      assert.equal(error.status, 400);
      return true;
    },
  );
});

test('omit does not resurrect a client catalogViews blob the server never stored', async () => {
  const stored = workspace();
  delete stored.catalogViews;
  const fingerprint = await fingerprintWorkspaceReferences(stored);
  const incoming = workspace({catalogViews: {asec: {alpha: {rank: 99}}}});
  const merged = await mergePreservedReferences(incoming, stored, fingerprint);
  assert.equal(Object.hasOwn(merged, 'catalogViews'), false);
  assert.equal(merged.catalog, stored.catalog);
});

test('explicit full save still replaces catalog, including a backward-compatible snapshot', async () => {
  const stored = workspace();
  const incoming = workspace({
    catalog: {alpha: {rank: 1, name: 'replaced'}},
    catalogViews: {asec: {alpha: {rank: 2}}},
    cars: [car('beta', 1)],
  });
  const resolved = await resolveWorkspaceSaveState({
    incoming,
    stored,
    omitUnchangedReferences: false,
  });
  assert.equal(resolved, incoming);
  assert.deepEqual(resolved.catalog, incoming.catalog);
  assert.notDeepEqual(resolved.catalog, stored.catalog);
});

test('save envelope omits unchanged reference blobs and sends the fingerprint', async () => {
  const state = workspace();
  const acknowledged = await fingerprintWorkspaceReferences(state);
  const omitted = await buildWorkspacePutBody({
    state,
    revision: 7,
    acknowledgedReferenceFingerprint: acknowledged,
  });
  assert.equal(omitted.omit_unchanged_references, true);
  assert.equal(omitted.reference_fingerprint, acknowledged);
  assert.equal(omitted.revision, 7);
  assert.equal(Object.hasOwn(omitted.state, 'catalog'), false);
  assert.equal(Object.hasOwn(omitted.state, 'catalogViews'), false);
  assert.deepEqual(omitted.state.cars, state.cars);
  assert.deepEqual(omitted.state.imports, state.imports);
  assert.deepEqual(omitted.state.meta, state.meta);
  const encoded = JSON.stringify(omitted);
  assert.equal(encoded.includes('"catalog"'), false);

  const changed = workspace({catalog: {alpha: {rank: 1}}});
  const full = await buildWorkspacePutBody({
    state: changed,
    revision: 7,
    acknowledgedReferenceFingerprint: acknowledged,
  });
  assert.equal(full.omit_unchanged_references, undefined);
  assert.deepEqual(full.state.catalog, changed.catalog);
  assert.deepEqual(full.state.catalogViews, changed.catalogViews);
  assert.equal(full.reference_fingerprint, await fingerprintWorkspaceReferences(changed));

  const unknown = await buildWorkspacePutBody({state, revision: 0, acknowledgedReferenceFingerprint: null});
  assert.equal(unknown.omit_unchanged_references, undefined);
  assert.deepEqual(unknown.state.catalog, state.catalog);
});

test('export and reload payloads keep embedded catalog recovery data', async () => {
  const state = workspace();
  const body = await annotateWorkspaceRead(
    {revision: '4', state, store: 'jsonb'},
    {exportedAt: '2026-12-14T00:00:00.000Z'},
  );
  assert.equal(body.revision, '4');
  assert.equal(body.store, 'jsonb');
  assert.equal(body.exportedAt, '2026-12-14T00:00:00.000Z');
  assert.deepEqual(body.state.catalog, state.catalog);
  assert.deepEqual(body.state.catalogViews, state.catalogViews);
  assert.deepEqual(body.state.cars, state.cars);
  assert.equal(body.reference_fingerprint, await fingerprintWorkspaceReferences(state));

  const emptyServer = await annotateWorkspaceRead({revision: '0', state: null, store: 'jsonb'});
  assert.equal(emptyServer.state, null);
  assert.equal(emptyServer.reference_fingerprint, null);
});

test('durable save wiring keeps server fingerprints and does not grow main.jsx', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const persistence = fs.readFileSync(new URL('../src/use-workspace-persistence.js', import.meta.url), 'utf8');
  const lines = main.replace(/\n$/, '').split('\n').length;
  assert.ok(lines <= 47, `main.jsx grew to ${lines}`);
  assert.match(main, /referenceFingerprint/);
  assert.match(persistence, /readReferenceFingerprint\(/);
  assert.ok((persistence.match(/readReferenceFingerprint\(/g) || []).length >= 3);
});
