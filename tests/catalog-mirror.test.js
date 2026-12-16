/**
 * Stage I1 — Option A durable catalog mirror behind GL_DROP_DURABLE_CATALOG_MIRROR.
 * Synthetic fixtures only; no Postgres, no tw5126 / account:fdd44f8b writes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  CATALOG_MIRROR_KEY,
  CATALOG_MIRROR_MARKER,
  CatalogMirrorError,
  DROP_DURABLE_CATALOG_MIRROR_ENV,
  catalogMirrorCompactionAllowed,
  compactCatalogMirror,
  expandCatalogMirror,
  isProtectedCatalogMirrorOwner,
  jsonEqual,
  resolveDropDurableCatalogMirror,
} from '../src/catalog-mirror.js';
import {selectCatalog} from '../src/catalog-policy.js';
import {empty, ingest} from '../src/model.js';
import {stableStringify} from '../src/shell-chrome.js';
import {
  annotateWorkspaceRead,
  buildWorkspacePutBody,
  fingerprintWorkspaceReferences,
  mergePreservedReferences,
} from '../src/workspace-reference-fingerprint.js';
import {
  exportGarageledgerState,
  planNormalizedWrite,
  savePersonalState,
} from '../server/personal-store.mjs';

const DISPOSABLE_OWNER = 'account:11111111-1111-4111-8111-111111111111';
const FROZEN_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';

function car(id, star = 2) {
  return {
    raw: {carId: id, car: id, locked: false, star, upgStar: 0, evo: false, oc: false, noEip: false},
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

function mergedRows() {
  return {
    alpha: {car_id: 'alpha', rank: 3, raw: {star_profiles: {2: {stats: {nitro: 41.77}}}, conflicts: []}},
    zeta: {car_id: 'zeta', rank: 9, raw: {star_profiles: {}, conflicts: [{path: 'max_stars'}]}},
  };
}

/** Full legacy shape: `catalog` is a distinct deep copy of `catalogViews.merged`, keys reordered. */
function workspace(overrides = {}) {
  const merged = mergedRows();
  const catalog = {
    zeta: {raw: {conflicts: [{path: 'max_stars'}], star_profiles: {}}, rank: 9, car_id: 'zeta'},
    alpha: {raw: {conflicts: [], star_profiles: {2: {stats: {nitro: 41.77}}}}, rank: 3, car_id: 'alpha'},
  };
  return {
    schema: 'garageledger-1',
    cars: [car('alpha', 2)],
    imports: [{at: '2026-12-15T00:00:00.000Z', source: {kind: 'fixture'}}],
    catalog,
    catalogViews: {merged, asec: {alpha: {rank: 4}}, a9: {alpha: {rank: 5}}},
    meta: {policy: 'merged_strict'},
    ...overrides,
  };
}

function legacyFingerprint(state) {
  const material = {catalog: state?.catalog ?? null, catalogViews: state?.catalogViews ?? null};
  return createHash('sha256').update(stableStringify(material)).digest('hex');
}

/** Minimal pg pool double: records SQL params; returns a stored row for FOR UPDATE reads. */
function fakePool({storedState = null, storedRevision = '1'} = {}) {
  const writes = [];
  const client = {
    async query(sql, params = []) {
      if (/FOR UPDATE/.test(sql)) {
        return {rows: storedState ? [{revision: storedRevision, state: storedState}] : []};
      }
      if (/INSERT INTO workspaces/.test(sql)) {
        writes.push(JSON.parse(params[1]));
        return {rows: [{revision: String(Number(params[0]) + 1)}]};
      }
      return {rows: []};
    },
    release() {},
  };
  return {pool: {connect: async () => client}, writes};
}

test('flag defaults off; only the exact string "true" enables it', () => {
  assert.equal(DROP_DURABLE_CATALOG_MIRROR_ENV, 'GL_DROP_DURABLE_CATALOG_MIRROR');
  assert.equal(resolveDropDurableCatalogMirror(), false);
  assert.equal(resolveDropDurableCatalogMirror({}), false);
  assert.equal(resolveDropDurableCatalogMirror(null), false);
  for (const value of ['false', '1', 'TRUE', 'yes', ' true', '']) {
    assert.equal(resolveDropDurableCatalogMirror({GL_DROP_DURABLE_CATALOG_MIRROR: value}), false, value);
  }
  assert.equal(resolveDropDurableCatalogMirror({GL_DROP_DURABLE_CATALOG_MIRROR: 'true'}), true);
});

