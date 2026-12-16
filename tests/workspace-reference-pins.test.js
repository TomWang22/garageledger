/**
 * Stage I3c — pure expandPinsV1 / format discrimination (no Postgres).
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {performanceCatalogContentSha256} from '../src/performance-catalog-release.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  expandPinsV1,
  hydrateWorkspaceReferences,
  normalizeReferencePins,
  WorkspacePinsError,
} from '../src/workspace-reference-pins.js';
import {
  fingerprintLegacyWorkspaceReferences,
  fingerprintPinsWorkspaceReferences,
  fingerprintWorkspaceReferences,
} from '../src/workspace-reference-fingerprint.js';
import {performanceGuidance} from '../src/resolved-performance.js';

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

test('expandPinsV1 derives catalogViews; legacy without pins unchanged', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const expected = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1', a9ReleaseId: '2', asecVersion: 'v-1', a9Version: 'v-2',
  });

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
    catalog_overlays: {
      'synth-alpha': {patch: {rank: 1}, provenance: {kind: 'manual_correction'}, engine: 'deferred-i3d'},
    },
  };
  const expanded = await expandPinsV1(pinsState, fakeLoad([asec, a9]));
  assert.deepEqual(Object.keys(expanded.catalogViews.asec).sort(), Object.keys(expected.asec).sort());
  assert.equal(expanded.catalog, expanded.catalogViews.merged);
  assert.equal(expanded.catalog_overlays['synth-alpha'].patch.rank, 1);
  assert.equal(expanded.workspace_storage, 'pins-v1');

  const legacy = {
    schema: 'garageledger-1',
    cars: [],
    imports: [],
    catalog: expected.merged,
    catalogViews: expected,
  };
  assert.equal(await hydrateWorkspaceReferences(legacy, fakeLoad([])), legacy);
});

test('missing / corrupt / incompatible pins fail closed; no default pointer substitution', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const basePins = {
    asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
    a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
    merged_policy: {id: 'merged_strict', version: 1},
  };
  const state = {schema: 'garageledger-1', workspace_storage: 'pins-v1', cars: [], imports: [], reference_pins: basePins};

  await assert.rejects(
    () => expandPinsV1(state, fakeLoad([a9])),
    (e) => e instanceof WorkspacePinsError && e.code === 'missing_release',
  );
  await assert.rejects(
    () => expandPinsV1({
      ...state,
      reference_pins: {...basePins, asec: {...basePins.asec, sha256: 'a'.repeat(64)}},
    }, fakeLoad([asec, a9])),
    (e) => e.code === 'corrupt_release',
  );
  await assert.rejects(
    () => expandPinsV1({
      ...state,
      reference_pins: {...basePins, asec: {...basePins.asec, provider: 'asec-evo'}},
    }, fakeLoad([asec, a9])),
    (e) => e.code === 'incompatible_release',
  );
  await assert.rejects(
    () => expandPinsV1({schema: 'garageledger-1', workspace_storage: 'pins-v2', cars: [], imports: []}, fakeLoad([])),
    (e) => e.code === 'UNSUPPORTED_WORKSPACE_STORAGE',
  );
  await assert.rejects(
    () => expandPinsV1({
      ...state,
      catalog_overlays: {'synth-alpha': {apply: true, patch: {}}},
    }, fakeLoad([asec, a9])),
    (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
});

test('dual-write drift rejected; fingerprint pins vs legacy forms', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1', a9ReleaseId: '2', asecVersion: 'v-1', a9Version: 'v-2',
  });
  const dual = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [],
    imports: [],
    catalog: views.merged,
    catalogViews: views,
    reference_pins: {
      asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  };
  const ok = await hydrateWorkspaceReferences(dual, fakeLoad([asec, a9]));
  assert.equal(ok.catalogViews.merged['synth-alpha'].car_id, 'synth-alpha');

  const drifted = {
    ...dual,
    catalog: {...views.merged, injected: {car_id: 'injected'}},
  };
  await assert.rejects(
    () => hydrateWorkspaceReferences(drifted, fakeLoad([asec, a9])),
    (e) => e.code === 'REFERENCE_PIN_DRIFT',
  );

  const pinsFp = await fingerprintPinsWorkspaceReferences(dual);
  const legacyFp = await fingerprintLegacyWorkspaceReferences(dual);
  assert.notEqual(pinsFp, legacyFp);
  assert.equal(await fingerprintWorkspaceReferences(dual), pinsFp);

  normalizeReferencePins(dual.reference_pins);
});

test('synthetic calculation parity via shared resolver on expanded pins', async () => {
  const asecBody = fixture('synthetic-asec-tree.json');
  const a9Body = fixture('synthetic-a9-tree.json');
  const asec = release(1, 'asec', asecBody);
  const a9 = release(2, 'a9garage', a9Body);
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1', a9ReleaseId: '2', asecVersion: 'v-1', a9Version: 'v-2',
  });
  const expanded = await expandPinsV1({
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [],
    imports: [],
    reference_pins: {
      asec: {release_id: '1', sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: '2', sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
  }, fakeLoad([asec, a9]));
  assert.deepEqual(expanded.catalogViews, views);

  const car = {
    raw: {carId: 'synth-alpha', car: 'Synthetic Alpha', locked: false, star: 5, upgStar: 0, evo: false, oc: false, noEip: false},
    parts: {
      top_speed: {stage: 0, common: 0, rare: 0, epic: 0},
      acceleration: {stage: 0, common: 0, rare: 0, epic: 0},
      handling: {stage: 0, common: 0, rare: 0, epic: 0},
      nitro: {stage: 0, common: 0, rare: 0, epic: 0},
    },
    active: true,
  };
  const fromPins = performanceGuidance(car, expanded.catalog, {catalogViews: expanded.catalogViews});
  const fromLegacy = performanceGuidance(car, views.merged, {catalogViews: views});
  assert.deepEqual(fromPins, fromLegacy);
});
