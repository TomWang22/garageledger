/**
 * Stage I5 — GL_WORKSPACE_PINS_ONLY resolver, hard-block, and pins-only projection.
 * Synthetic fixtures only. No Postgres. Does not enable GL_DROP_DURABLE_CATALOG_MIRROR.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  CATALOG_MIRROR_KEY,
  CATALOG_MIRROR_MARKER,
  DROP_DURABLE_CATALOG_MIRROR_ENV,
  jsonEqual,
} from '../src/catalog-mirror.js';
import {providerRowContentSha256} from '../src/catalog-overlays.js';
import {empty, ingest} from '../src/model.js';
import {performanceCatalogContentSha256} from '../src/performance-catalog-release.js';
import {calculateReferenceRank} from '../src/reference-rank.js';
import {stableStringify} from '../src/shell-chrome.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  expandPinsV1,
  hasEmbeddedCatalogTrees,
} from '../src/workspace-reference-pins.js';
import {fingerprintPinsWorkspaceReferences} from '../src/workspace-reference-fingerprint.js';
import {
  WORKSPACE_PINS_ONLY_ENV,
  WORKSPACE_PINS_ONLY_ALLOW_OWNER_ENV,
  assertWorkspacePinsOnlyNotStacked,
  durableCatalogMissing,
  isProtectedPinsOnlyOwner,
  pinsOnlySnapshotAllowed,
  projectPinsOnlyDurableState,
  resolveWorkspacePinsOnly,
  resolveWorkspacePinsOnlyAllowOwner,
  workspacePinsOnlyPersistenceAllowed,
  WorkspacePinsOnlyError,
} from '../src/workspace-pins-only.js';
import {planNormalizedWrite, savePersonalState} from '../server/personal-store.mjs';
import {VENOM_ID, venomTree} from './fixtures/performance-catalog/venom-provider-row.js';
import {
  REPRESENTATIVE_CAR_COUNT,
  buildRepresentative276,
  fakeLoadFromBundle,
  runCalculationParity,
} from './fixtures/performance-catalog/representative-276.js';

const DISPOSABLE_OWNER = 'account:11111111-1111-4111-8111-111111111111';
const FROZEN_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';

function car(revision = 1) {
  return {
    raw: {
      carId: VENOM_ID,
      car: 'Hennessey Venom F5',
      locked: false,
      star: 5,
      upgStar: 0,
      evo: false,
      oc: false,
      noEip: false,
    },
    revision,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

const INSTALLED = {
  top_speed: {stage: 12, common: 8, rare: 4, epic: 1},
  acceleration: {stage: 12, common: 8, rare: 4, epic: 0},
  handling: {stage: 12, common: 8, rare: 4, epic: 0},
  nitro: {stage: 12, common: 8, rare: 4, epic: 0},
};

function calculationFingerprint(reference) {
  const rank = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: INSTALLED,
    selectedProvider: 'a9garage',
  });
  return {
    hex: createHash('sha256').update(stableStringify(rank)).digest('hex'),
    status: rank.status,
    predicted_rank: rank.predicted_rank,
  };
}

function releaseRecord(id, provider, version, body) {
  const sha256 = performanceCatalogContentSha256(body);
  return {
    id,
    provider,
    version,
    sha256,
    kind: 'performance',
    provenance: {kind: 'performance', storage_registration_only: true},
    body,
    content_sha256: sha256,
    has_payload: true,
  };
}

function fakePool(releases) {
  const writes = [];
  let stored = null;
  let storedRevision = '0';
  const client = {
    async query(sql, params = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: []};
      if (sql.includes('set_config')) return {rows: []};
      if (/FOR UPDATE/.test(sql)) {
        return {rows: stored ? [{revision: storedRevision, state: stored}] : []};
      }
      if (sql.includes('INSERT INTO workspaces')) {
        const row = JSON.parse(params[1]);
        writes.push(row);
        stored = row;
        storedRevision = String(Number(params[0]) + 1);
        return {rows: [{revision: storedRevision}]};
      }
      if (sql.includes('sha256 = $2')) {
        const sha = params[1];
        const provider = params[2];
        const hit = releases.find((row) => row.sha256 === sha && row.provider === provider);
        return {rows: hit ? [hit] : []};
      }
      if (sql.includes('r.id = $1')) {
        const id = String(params[0]);
        const provider = params[1];
        const hit = releases.find((row) => row.id === id && row.provider === provider);
        return {rows: hit ? [hit] : []};
      }
      if (sql.includes('WHERE id = $1')) {
        const id = String(params[0]);
        const hit = releases.find((row) => row.id === id);
        return {rows: hit ? [{id: hit.id, provider: hit.provider, kind: hit.kind}] : []};
      }
      throw new Error(`Unexpected SQL in pins-only fake pool: ${sql.slice(0, 240)}`);
    },
    release() {},
  };
  return {
    pool: {connect: async () => client},
    writes,
    stored: () => stored,
  };
}

async function venomBundle() {
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);
  const asec = releaseRecord('910001', 'asec', 'venom-asec', asecBody);
  const a9 = releaseRecord('910002', 'a9garage', 'venom-a9', a9Body);
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: asec.id,
    a9ReleaseId: a9.id,
    asecVersion: asec.version,
    a9Version: a9.version,
  });
  const baseSha = await providerRowContentSha256(views.a9[VENOM_ID]);
  const overlay = {
    [VENOM_ID]: {
      base_provider: 'a9garage',
      base_sha256: baseSha,
      provenance: {
        kind: 'manual_correction',
        at: '2026-12-16T00:00:00.000Z',
        note: 'synthetic venom overlay',
        surgical: {stars: 5, metric: 'nitro', oldValue: 41.77, newValue: 41.09},
      },
      engine: 'catalog-overlays-v1',
    },
  };
  const pins = {
    asec: {release_id: asec.id, sha256: asec.sha256, provider: 'asec'},
    a9: {release_id: a9.id, sha256: a9.sha256, provider: 'a9garage'},
    merged_policy: {id: 'merged_strict', version: 1},
  };
  const load = async (pin) => {
    const hit = [asec, a9].find((row) => row.id === String(pin.release_id) && row.provider === pin.provider);
    if (!hit) return {status: 'missing', release_id: String(pin.release_id), provider: pin.provider};
    return {
      status: 'verified',
      release_id: hit.id,
      provider: hit.provider,
      version: hit.version,
      sha256: hit.sha256,
      kind: hit.kind,
      provenance: hit.provenance,
      body: hit.body,
    };
  };
  const skeleton = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [car(1)],
    imports: [{at: '2026-12-16T00:00:00.000Z', source: {kind: 'fixture'}}],
    reference_pins: pins,
    catalog_overlays: overlay,
    meta: {policy: 'merged_strict'},
  };
  const expanded = await expandPinsV1(skeleton, load);
  const dual = {
    ...skeleton,
    catalog: expanded.catalog,
    catalogViews: expanded.catalogViews,
    performance_release_trees: expanded.performance_release_trees,
    overlay_results: expanded.overlay_results,
  };
  return {releases: [asec, a9], load, skeleton, expanded, dual, overlay};
}

test('pins-only flag defaults off and is not an alias of the catalog mirror flag', () => {
  assert.equal(WORKSPACE_PINS_ONLY_ENV, 'GL_WORKSPACE_PINS_ONLY');
  assert.notEqual(WORKSPACE_PINS_ONLY_ENV, DROP_DURABLE_CATALOG_MIRROR_ENV);
  assert.equal(resolveWorkspacePinsOnly(), false);
  assert.equal(resolveWorkspacePinsOnly({}), false);
  assert.equal(resolveWorkspacePinsOnly(null), false);
  for (const value of ['false', '1', 'TRUE', 'yes', ' true', '']) {
    assert.equal(resolveWorkspacePinsOnly({GL_WORKSPACE_PINS_ONLY: value}), false, value);
  }
  assert.equal(resolveWorkspacePinsOnly({GL_WORKSPACE_PINS_ONLY: 'true'}), true);
  assert.equal(resolveWorkspacePinsOnly({GL_DROP_DURABLE_CATALOG_MIRROR: 'true'}), false);
  assert.equal(resolveWorkspacePinsOnly({
    GL_DROP_DURABLE_CATALOG_MIRROR: 'true',
    GL_WORKSPACE_PINS_ONLY: 'false',
  }), false);
});

test('protected owners are hard-blocked; stacking both flags is refused', () => {
  for (const owner of [FROZEN_OWNER, 'account:FDD44F8B-123A', 'tw5126', 'personal-garage-tw5126']) {
    assert.equal(isProtectedPinsOnlyOwner(owner), true, owner);
    assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: owner}), false, owner);
  }
  assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: false, ownerKey: DISPOSABLE_OWNER}), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: ''}), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: null}), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: 'true', ownerKey: DISPOSABLE_OWNER}), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: DISPOSABLE_OWNER}), true);
  assert.throws(
    () => assertWorkspacePinsOnlyNotStacked({pinsOnly: true, dropDurableCatalogMirror: true}),
    (error) => error instanceof WorkspacePinsOnlyError && error.code === 'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR',
  );
  assert.doesNotThrow(() => assertWorkspacePinsOnlyNotStacked({pinsOnly: true, dropDurableCatalogMirror: false}));
  assert.doesNotThrow(() => assertWorkspacePinsOnlyNotStacked({pinsOnly: false, dropDurableCatalogMirror: true}));
});

test('exact-owner allowlist: only the named protected owner may pins-only; defaults stay hard-blocked', () => {
  assert.equal(WORKSPACE_PINS_ONLY_ALLOW_OWNER_ENV, 'GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER');
  assert.equal(resolveWorkspacePinsOnlyAllowOwner(), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({}), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER: ''}), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER: 'fdd44f8b*'}), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER: 'a,b'}), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER: ' account:x'}), null);
  assert.equal(resolveWorkspacePinsOnlyAllowOwner({GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER: FROZEN_OWNER}), FROZEN_OWNER);

  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: FROZEN_OWNER, allowOwnerExact: FROZEN_OWNER,
  }), true);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: FROZEN_OWNER, allowOwnerExact: 'account:fdd44f8b',
  }), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: 'tw5126', allowOwnerExact: FROZEN_OWNER,
  }), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: 'personal-garage-tw5126', allowOwnerExact: FROZEN_OWNER,
  }), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: DISPOSABLE_OWNER, allowOwnerExact: FROZEN_OWNER,
  }), true);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: false, ownerKey: FROZEN_OWNER, allowOwnerExact: FROZEN_OWNER,
  }), false);
  assert.equal(workspacePinsOnlyPersistenceAllowed({
    enabled: true, ownerKey: FROZEN_OWNER, allowOwnerExact: null,
  }), false);
});

test('projectPinsOnlyDurableState strips embedded trees and leaves legacy rows alone', () => {
  const legacy = {
    schema: 'garageledger-1',
    cars: [car(1)],
    imports: [],
    catalog: {alpha: {car_id: 'alpha'}},
    catalogViews: {merged: {alpha: {car_id: 'alpha'}}, asec: {}, a9: {}},
  };
  const kept = projectPinsOnlyDurableState(legacy);
  assert.equal(kept.outcome, 'not_pins');
  assert.equal(kept.state, legacy);

  const dual = {
    ...legacy,
    workspace_storage: 'pins-v1',
    reference_pins: {asec: {release_id: '1'}},
    catalog_overlays: {alpha: {kept: true}},
    performance_release_trees: {asec: {tree: true}, a9: {}},
    overlay_results: {applied: ['alpha']},
    [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER},
  };
  const before = JSON.stringify(dual);
  const projected = projectPinsOnlyDurableState(dual);
  assert.equal(projected.outcome, 'pins_only');
  assert.equal(JSON.stringify(dual), before);
  assert.equal(Object.hasOwn(projected.state, 'catalog'), false);
  assert.equal(Object.hasOwn(projected.state, 'catalogViews'), false);
  assert.equal(Object.hasOwn(projected.state, 'performance_release_trees'), false);
  assert.equal(Object.hasOwn(projected.state, 'overlay_results'), false);
  assert.equal(Object.hasOwn(projected.state, CATALOG_MIRROR_KEY), false);
  assert.equal(projected.state.workspace_storage, 'pins-v1');
  assert.equal(projected.state.reference_pins, dual.reference_pins);
  assert.equal(projected.state.catalog_overlays, dual.catalog_overlays);
  assert.equal(projected.state.cars, dual.cars);
  assert.equal(durableCatalogMissing(projected.state), true);
  assert.equal(pinsOnlySnapshotAllowed(projected.state, true), true);
  assert.equal(pinsOnlySnapshotAllowed(projected.state, false), false);
});

test('ingest still requires catalog unless pins-only is explicitly allowed', () => {
  const pinsOnly = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [car(1)],
    imports: [],
    reference_pins: {asec: {release_id: '1'}, a9: {release_id: '2'}},
  };
  assert.throws(() => ingest(empty(), pinsOnly), /Invalid backup/);
  const accepted = ingest(empty(), pinsOnly, {allowPinsOnly: true});
  assert.equal(accepted.cars[0].raw.carId, VENOM_ID);
  assert.equal(Object.hasOwn(accepted, 'catalog'), false);
  assert.throws(
    () => ingest(empty(), {...pinsOnly, workspace_storage: undefined, reference_pins: undefined}, {allowPinsOnly: true}),
    /Invalid backup/,
  );
});

test('flag on projects a dual-write save to pins-only; protected owners and stacking are refused', async () => {
  const bundle = await venomBundle();
  const db = fakePool(bundle.releases);
  const before = JSON.stringify(bundle.dual);

  const saved = await savePersonalState(db.pool, DISPOSABLE_OWNER, 0, bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    profile: true,
  });
  assert.equal(saved.revision, '1');
  assert.equal(saved.workspacePinsOnly, 'pins_only');
  assert.equal(saved.profile.workspace_pins_only, 'pins_only');
  assert.equal(saved.profile.catalog_mirror, 'disabled');
  assert.equal(saved.catalogMirror, 'disabled');
  assert.equal(JSON.stringify(bundle.dual), before);
  const durable = db.writes.at(-1);
  assert.equal(hasEmbeddedCatalogTrees(durable), false);
  assert.equal(Object.hasOwn(durable, 'catalog'), false);
  assert.equal(Object.hasOwn(durable, 'catalogViews'), false);
  assert.equal(Object.hasOwn(durable, 'performance_release_trees'), false);
  assert.equal(Object.hasOwn(durable, 'overlay_results'), false);
  assert.equal(durable.workspace_storage, 'pins-v1');
  assert.equal(durable.catalog_overlays[VENOM_ID].provenance.surgical.newValue, 41.09);
  assert.equal(saved.referenceFingerprint, await fingerprintPinsWorkspaceReferences(bundle.dual));

  const expanded = await expandPinsV1(durable, bundle.load);
  assert.equal(jsonEqual(expanded.catalog, bundle.expanded.catalog), true);
  assert.equal(jsonEqual(expanded.catalogViews, bundle.expanded.catalogViews), true);
  assert.deepEqual(expanded.overlay_results.applied, [VENOM_ID]);
  assert.equal(expanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
  const legacyFp = calculationFingerprint(bundle.dual.catalog[VENOM_ID]);
  const pinsFp = calculationFingerprint(expanded.catalog[VENOM_ID]);
  assert.equal(pinsFp.hex, legacyFp.hex);
  assert.equal(pinsFp.status, 'calculated');
  assert.equal(pinsFp.predicted_rank, 4787);
  const hydrated = ingest(empty(), expanded);
  assert.equal(hydrated.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);

  const omitted = await savePersonalState(db.pool, DISPOSABLE_OWNER, 1, {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [car(2)],
    imports: bundle.dual.imports,
    meta: bundle.dual.meta,
    reference_pins: bundle.dual.reference_pins,
    catalog_overlays: bundle.overlay,
  }, 'jsonb', {
    workspacePinsOnly: true,
    omitUnchangedReferences: true,
    referenceFingerprint: saved.referenceFingerprint,
  });
  assert.equal(omitted.revision, '2');
  assert.equal(omitted.workspacePinsOnly, 'pins_only');
  assert.equal(db.writes.at(-1).cars[0].revision, 2);
  assert.equal(Object.hasOwn(db.writes.at(-1), 'catalog'), false);
  assert.equal(db.writes.at(-1).catalog_overlays[VENOM_ID].base_sha256, bundle.overlay[VENOM_ID].base_sha256);

  const slim = {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [car(3)],
    imports: bundle.dual.imports,
    meta: bundle.dual.meta,
    reference_pins: bundle.dual.reference_pins,
    catalog_overlays: bundle.overlay,
  };
  await assert.rejects(
    () => savePersonalState(db.pool, DISPOSABLE_OWNER, 2, slim, 'jsonb', {
      workspacePinsOnly: true,
      omitUnchangedReferences: true,
      referenceFingerprint: 'f'.repeat(64),
    }),
    (error) => error.code === 'REFERENCE_FINGERPRINT_MISMATCH',
  );
  await assert.rejects(
    () => savePersonalState(db.pool, DISPOSABLE_OWNER, 2, slim, 'jsonb', {
      workspacePinsOnly: false,
      omitUnchangedReferences: true,
      referenceFingerprint: saved.referenceFingerprint,
    }),
    (error) => error.code === 'FULL_SAVE_REQUIRED',
  );

  const kept = await savePersonalState(db.pool, DISPOSABLE_OWNER, 0, bundle.dual, 'jsonb', {
    workspacePinsOnly: false,
    profile: true,
  });
  assert.equal(kept.workspacePinsOnly, 'disabled');
  assert.equal(Object.hasOwn(db.writes.at(-1), 'catalog'), true);
  assert.equal(hasEmbeddedCatalogTrees(db.writes.at(-1)), true);

  const protectedSave = await savePersonalState(db.pool, FROZEN_OWNER, 0, bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    profile: true,
  });
  assert.equal(protectedSave.workspacePinsOnly, 'refused');
  assert.equal(protectedSave.profile.workspace_pins_only, 'refused');
  assert.equal(hasEmbeddedCatalogTrees(db.writes.at(-1)), true);
  assert.equal(jsonEqual(db.writes.at(-1).catalog, bundle.dual.catalog), true);

  const tw = await savePersonalState(db.pool, 'tw5126', 0, bundle.dual, 'jsonb', {workspacePinsOnly: true});
  assert.equal(tw.workspacePinsOnly, 'refused');
  assert.equal(Object.hasOwn(db.writes.at(-1), 'catalog'), true);

  const writesBefore = db.writes.length;
  await assert.rejects(
    () => savePersonalState(db.pool, DISPOSABLE_OWNER, 0, bundle.dual, 'jsonb', {
      workspacePinsOnly: true,
      dropDurableCatalogMirror: true,
    }),
    (error) => error.code === 'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR',
  );
  assert.equal(db.writes.length, writesBefore);

  const pinsOnlyPlan = planNormalizedWrite(DISPOSABLE_OWNER, bundle.skeleton, {pinsOnly: true});
  assert.deepEqual(pinsOnlyPlan.catalog_cache, {});
  assert.equal(pinsOnlyPlan.legacy_payload.catalogViews, undefined);
  assert.equal(pinsOnlyPlan.legacy_payload.performance_release_trees, undefined);
  assert.equal(pinsOnlyPlan.legacy_payload.reference_pins.asec.release_id, '910001');
  assert.equal(pinsOnlyPlan.legacy_payload.catalog_overlays[VENOM_ID].provenance.surgical.newValue, 41.09);
  assert.throws(
    () => planNormalizedWrite(DISPOSABLE_OWNER, bundle.dual, {pinsOnly: true, dropCatalogMirror: true}),
    /cannot stack/,
  );
});

test('exact-owner allowlist converts protected owner; wrong allow/owner refused; rollback re-embeds; stale rev conflicts', async () => {
  const bundle = await venomBundle();
  const casPool = (() => {
    const writes = [];
    let stored = null;
    let storedRevision = '0';
    const client = {
      async query(sql, params = []) {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: []};
        if (sql.includes('set_config')) return {rows: []};
        if (/FOR UPDATE/.test(sql)) {
          return {rows: stored ? [{revision: storedRevision, state: stored}] : []};
        }
        if (sql.includes('INSERT INTO workspaces')) {
          const expected = String(params[0]);
          if (stored && storedRevision !== expected) return {rows: []};
          if (!stored && expected !== '0') return {rows: []};
          const row = JSON.parse(params[1]);
          writes.push(row);
          stored = row;
          storedRevision = String(Number(expected) + 1);
          return {rows: [{revision: storedRevision}]};
        }
        if (sql.includes('sha256 = $2')) {
          const sha = params[1];
          const provider = params[2];
          const hit = bundle.releases.find((r) => r.sha256 === sha && r.provider === provider);
          return {rows: hit ? [hit] : []};
        }
        if (sql.includes('r.id = $1')) {
          const id = String(params[0]);
          const provider = params[1];
          const hit = bundle.releases.find((r) => r.id === id && r.provider === provider);
          return {rows: hit ? [hit] : []};
        }
        if (sql.includes('WHERE id = $1')) {
          const id = String(params[0]);
          const hit = bundle.releases.find((r) => r.id === id);
          return {rows: hit ? [{id: hit.id, provider: hit.provider, kind: hit.kind}] : []};
        }
        throw new Error(`Unexpected SQL in allowlist cas pool: ${sql.slice(0, 240)}`);
      },
      release() {},
    };
    return {pool: {connect: async () => client}, writes, revision: () => storedRevision};
  })();

  const refused = await savePersonalState(casPool.pool, FROZEN_OWNER, 0, bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    profile: true,
  });
  assert.equal(refused.workspacePinsOnly, 'refused');
  assert.equal(hasEmbeddedCatalogTrees(casPool.writes.at(-1)), true);

  const converted = await savePersonalState(casPool.pool, FROZEN_OWNER, casPool.revision(), bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    pinsOnlyAllowOwner: FROZEN_OWNER,
    profile: true,
  });
  assert.equal(converted.workspacePinsOnly, 'pins_only');
  assert.equal(hasEmbeddedCatalogTrees(casPool.writes.at(-1)), false);
  assert.equal(Object.hasOwn(casPool.writes.at(-1), 'catalog'), false);

  const other = fakePool(bundle.releases);
  const wrongOwnerAllow = await savePersonalState(other.pool, 'tw5126', 0, bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    pinsOnlyAllowOwner: FROZEN_OWNER,
    profile: true,
  });
  assert.equal(wrongOwnerAllow.workspacePinsOnly, 'refused');
  assert.equal(hasEmbeddedCatalogTrees(other.writes.at(-1)), true);

  const wrongAllow = await savePersonalState(casPool.pool, FROZEN_OWNER, casPool.revision(), bundle.dual, 'jsonb', {
    workspacePinsOnly: true,
    pinsOnlyAllowOwner: 'account:someone-else-0000-0000-0000-000000000000',
    profile: true,
  });
  assert.equal(wrongAllow.workspacePinsOnly, 'refused');
  assert.equal(hasEmbeddedCatalogTrees(casPool.writes.at(-1)), true);

  await assert.rejects(
    () => savePersonalState(casPool.pool, FROZEN_OWNER, '0', bundle.dual, 'jsonb', {
      workspacePinsOnly: true,
      pinsOnlyAllowOwner: FROZEN_OWNER,
    }),
    (error) => error.code === 'REVISION_CONFLICT',
  );

  const legacy = {
    schema: 'garageledger-1',
    cars: bundle.dual.cars,
    imports: bundle.dual.imports,
    meta: bundle.dual.meta,
    catalog: bundle.dual.catalog,
    catalogViews: bundle.dual.catalogViews,
  };
  const rolled = await savePersonalState(casPool.pool, FROZEN_OWNER, casPool.revision(), legacy, 'jsonb', {
    workspacePinsOnly: true,
    pinsOnlyAllowOwner: FROZEN_OWNER,
    profile: true,
  });
  assert.equal(rolled.workspacePinsOnly, 'not_pins');
  assert.equal(hasEmbeddedCatalogTrees(casPool.writes.at(-1)), true);
  assert.equal(Object.hasOwn(casPool.writes.at(-1), 'catalog'), true);
  assert.equal(Object.hasOwn(casPool.writes.at(-1), 'reference_pins'), false);
});

test('expand(pins-only projection of the 276 fixture) matches legacy calculation parity', {timeout: 180_000}, async () => {
  const bundle = buildRepresentative276();
  const projected = projectPinsOnlyDurableState(bundle.states.dual);
  assert.equal(projected.outcome, 'pins_only');
  assert.equal(hasEmbeddedCatalogTrees(projected.state), false);
  assert.equal(hasEmbeddedCatalogTrees(bundle.states.dual), true);
  const report = await runCalculationParity({
    ...bundle,
    states: {...bundle.states, pinsOnly: projected.state},
  }, fakeLoadFromBundle(bundle));
  assert.equal(report.ok, true, JSON.stringify({
    matched: report.matched,
    total: report.total,
    catalog_equal: report.catalog_equal,
    dual_write_catalog_equal: report.dual_write_catalog_equal,
    failures: report.failures,
    shelby_evo: report.shelby_evo,
  }));
  assert.equal(report.matched, REPRESENTATIVE_CAR_COUNT);
  assert.equal(report.catalog_equal, true);
  assert.equal(report.dual_write_catalog_equal, true);
});