test('protected personal owners are never compacted, even with the flag on', () => {
  for (const owner of [FROZEN_OWNER, 'account:FDD44F8B-123A', 'tw5126', 'personal-garage-tw5126']) {
    assert.equal(isProtectedCatalogMirrorOwner(owner), true, owner);
    assert.equal(catalogMirrorCompactionAllowed({enabled: true, ownerKey: owner}), false, owner);
  }
  assert.equal(catalogMirrorCompactionAllowed({enabled: false, ownerKey: DISPOSABLE_OWNER}), false);
  assert.equal(catalogMirrorCompactionAllowed({enabled: true, ownerKey: ''}), false);
  assert.equal(catalogMirrorCompactionAllowed({enabled: true, ownerKey: null}), false);
  assert.equal(catalogMirrorCompactionAllowed({enabled: 'true', ownerKey: DISPOSABLE_OWNER}), false);
  assert.equal(catalogMirrorCompactionAllowed({enabled: true, ownerKey: DISPOSABLE_OWNER}), true);
});

test('jsonEqual ignores key order and distinguishes arrays, nulls, and values', () => {
  assert.equal(jsonEqual({a: 1, b: [1, {c: 2}]}, {b: [1, {c: 2}], a: 1}), true);
  assert.equal(jsonEqual({a: [1, 2]}, {a: [2, 1]}), false);
  assert.equal(jsonEqual({a: null}, {a: {}}), false);
  assert.equal(jsonEqual({a: 1}, {a: 1, b: 1}), false);
  assert.equal(jsonEqual([], {}), false);
  assert.equal(jsonEqual({a: '1'}, {a: 1}), false);
});

test('compact omits catalog only when it equals catalogViews.merged, without mutating input', () => {
  const state = workspace();
  const before = JSON.stringify(state);
  const {state: compact, outcome} = compactCatalogMirror(state);
  assert.equal(outcome, 'omitted');
  assert.equal(Object.hasOwn(compact, 'catalog'), false);
  assert.deepEqual(compact[CATALOG_MIRROR_KEY], {...CATALOG_MIRROR_MARKER});
  assert.equal(compact.catalogViews, state.catalogViews);
  assert.equal(compact.cars, state.cars);
  assert.equal(JSON.stringify(state), before);

  assert.equal(compactCatalogMirror(compact).outcome, 'already_omitted');
  assert.equal(compactCatalogMirror(compact).state, compact);

  const drifted = workspace();
  drifted.catalog.alpha = {...drifted.catalog.alpha, rank: 4};
  assert.equal(compactCatalogMirror(drifted).outcome, 'mirror_differs');
  assert.equal(compactCatalogMirror(drifted).state, drifted);

  const extraRow = workspace();
  extraRow.catalog.added = {car_id: 'added'};
  assert.equal(compactCatalogMirror(extraRow).outcome, 'mirror_differs');

  const noViews = workspace();
  delete noViews.catalogViews;
  assert.equal(compactCatalogMirror(noViews).outcome, 'no_merged_view');
  const noMerged = workspace({catalogViews: {asec: {}, a9: {}}});
  assert.equal(compactCatalogMirror(noMerged).outcome, 'no_merged_view');
  assert.equal(compactCatalogMirror({schema: 'garageledger-1', cars: [], imports: []}).outcome, 'no_catalog');
});

test('expand is identity without a marker and rebuilds catalog from merged with one', () => {
  const full = workspace();
  assert.equal(expandCatalogMirror(full), full);
  assert.equal(expandCatalogMirror(null), null);
  assert.equal(expandCatalogMirror(undefined), undefined);

  const {state: compact} = compactCatalogMirror(full);
  const expanded = expandCatalogMirror(compact);
  assert.equal(Object.hasOwn(expanded, CATALOG_MIRROR_KEY), false);
  assert.equal(expanded.catalog, compact.catalogViews.merged);
  assert.deepEqual(expanded.catalog, full.catalog);
  assert.deepEqual(JSON.parse(JSON.stringify(expanded)), JSON.parse(JSON.stringify(full)));

  // A stale marker never hides an explicit catalog.
  const stale = {...full, [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER}};
  assert.equal(expandCatalogMirror(stale).catalog, full.catalog);
});

