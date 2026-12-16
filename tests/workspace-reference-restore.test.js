/**
 * Stage I4a — pure restore helpers (no Postgres).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {performanceCatalogContentSha256} from '../src/performance-catalog-release.js';
import {
  catalogViewToPerformanceTree,
  classifyWorkspaceRestore,
  pinsFromRegisteredReleases,
  remapReferencePins,
  treeContentSha256,
  WorkspaceRestoreError,
} from '../src/workspace-reference-restore.js';

const shaA = 'a'.repeat(64);
const shaB = 'b'.repeat(64);

test('classify: legacy trees passthrough; pins require remap_or_register', () => {
  assert.equal(classifyWorkspaceRestore({schema: 'garageledger-1', catalog: {}, catalogViews: {}}), 'passthrough');
  assert.equal(classifyWorkspaceRestore({
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    reference_pins: {
      asec: {release_id: '1', sha256: shaA, provider: 'asec'},
      a9: {release_id: '2', sha256: shaB, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  }), 'remap_or_register');
});

test('remapReferencePins rewrites release_id only when fingerprints match', () => {
  const pins = {
    asec: {release_id: '99', sha256: shaA, provider: 'asec'},
    a9: {release_id: '98', sha256: shaB, provider: 'a9garage'},
    merged_policy: {id: 'merged_strict', version: 1},
  };
  const remapped = remapReferencePins(pins, {
    asec: {release_id: '10', sha256: shaA, provider: 'asec'},
    a9: {release_id: '11', sha256: shaB, provider: 'a9garage'},
  });
  assert.equal(remapped.asec.release_id, '10');
  assert.equal(remapped.a9.release_id, '11');
  assert.equal(remapped.asec.sha256, shaA);
  assert.throws(
    () => remapReferencePins(pins, {
      asec: {release_id: '10', sha256: shaB, provider: 'asec'},
      a9: {release_id: '11', sha256: shaB, provider: 'a9garage'},
    }),
    (e) => e instanceof WorkspaceRestoreError && e.code === 'REFERENCE_RESTORE_CONFLICT',
  );
});

test('pinsFromRegisteredReleases builds normalizeable pins', () => {
  const pins = pinsFromRegisteredReleases({
    asec: {release_id: '3', sha256: shaA, provider: 'asec'},
    a9: {release_id: '4', sha256: shaB, provider: 'a9garage'},
  }, {id: 'merged_strict', version: 1});
  assert.equal(pins.asec.release_id, '3');
  assert.equal(pins.merged_policy.id, 'merged_strict');
});

test('catalogViewToPerformanceTree clones and hashes stably', () => {
  const view = {car: {car_id: 'car', provider: 'asec', raw: {nitro: 1}}};
  const tree = catalogViewToPerformanceTree(view);
  assert.notEqual(tree, view);
  assert.deepEqual(tree, view);
  assert.equal(treeContentSha256(tree), performanceCatalogContentSha256(view));
});
