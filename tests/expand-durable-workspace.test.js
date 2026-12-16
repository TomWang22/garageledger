/**
 * Stage I4b — shared expandDurableWorkspaceState (mirror + pins) without Postgres.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assertNotPinsOnlyConversion,
  expandDurableWorkspaceState,
  projectDurableWorkspacePersistence,
  stripEphemeralExpandFields,
} from '../src/expand-durable-workspace.js';
import {CATALOG_MIRROR_KEY, CATALOG_MIRROR_MARKER} from '../src/catalog-mirror.js';
import {performanceCatalogContentSha256} from '../src/performance-catalog-release.js';
import {deriveCatalogViewsFromPerformanceTrees, WorkspacePinsError} from '../src/workspace-reference-pins.js';

const fixture = (name) => JSON.parse(readFileSync(
  fileURLToPath(new URL(`./fixtures/performance-catalog/${name}`, import.meta.url)),
  'utf8',
));

function fakeLoad(releases) {
  return async (pin) => {
    const hit = releases.find(
      (r) => String(r.release_id) === String(pin.release_id) && r.provider === pin.provider,
    );
    if (!hit) return {status: 'missing', release_id: String(pin.release_id), provider: pin.provider};
    return hit;
  };
}

function release(id, provider, body) {
  const sha256 = performanceCatalogContentSha256(body);
  return {
    status: 'verified',
    release_id: String(id),
    provider,
    version: `v-${id}`,
    sha256,
    kind: 'performance',
    provenance: {kind: 'performance', storage_registration_only: true, redistribution_authorized: false},
    body,
  };
}

test('legacy full workspace passes through unchanged', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1', a9ReleaseId: '2', asecVersion: 'v-1', a9Version: 'v-2',
  });
  const legacy = {
    schema: 'garageledger-1',
    cars: [{raw: {carId: 'x'}, active: true}],
    imports: [],
    catalog: views.merged,
    catalogViews: views,
  };
  assert.equal(await expandDurableWorkspaceState(legacy, fakeLoad([])), legacy);
});

test('mirror-deduplicated workspace reconstructs merged catalog', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1', a9ReleaseId: '2', asecVersion: 'v-1', a9Version: 'v-2',
  });
  const compact = {
    schema: 'garageledger-1',
    cars: [],
    imports: [],
    catalogViews: views,
    [CATALOG_MIRROR_KEY]: CATALOG_MIRROR_MARKER,
  };
  const expanded = await expandDurableWorkspaceState(compact, fakeLoad([]));
  assert.deepEqual(expanded.catalog, views.merged);
  assert.equal(expanded.catalogViews, views);
});

test('pins-v1 hydrates verified pinned releases', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const pinsState = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [],
    imports: [],
    reference_pins: {
      asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  };
  const expanded = await expandDurableWorkspaceState(pinsState, fakeLoad([asec, a9]));
  assert.ok(Object.keys(expanded.catalog).length > 0);
  assert.equal(expanded.catalog, expanded.catalogViews.merged);
  assert.equal(expanded.workspace_storage, 'pins-v1');
});

test('missing pinned release and unsupported storage fail closed', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const pinsState = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [],
    imports: [],
    reference_pins: {
      asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  };
  await assert.rejects(
    () => expandDurableWorkspaceState(pinsState, fakeLoad([asec])),
    (err) => err instanceof WorkspacePinsError && err.reference_status === 'missing_release',
  );
  await assert.rejects(
    () => expandDurableWorkspaceState({
      schema: 'garageledger-1',
      workspace_storage: 'pins-v2',
      cars: [],
      imports: [],
    }, fakeLoad([])),
    (err) => err instanceof WorkspacePinsError && err.code === 'UNSUPPORTED_WORKSPACE_STORAGE',
  );
});

test('projectDurableWorkspacePersistence keeps pins-only storage on car mutations', () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const stored = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [{raw: {carId: 'a'}, active: true}],
    imports: [],
    reference_pins: {
      asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  };
  const working = {
    ...stored,
    cars: [{raw: {carId: 'a'}, active: true, meta: {touched: true}}],
    catalog: {a: {id: 'a'}},
    catalogViews: {merged: {a: {id: 'a'}}, asec: {}, a9: {}},
    performance_release_trees: {asec: {}, a9: {}},
    overlay_results: {applied: []},
  };
  const persisted = projectDurableWorkspacePersistence(stored, working);
  assert.equal(persisted.workspace_storage, 'pins-v1');
  assert.deepEqual(persisted.reference_pins, stored.reference_pins);
  assert.equal(persisted.catalog, undefined);
  assert.equal(persisted.catalogViews, undefined);
  assert.equal(persisted.cars[0].meta.touched, true);
  assert.throws(
    () => assertNotPinsOnlyConversion(stored, 'inject_catalog_views_276'),
    (err) => err.code === 'PINS_ONLY_CONVERSION_REFUSED',
  );
});

test('dual-write / legacy projection strips ephemeral expand fields', () => {
  const stored = {
    schema: 'garageledger-1',
    cars: [],
    imports: [],
    catalog: {a: {id: 'a'}},
    catalogViews: {merged: {a: {id: 'a'}}},
  };
  const working = {
    ...stored,
    cars: [{raw: {carId: 'a'}}],
    performance_release_trees: {asec: {}, a9: {}},
    overlay_results: {applied: []},
  };
  const persisted = projectDurableWorkspacePersistence(stored, working);
  assert.equal(persisted.performance_release_trees, undefined);
  assert.equal(persisted.overlay_results, undefined);
  assert.equal(persisted.cars[0].raw.carId, 'a');
  assert.deepEqual(persisted.catalog, stored.catalog);

  const withRecovery = {...stored, performance_release_trees: {asec: {kept: true}, a9: {}}};
  const keepTrees = stripEphemeralExpandFields({
    ...withRecovery,
    performance_release_trees: {asec: {fromExpand: true}, a9: {}},
    overlay_results: {applied: [1]},
  }, withRecovery);
  assert.deepEqual(keepTrees.performance_release_trees, {asec: {fromExpand: true}, a9: {}});
  assert.equal(keepTrees.overlay_results, undefined);
});