test('expand fails closed on unknown markers or a missing merged view', () => {
  const {state: compact} = compactCatalogMirror(workspace());
  const future = {...compact, [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER, version: 2}};
  assert.throws(() => expandCatalogMirror(future), (error) => {
    assert.ok(error instanceof CatalogMirrorError);
    assert.equal(error.code, 'UNKNOWN_CATALOG_MIRROR');
    return true;
  });
  const orphan = {...compact, catalogViews: {asec: {}, a9: {}}};
  assert.throws(() => expandCatalogMirror(orphan), (error) => {
    assert.equal(error.code, 'CATALOG_MIRROR_UNRECOVERABLE');
    return true;
  });
});

test('fingerprint parity: compact and full rows hash identically; flag-off hashes are unchanged', async () => {
  const full = workspace();
  const {state: compact} = compactCatalogMirror(full);
  const fullFp = await fingerprintWorkspaceReferences(full);
  assert.equal(fullFp, legacyFingerprint(full));
  assert.equal(await fingerprintWorkspaceReferences(compact), fullFp);
  assert.equal(await fingerprintWorkspaceReferences(JSON.parse(JSON.stringify(compact))), fullFp);
  assert.equal(await fingerprintWorkspaceReferences(expandCatalogMirror(compact)), fullFp);

  for (const state of [
    workspace({catalogViews: undefined}),
    workspace({catalog: {}}),
    {schema: 'garageledger-1', cars: [], imports: [], catalog: {}},
    null,
  ]) {
    assert.equal(await fingerprintWorkspaceReferences(state), legacyFingerprint(state));
  }

  const drifted = workspace();
  drifted.catalog.alpha = {...drifted.catalog.alpha, rank: 4};
  assert.notEqual(await fingerprintWorkspaceReferences(drifted), fullFp);
});

test('omit-save against a compacted stored row keeps the rebuilt catalog and fingerprint', async () => {
  const stored = compactCatalogMirror(workspace()).state;
  const fingerprint = await fingerprintWorkspaceReferences(workspace());
  const incoming = {schema: 'garageledger-1', cars: [car('alpha', 5)], imports: [], meta: {policy: 'asec_only'}};
  const merged = await mergePreservedReferences(incoming, stored, fingerprint);
  assert.equal(Object.hasOwn(merged, CATALOG_MIRROR_KEY), false);
  assert.deepEqual(merged.catalog, workspace().catalog);
  assert.equal(merged.catalogViews, stored.catalogViews);
  assert.equal(merged.cars[0].raw.star, 5);
  assert.equal(await fingerprintWorkspaceReferences(merged), fingerprint);

  const sneaky = {...incoming, [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER}};
  const cleaned = await mergePreservedReferences(sneaky, stored, fingerprint);
  assert.equal(Object.hasOwn(cleaned, CATALOG_MIRROR_KEY), false);

  await assert.rejects(() => mergePreservedReferences(incoming, stored, 'f'.repeat(64)), (error) => {
    assert.equal(error.code, 'REFERENCE_FINGERPRINT_MISMATCH');
    return true;
  });
  const orphan = {...stored, catalogViews: {asec: {}}};
  await assert.rejects(() => mergePreservedReferences(incoming, orphan, fingerprint), (error) => {
    assert.equal(error.code, 'FULL_SAVE_REQUIRED');
    assert.equal(error.status, 409);
    return true;
  });
});

test('GET/export expand compacted rows to the legacy Backup JSON shape', async () => {
  const full = workspace();
  const compact = compactCatalogMirror(full).state;
  const body = await annotateWorkspaceRead({revision: '3', state: compact, store: 'jsonb'}, {exportedAt: 'x'});
  const wire = JSON.parse(JSON.stringify(body));
  assert.deepEqual(wire.state.catalog, full.catalog);
  assert.deepEqual(wire.state.catalogViews, full.catalogViews);
  assert.equal(Object.hasOwn(wire.state, CATALOG_MIRROR_KEY), false);
  assert.equal(wire.reference_fingerprint, await fingerprintWorkspaceReferences(full));

  const fullBody = await annotateWorkspaceRead({revision: '3', state: full, store: 'jsonb'});
  assert.equal(fullBody.state, full);
});

test('hydrate (ingest) rebuilds catalog so selectCatalog callers keep working', () => {
  const full = workspace();
  const compact = compactCatalogMirror(full).state;
  const hydrated = ingest(empty(), JSON.parse(JSON.stringify(compact)));
  assert.equal(Object.hasOwn(hydrated, CATALOG_MIRROR_KEY), false);
  assert.deepEqual(hydrated.catalog, full.catalog);
  assert.notEqual(hydrated.catalog, hydrated.catalogViews.merged);
  assert.deepEqual(selectCatalog(hydrated.catalog, hydrated.catalogViews, 'merged_strict'), full.catalogViews.merged);
  assert.deepEqual(selectCatalog(hydrated.catalog, hydrated.catalogViews, 'asec_only'), full.catalogViews.asec);
  assert.deepEqual(ingest(empty(), full), JSON.parse(JSON.stringify(full)));
});

test('client save envelope is unchanged by the server-only flag', async () => {
  const state = workspace();
  const acknowledged = await fingerprintWorkspaceReferences(state);
  const fullBody = await buildWorkspacePutBody({state, revision: 2});
  assert.deepEqual(fullBody.state, state);
  assert.equal(fullBody.reference_fingerprint, acknowledged);
  const omit = await buildWorkspacePutBody({state, revision: 2, acknowledgedReferenceFingerprint: acknowledged});
  assert.equal(omit.omit_unchanged_references, true);
  assert.equal(Object.hasOwn(omit.state, 'catalog'), false);
  assert.equal(Object.hasOwn(omit.state, CATALOG_MIRROR_KEY), false);
});

test('savePersonalState: flag off persists the full row unchanged', async () => {
  const {pool, writes} = fakePool();
  const state = workspace();
  const saved = await savePersonalState(pool, DISPOSABLE_OWNER, 0, state, 'jsonb');
  assert.equal(saved.catalogMirror, 'disabled');
  assert.deepEqual(writes[0], JSON.parse(JSON.stringify(state)));
  assert.equal(saved.referenceFingerprint, legacyFingerprint(state));
});

test('savePersonalState: flag on drops the mirror for disposable owners only', async () => {
  const state = workspace();
  const fp = legacyFingerprint(state);

  const disposable = fakePool();
  const saved = await savePersonalState(disposable.pool, DISPOSABLE_OWNER, 0, state, 'jsonb', {
    dropDurableCatalogMirror: true,
    profile: true,
  });
  assert.equal(saved.catalogMirror, 'omitted');
  assert.equal(saved.profile.catalog_mirror, 'omitted');
  assert.equal(typeof saved.profile.catalog_mirror_ms, 'number');
  assert.equal(Object.hasOwn(disposable.writes[0], 'catalog'), false);
  assert.deepEqual(disposable.writes[0][CATALOG_MIRROR_KEY], {...CATALOG_MIRROR_MARKER});
  assert.deepEqual(disposable.writes[0].catalogViews, JSON.parse(JSON.stringify(state.catalogViews)));
  assert.equal(saved.referenceFingerprint, fp);

  const frozen = fakePool();
  const frozenSaved = await savePersonalState(frozen.pool, FROZEN_OWNER, 0, state, 'jsonb', {
    dropDurableCatalogMirror: true,
  });
  assert.equal(frozenSaved.catalogMirror, 'disabled');
  assert.deepEqual(frozen.writes[0].catalog, JSON.parse(JSON.stringify(state.catalog)));

  const drifted = workspace();
  drifted.catalog.alpha = {...drifted.catalog.alpha, rank: 4};
  const driftPool = fakePool();
  const driftSaved = await savePersonalState(driftPool.pool, DISPOSABLE_OWNER, 0, drifted, 'jsonb', {
    dropDurableCatalogMirror: true,
  });
  assert.equal(driftSaved.catalogMirror, 'mirror_differs');
  assert.deepEqual(driftPool.writes[0].catalog, JSON.parse(JSON.stringify(drifted.catalog)));
});

test('savePersonalState: omit-save on a compacted row stays compact (flag on) or re-materializes (flag off)', async () => {
  const full = workspace();
  const fp = legacyFingerprint(full);
  const stored = JSON.parse(JSON.stringify(compactCatalogMirror(full).state));
  const slim = {schema: 'garageledger-1', cars: [car('alpha', 4)], imports: [], meta: {policy: 'merged_strict'}};

  const on = fakePool({storedState: stored});
  const savedOn = await savePersonalState(on.pool, DISPOSABLE_OWNER, 1, slim, 'jsonb', {
    omitUnchangedReferences: true,
    referenceFingerprint: fp,
    dropDurableCatalogMirror: true,
  });
  assert.equal(savedOn.catalogMirror, 'omitted');
  assert.equal(savedOn.referenceFingerprint, fp);
  assert.equal(Object.hasOwn(on.writes[0], 'catalog'), false);
  assert.equal(on.writes[0].cars[0].raw.star, 4);

  const off = fakePool({storedState: stored});
  const savedOff = await savePersonalState(off.pool, DISPOSABLE_OWNER, 1, slim, 'jsonb', {
    omitUnchangedReferences: true,
    referenceFingerprint: fp,
  });
  assert.equal(savedOff.catalogMirror, 'disabled');
  assert.equal(savedOff.referenceFingerprint, fp);
  assert.deepEqual(off.writes[0].catalog, JSON.parse(JSON.stringify(full.catalog)));
  assert.equal(Object.hasOwn(off.writes[0], CATALOG_MIRROR_KEY), false);
});

test('savePersonalState rejects an unrecoverable client marker as an invalid snapshot', async () => {
  const {pool, writes} = fakePool();
  const bogus = {schema: 'garageledger-1', cars: [], imports: [], [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER}};
  await assert.rejects(() => savePersonalState(pool, DISPOSABLE_OWNER, 0, bogus, 'jsonb'), (error) => {
    assert.equal(error.code, 'INVALID_SNAPSHOT');
    assert.equal(error.status, 400);
    return true;
  });
  assert.equal(writes.length, 0);
});

test('normalized projection: flag off unchanged; flag on stores the marker and restores the catalog', () => {
  const full = workspace();
  const off = planNormalizedWrite(DISPOSABLE_OWNER, full);
  assert.deepEqual(off.catalog_cache, JSON.parse(JSON.stringify(full.catalog)));
  assert.equal(Object.hasOwn(off.legacy_payload, CATALOG_MIRROR_KEY), false);

  const on = planNormalizedWrite(DISPOSABLE_OWNER, full, {dropCatalogMirror: true});
  assert.deepEqual(on.catalog_cache, {});
  assert.deepEqual(on.legacy_payload[CATALOG_MIRROR_KEY], {...CATALOG_MIRROR_MARKER});
  assert.equal(on.checksum, off.checksum);

  for (const plan of [off, on]) {
    const restored = exportGarageledgerState({
      imports: plan.imports,
      catalog_cache: plan.catalog_cache,
      legacy_payload: plan.legacy_payload,
      vehicles: [],
    });
    assert.deepEqual(restored.catalog, JSON.parse(JSON.stringify(full.catalog)));
    assert.equal(Object.hasOwn(restored, CATALOG_MIRROR_KEY), false);
  }

  const drifted = workspace();
  drifted.catalog.alpha = {...drifted.catalog.alpha, rank: 4};
  const driftPlan = planNormalizedWrite(DISPOSABLE_OWNER, drifted, {dropCatalogMirror: true});
  assert.deepEqual(driftPlan.catalog_cache, JSON.parse(JSON.stringify(drifted.catalog)));
  assert.equal(Object.hasOwn(driftPlan.legacy_payload, CATALOG_MIRROR_KEY), false);
});
