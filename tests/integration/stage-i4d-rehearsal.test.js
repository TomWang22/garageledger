/**
 * Stage I4d — one disposable PG 5556 rehearsal.
 *
 * Migrate legacy → dual-write, restore across schemas (sha remap and
 * register-from-trees), fail closed on a missing release and recover by
 * re-importing the identical sha, exercise client tab guards plus revision
 * CAS, roll back by an explicit expanded legacy save, and restart the API.
 *
 * Composes existing helpers. Does not implement GL_WORKSPACE_PINS_ONLY.
 * Never connects to tw5126, account fdd44f8b, or ports 5544 / 5545.
 *
 * Skipped unless GL_DB_PASSWORD is set and GL_DB_PORT=5556.
 * Refuses to load when either storage flag is the string "true", or when
 * GL_DB_PORT is 5544 or 5545, before any connection is opened.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  DISPOSABLE_PG_PORT,
  findPerformanceCatalogReleaseBySha,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {readPersonalState, savePersonalState} from '../../server/personal-store.mjs';
import {projectDurableWorkspacePersistence} from '../../src/expand-durable-workspace.js';
import {empty, ingest} from '../../src/model.js';
import {assertConcurrencyGuardsForMutation} from '../../src/workspace-concurrency-guards.js';
import {
  createHttpPerformanceReleaseLoader,
  hydrateWorkspaceForClient,
} from '../../src/workspace-client-hydrate.js';
import {deriveCatalogViewsFromPerformanceTrees} from '../../src/workspace-reference-pins.js';
import {VENOM_ID, venomTree} from '../fixtures/performance-catalog/venom-provider-row.js';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';

const VENOM_NITRO = 41.77;
const FOREIGN_ASEC_ID = '999001';
const FOREIGN_A9_ID = '999002';
const FROZEN_IDS = ['fdd44f8b', 'tw5126'];
const FORBIDDEN_PORTS = new Set(['5544', '5545']);
const MERGED_POLICY = {id: 'merged_strict', version: 1};

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const evidenceDir = join(repoRoot, 'docs/superpowers/evidence/stage-i4d-integrated-rehearsal');
const evidencePath = join(evidenceDir, 'rehearsal.json');

if (process.env.GL_WORKSPACE_PINS_ONLY === 'true' || process.env.GL_DROP_DURABLE_CATALOG_MIRROR === 'true') {
  throw new Error('Stage I4d refuses to run with GL_WORKSPACE_PINS_ONLY or GL_DROP_DURABLE_CATALOG_MIRROR enabled');
}
if (FORBIDDEN_PORTS.has(String(process.env.GL_DB_PORT || ''))) {
  throw new Error(`Stage I4d refuses port ${process.env.GL_DB_PORT}`);
}

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === DISPOSABLE_PG_PORT;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');

function assertNotFrozen(value) {
  const text = String(value);
  for (const id of FROZEN_IDS) {
    assert.equal(text.includes(id), false);
  }
}

function assertLoopbackApi(base) {
  const url = new URL(base);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(FORBIDDEN_PORTS.has(url.port), false);
  assert.notEqual(url.port, String(DISPOSABLE_PG_PORT));
  return Number(url.port);
}

function disposableTarget(schema) {
  return {
    port: DISPOSABLE_PG_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    schema,
    allowDisposableWrite: true,
  };
}

function venomCar(star = 5) {
  return {
    raw: {
      carId: VENOM_ID,
      car: 'Hennessey Venom F5',
      locked: false,
      star,
      upgStar: 0,
      evo: false,
      oc: false,
      noEip: false,
    },
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

function pinPair(asec, a9) {
  return {
    asec: {release_id: String(asec.release_id), sha256: asec.sha256, provider: 'asec'},
    a9: {release_id: String(a9.release_id), sha256: a9.sha256, provider: 'a9garage'},
    merged_policy: MERGED_POLICY,
  };
}

function legacyState(views, star = 5) {
  return {
    schema: 'garageledger-1',
    cars: [venomCar(star)],
    imports: [],
    catalog: views.merged,
    catalogViews: views,
    meta: {policy: 'merged_strict'},
  };
}

function providerNitro(state, key) {
  const row = state?.catalogViews?.[key]?.[VENOM_ID];
  return row?.raw?.star_profiles?.[5]?.stats?.nitro ?? null;
}

function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '')
    .split(/,(?=[^;]+?=)/)
    .map((entry) => entry.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function expectJson(response, status) {
  const text = await response.text();
  assert.equal(response.status, status, text.slice(0, 500));
  return text ? JSON.parse(text) : null;
}

function putWorkspace(base, owner, body) {
  return fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      cookie: owner.cookie,
      'X-CSRF-Token': owner.csrf,
    },
    body: JSON.stringify(body),
  });
}

function getWorkspace(base, owner) {
  return fetch(`${base}/workspace`, {headers: {cookie: owner.cookie}});
}

async function createOwner(base) {
  const username = `i4d_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  const created = await expectJson(bootstrap, 201);
  const cookie = cookieFromResponse(bootstrap);
  const me = await expectJson(await fetch(`${base}/auth/me`, {headers: {cookie}}), 200);
  assert.equal(me.ownerKey, created.ownerKey);
  assertNotFrozen(me.ownerKey);
  return {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username, password};
}

async function login(base, owner) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username: owner.username, password: owner.password}),
  });
  await expectJson(response, 200);
  const cookie = cookieFromResponse(response);
  const me = await expectJson(await fetch(`${base}/auth/me`, {headers: {cookie}}), 200);
  assert.equal(me.ownerKey, owner.ownerKey);
  return {...owner, cookie, csrf: me.csrfToken};
}

async function withClient(pool, fn) {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function openPerfSchema() {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(sql('006_evo_catalog_publication.sql'));
    await db.pool.query(sql('007_evo_pointer_deactivate.sql'));
    await db.pool.query(sql('008_performance_catalog_releases.sql'));
    assert.equal(db.schema.startsWith('gl_account_test_'), true);
    assertNotFrozen(db.schema);
    return db;
  } catch (error) {
    await db.drop();
    throw error;
  }
}

async function registerTree(pool, schema, provider, version, body) {
  return withClient(pool, (client) => registerPerformanceCatalogRelease(client, {
    provider,
    version,
    sourceUrl: `fixture://i4d/${provider}/${version}`,
    body,
  }, disposableTarget(schema)));
}

async function performanceReleaseCount(pool) {
  const {rows} = await pool.query(
    `SELECT count(*)::int AS n FROM catalog_releases WHERE kind = 'performance'`,
  );
  return rows[0].n;
}

async function evoPointerCount(pool) {
  const {rows} = await pool.query(`SELECT count(*)::int AS n FROM evo_reference_pointers`);
  return rows[0].n;
}

async function workspaceRevision(pool, ownerKey) {
  const {rows} = await pool.query(
    `SELECT revision::text AS revision FROM workspaces WHERE id = $1`,
    [ownerKey],
  );
  return rows[0]?.revision ?? null;
}

async function durableSummary(pool, ownerKey) {
  const {rows} = await pool.query(
    `SELECT revision::text AS revision,
            (state ? 'catalog') AS has_catalog,
            (state ? 'reference_pins') AS has_pins,
            state->>'workspace_storage' AS workspace_storage,
            state->'cars'->0->'raw'->>'star' AS star
       FROM workspaces WHERE id = $1`,
    [ownerKey],
  );
  return rows[0] ?? null;
}

async function readExpanded(pool, ownerKey) {
  return withClient(pool, (client) => readPersonalState(client, ownerKey, 'jsonb'));
}

function sideOwner(schema, label) {
  const ownerKey = `account:i4d-${label}-${schema.slice(-8)}`;
  assertNotFrozen(ownerKey);
  return ownerKey;
}

test('I4d integrated rehearsal on disposable 5556', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
  timeout: 180_000,
}, async () => {
  const asecBody = venomTree('asec', VENOM_NITRO);
  const a9Body = venomTree('a9garage', VENOM_NITRO);
  const opened = [];
  const trace = [];
  const apiPorts = [];
  let api = null;
  const mark = (step, detail) => {
    trace.push({step, ...detail});
  };

  try {
    const primary = await openPerfSchema();
    opened.push(primary);
    api = await startApi(primary.schema);
    apiPorts.push(assertLoopbackApi(api.base));
    let owner = await createOwner(api.base);

    const asec = await registerTree(primary.pool, primary.schema, 'asec', 'i4d-venom-asec', asecBody);
    const a9 = await registerTree(primary.pool, primary.schema, 'a9garage', 'i4d-venom-a9', a9Body);
    assert.equal(asec.status, 'registered');
    assert.equal(a9.status, 'registered');
    const releasesAfterRegister = await performanceReleaseCount(primary.pool);
    assert.equal(releasesAfterRegister, 2);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, MERGED_POLICY, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: asec.version,
      a9Version: a9.version,
    });
    const pins = pinPair(asec, a9);
    const legacy = legacyState(views);
    const dual = {
      ...legacyState(views),
      workspace_storage: 'pins-v1',
      reference_pins: pins,
      performance_release_trees: {asec: asecBody, a9: a9Body},
    };

    const created = await expectJson(await putWorkspace(api.base, owner, {revision: 0, state: legacy}), 200);
    mark('legacy_save', {revision: created.revision, workspace_storage: null});
    const legacyGot = await expectJson(await getWorkspace(api.base, owner), 200);
    assert.equal(legacyGot.revision, created.revision);
    assert.equal(Object.hasOwn(legacyGot.state, 'workspace_storage'), false);
    assert.equal(providerNitro(legacyGot.state, 'a9'), VENOM_NITRO);

    const dualSaved = await expectJson(await putWorkspace(api.base, owner, {
      revision: created.revision,
      state: dual,
    }), 200);
    mark('dual_write', {revision: dualSaved.revision, workspace_storage: 'pins-v1'});
    const dualGot = await expectJson(await getWorkspace(api.base, owner), 200);
    assert.equal(dualGot.revision, dualSaved.revision);
    assert.equal(dualGot.state.workspace_storage, 'pins-v1');
    assert.deepEqual(dualGot.state.catalog, legacyGot.state.catalog);
    assert.deepEqual(dualGot.state.catalogViews, legacyGot.state.catalogViews);
    assert.deepEqual(dualGot.state.cars, legacyGot.state.cars);
    assert.equal(providerNitro(dualGot.state, 'asec'), VENOM_NITRO);
    assert.equal(providerNitro(dualGot.state, 'a9'), VENOM_NITRO);
    assert.equal(dualGot.state.reference_pins.asec.sha256, asec.sha256);
    assert.equal(dualGot.state.reference_pins.a9.sha256, a9.sha256);
    const dualDurable = await durableSummary(primary.pool, owner.ownerKey);
    assert.equal(dualDurable.has_catalog, true);
    assert.equal(dualDurable.has_pins, true);
    assert.equal(dualDurable.workspace_storage, 'pins-v1');
    mark('expand_parity', {
      revision: dualGot.revision,
      catalog_equal: true,
      asec_nitro: providerNitro(dualGot.state, 'asec'),
      a9_nitro: providerNitro(dualGot.state, 'a9'),
    });

    const portable = structuredClone(dualGot.state);
    portable.reference_pins = pinPair(
      {release_id: FOREIGN_ASEC_ID, sha256: asec.sha256},
      {release_id: FOREIGN_A9_ID, sha256: a9.sha256},
    );
    portable.performance_release_trees = {asec: asecBody, a9: a9Body};
    delete portable.overlay_results;

    const remapDb = await openPerfSchema();
    opened.push(remapDb);
    const remapAsec = await registerTree(remapDb.pool, remapDb.schema, 'asec', 'i4d-remap-asec', asecBody);
    const remapA9 = await registerTree(remapDb.pool, remapDb.schema, 'a9garage', 'i4d-remap-a9', a9Body);
    assert.equal(remapAsec.sha256, asec.sha256);
    assert.equal(remapA9.sha256, a9.sha256);
    const remapOwner = sideOwner(remapDb.schema, 'remap');
    const remapSaved = await savePersonalState(remapDb.pool, remapOwner, 0, structuredClone(portable), 'jsonb');
    assert.equal(remapSaved.revision, '1');
    const remapRead = await readExpanded(remapDb.pool, remapOwner);
    assert.equal(remapRead.state.reference_pins.asec.release_id, remapAsec.release_id);
    assert.equal(remapRead.state.reference_pins.a9.release_id, remapA9.release_id);
    assert.notEqual(remapRead.state.reference_pins.asec.release_id, FOREIGN_ASEC_ID);
    assert.equal(providerNitro(remapRead.state, 'a9'), VENOM_NITRO);
    assert.equal(await evoPointerCount(remapDb.pool), 0);
    mark('cross_schema_sha_remap', {
      schema: remapDb.schema,
      revision: remapRead.revision,
      asec_release_id: remapRead.state.reference_pins.asec.release_id,
      evo_reference_pointers: 0,
    });

    const registerDb = await openPerfSchema();
    opened.push(registerDb);
    const registerOwner = sideOwner(registerDb.schema, 'register');
    const registerSaved = await savePersonalState(
      registerDb.pool,
      registerOwner,
      0,
      structuredClone(portable),
      'jsonb',
      {performanceCatalogTarget: disposableTarget(registerDb.schema)},
    );
    assert.equal(registerSaved.revision, '1');
    assert.equal(await performanceReleaseCount(registerDb.pool), 2);
    const registerRead = await readExpanded(registerDb.pool, registerOwner);
    assert.notEqual(registerRead.state.reference_pins.asec.release_id, FOREIGN_ASEC_ID);
    assert.equal(registerRead.state.reference_pins.asec.sha256, asec.sha256);
    assert.equal(registerRead.state.reference_pins.a9.sha256, a9.sha256);
    assert.equal(providerNitro(registerRead.state, 'a9'), VENOM_NITRO);
    assert.equal(registerRead.state.cars[0].raw.carId, VENOM_ID);
    assert.equal(await evoPointerCount(registerDb.pool), 0);
    mark('cross_schema_register_from_trees', {
      schema: registerDb.schema,
      revision: registerRead.revision,
      release_count: 2,
      evo_reference_pointers: 0,
    });

    const recoveryDb = await openPerfSchema();
    opened.push(recoveryDb);
    const recoveryOwner = sideOwner(recoveryDb.schema, 'recover');
    const recoveryLegacy = await savePersonalState(
      recoveryDb.pool,
      recoveryOwner,
      0,
      structuredClone(legacy),
      'jsonb',
    );
    assert.equal(recoveryLegacy.revision, '1');
    const absent = await withClient(recoveryDb.pool, (client) => findPerformanceCatalogReleaseBySha(client, {
      sha256: asec.sha256,
      provider: 'asec',
    }));
    assert.equal(absent.status, 'missing');
    const missingPins = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [venomCar()],
      imports: [],
      meta: {policy: 'merged_strict'},
      reference_pins: pinPair(
        {release_id: FOREIGN_ASEC_ID, sha256: asec.sha256},
        {release_id: FOREIGN_A9_ID, sha256: a9.sha256},
      ),
    };
    const revisionBeforeMiss = await workspaceRevision(recoveryDb.pool, recoveryOwner);
    await assert.rejects(
      () => savePersonalState(recoveryDb.pool, recoveryOwner, revisionBeforeMiss, missingPins, 'jsonb'),
      (err) => err.code === 'missing_release',
    );
    assert.equal(await workspaceRevision(recoveryDb.pool, recoveryOwner), revisionBeforeMiss);
    assert.equal(await performanceReleaseCount(recoveryDb.pool), 0);
    mark('missing_release', {
      schema: recoveryDb.schema,
      code: 'missing_release',
      revision: revisionBeforeMiss,
      revision_unchanged: true,
    });

    const reAsec = await registerTree(recoveryDb.pool, recoveryDb.schema, 'asec', 'i4d-reimport-asec', asecBody);
    const reA9 = await registerTree(recoveryDb.pool, recoveryDb.schema, 'a9garage', 'i4d-reimport-a9', a9Body);
    assert.equal(reAsec.status, 'registered');
    assert.equal(reA9.status, 'registered');
    assert.equal(reAsec.sha256, asec.sha256);
    assert.equal(reA9.sha256, a9.sha256);
    const found = await withClient(recoveryDb.pool, (client) => findPerformanceCatalogReleaseBySha(client, {
      sha256: asec.sha256,
      provider: 'asec',
    }));
    assert.equal(found.status, 'verified');
    assert.equal(found.release_id, reAsec.release_id);
    assert.equal(found.sha256, asec.sha256);
    const recovered = await savePersonalState(
      recoveryDb.pool,
      recoveryOwner,
      revisionBeforeMiss,
      missingPins,
      'jsonb',
    );
    assert.equal(recovered.revision, '2');
    const recoveredRead = await readExpanded(recoveryDb.pool, recoveryOwner);
    assert.equal(recoveredRead.state.reference_pins.asec.release_id, reAsec.release_id);
    assert.equal(recoveredRead.state.reference_pins.a9.release_id, reA9.release_id);
    assert.equal(recoveredRead.state.reference_pins.asec.sha256, asec.sha256);
    assert.equal(providerNitro(recoveredRead.state, 'a9'), VENOM_NITRO);
    assert.equal(providerNitro(recoveredRead.state, 'asec'), VENOM_NITRO);
    assert.equal(await evoPointerCount(recoveryDb.pool), 0);
    assert.equal(await performanceReleaseCount(recoveryDb.pool), 2);
    mark('reimport_identical_sha', {
      schema: recoveryDb.schema,
      revision: recovered.revision,
      asec_sha256: reAsec.sha256,
      asec_release_id: reAsec.release_id,
      evo_reference_pointers: 0,
    });

    const dualRevision = dualSaved.revision;
    const dualFingerprint = dualSaved.reference_fingerprint;
    assert.throws(
      () => assertConcurrencyGuardsForMutation({
        expectedRevision: dualRevision,
        actualRevision: dualRevision,
        expectedFingerprint: dualFingerprint,
        actualFingerprint: dualFingerprint,
        openTabCount: 2,
      }),
      (err) => err.code === 'CONCURRENCY_GUARD_BLOCKED' && err.guard.reasons.includes('concurrent_tabs'),
    );
    const singleTab = assertConcurrencyGuardsForMutation({
      expectedRevision: dualRevision,
      actualRevision: dualRevision,
      expectedFingerprint: dualFingerprint,
      actualFingerprint: dualFingerprint,
      openTabCount: 1,
    });
    assert.equal(singleTab.ok, true);
    assert.equal(singleTab.clean_working_copy_proven, true);
    mark('concurrency_guards', {
      open_tab_count_2: 'blocked',
      open_tab_count_1: 'allowed',
      server_enforces_open_tab_count: false,
    });

    // PUT /workspace has no tab argument. A body field named openTabCount is ignored.
    const ignoredTabs = await expectJson(await putWorkspace(api.base, owner, {
      revision: dualRevision,
      state: dual,
      openTabCount: 2,
    }), 200);
    assert.equal(Number(ignoredTabs.revision), Number(dualRevision) + 1);
    mark('server_ignored_open_tab_count', {revision: ignoredTabs.revision, sent_open_tab_count: 2});

    const stale = await expectJson(await putWorkspace(api.base, owner, {
      revision: dualRevision,
      state: dual,
    }), 409);
    assert.equal(stale.code, 'REVISION_CONFLICT');
    const afterStale = await expectJson(await getWorkspace(api.base, owner), 200);
    assert.equal(afterStale.revision, ignoredTabs.revision);
    assert.deepEqual(afterStale.state.catalog, legacyGot.state.catalog);
    mark('stale_revision', {
      code: 'REVISION_CONFLICT',
      rejected_revision: dualRevision,
      revision: afterStale.revision,
    });

    const releasesBeforeRollback = await performanceReleaseCount(primary.pool);
    assert.equal(releasesBeforeRollback, releasesAfterRegister);
    const rolled = {
      schema: 'garageledger-1',
      cars: afterStale.state.cars,
      imports: afterStale.state.imports,
      catalog: afterStale.state.catalog,
      catalogViews: afterStale.state.catalogViews,
      meta: afterStale.state.meta ?? {policy: 'merged_strict'},
    };
    assert.equal(Object.hasOwn(rolled, 'workspace_storage'), false);
    assert.equal(Object.hasOwn(rolled, 'reference_pins'), false);
    const rollbackSaved = await expectJson(await putWorkspace(api.base, owner, {
      revision: afterStale.revision,
      state: rolled,
    }), 200);
    const releasesAfterRollback = await performanceReleaseCount(primary.pool);
    assert.equal(releasesAfterRollback, releasesBeforeRollback);
    const rollbackDurable = await durableSummary(primary.pool, owner.ownerKey);
    assert.equal(rollbackDurable.revision, rollbackSaved.revision);
    assert.equal(rollbackDurable.has_catalog, true);
    assert.equal(rollbackDurable.has_pins, false);
    assert.equal(rollbackDurable.workspace_storage, null);
    mark('rollback_expanded_legacy', {
      revision: rollbackSaved.revision,
      release_count: releasesAfterRollback,
      workspace_storage: null,
    });

    await api.stop();
    api = null;
    api = await startApi(primary.schema);
    apiPorts.push(assertLoopbackApi(api.base));
    owner = await login(api.base, owner);
    const afterRestart = await expectJson(await getWorkspace(api.base, owner), 200);
    assert.equal(afterRestart.revision, rollbackSaved.revision);
    assert.equal(Object.hasOwn(afterRestart.state, 'workspace_storage'), false);
    assert.equal(Object.hasOwn(afterRestart.state, 'reference_pins'), false);
    assert.deepEqual(afterRestart.state.catalog, legacyGot.state.catalog);
    assert.deepEqual(afterRestart.state.catalogViews, legacyGot.state.catalogViews);
    assert.equal(providerNitro(afterRestart.state, 'a9'), VENOM_NITRO);
    assert.equal(afterRestart.state.cars[0].raw.carId, VENOM_ID);
    mark('restart_get_expanded_legacy', {
      api_port: apiPorts.at(-1),
      revision: afterRestart.revision,
      workspace_storage: null,
    });

    const pinsOnly = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [venomCar(5)],
      imports: afterRestart.state.imports,
      meta: afterRestart.state.meta ?? {policy: 'merged_strict'},
      reference_pins: pins,
    };
    assert.throws(() => ingest(empty(), pinsOnly), /Invalid backup/);
    const pinsSaved = await savePersonalState(
      primary.pool,
      owner.ownerKey,
      afterRestart.revision,
      pinsOnly,
      'jsonb',
    );
    const pinsDurable = await durableSummary(primary.pool, owner.ownerKey);
    assert.equal(pinsDurable.revision, pinsSaved.revision);
    assert.equal(pinsDurable.has_catalog, false);
    assert.equal(pinsDurable.has_pins, true);
    assert.equal(pinsDurable.workspace_storage, 'pins-v1');
    assert.equal(await performanceReleaseCount(primary.pool), releasesAfterRegister);
    mark('pins_only_save', {
      revision: pinsSaved.revision,
      durable_has_catalog: false,
      workspace_storage: 'pins-v1',
    });

    const storedPins = await withClient(primary.pool, async (client) => {
      const {rows} = await client.query(`SELECT state FROM workspaces WHERE id = $1`, [owner.ownerKey]);
      return rows[0].state;
    });
    const expandedPins = await readExpanded(primary.pool, owner.ownerKey);
    assert.equal(providerNitro(expandedPins.state, 'a9'), VENOM_NITRO);
    const working = structuredClone(expandedPins.state);
    working.cars[0].raw.star = 4;
    const projected = projectDurableWorkspacePersistence(storedPins, working);
    assert.equal(projected.workspace_storage, 'pins-v1');
    assert.equal(Object.hasOwn(projected, 'catalog'), false);
    assert.equal(Object.hasOwn(projected, 'catalogViews'), false);
    assert.equal(projected.cars[0].raw.star, 4);
    assert.deepEqual(projected.reference_pins, storedPins.reference_pins);
    const projectedSaved = await savePersonalState(
      primary.pool,
      owner.ownerKey,
      pinsSaved.revision,
      projected,
      'jsonb',
    );
    const projectedDurable = await durableSummary(primary.pool, owner.ownerKey);
    assert.equal(projectedDurable.revision, projectedSaved.revision);
    assert.equal(projectedDurable.has_catalog, false);
    assert.equal(projectedDurable.workspace_storage, 'pins-v1');
    assert.equal(projectedDurable.star, '4');
    assert.equal(await performanceReleaseCount(primary.pool), releasesAfterRegister);
    mark('pins_only_shape', {
      revision: projectedSaved.revision,
      http_put: 'out_of_scope_ingest_requires_catalog',
      store: 'jsonb',
      durable_has_catalog: false,
      star: 4,
    });

    await api.stop();
    api = null;
    api = await startApi(primary.schema);
    apiPorts.push(assertLoopbackApi(api.base));
    owner = await login(api.base, owner);
    const pinsRestart = await expectJson(await getWorkspace(api.base, owner), 200);
    assert.equal(pinsRestart.revision, projectedSaved.revision);
    assert.equal(pinsRestart.state.workspace_storage, 'pins-v1');
    assert.equal(pinsRestart.state.cars[0].raw.star, 4);
    assert.equal(pinsRestart.state.catalog, undefined);
    assert.equal(pinsRestart.state.catalogViews, undefined);
    const pinsRestartExpanded = await hydrateWorkspaceForClient(
      pinsRestart.state,
      createHttpPerformanceReleaseLoader({apiBase: api.base}),
    );
    assert.equal(providerNitro(pinsRestartExpanded, 'a9'), VENOM_NITRO);
    assert.ok(pinsRestartExpanded.catalog[VENOM_ID]);
    const pinsRestartDurable = await durableSummary(primary.pool, owner.ownerKey);
    assert.equal(pinsRestartDurable.has_catalog, false);
    assert.equal(pinsRestartDurable.workspace_storage, 'pins-v1');
    assert.equal(await evoPointerCount(primary.pool), 0);
    mark('restart_get_thin_pins', {
      api_port: apiPorts.at(-1),
      revision: pinsRestart.revision,
      get_has_catalog: false,
      hydrated_has_catalog: true,
      durable_has_catalog: false,
      evo_reference_pointers: 0,
    });

    const evidence = {
      stage: 'I4d',
      generated_at: new Date().toISOString(),
      head: execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: repoRoot, encoding: 'utf8'}).trim(),
      node: process.version,
      flags: {
        GL_WORKSPACE_PINS_ONLY: process.env.GL_WORKSPACE_PINS_ONLY ?? null,
        GL_DROP_DURABLE_CATALOG_MIRROR: process.env.GL_DROP_DURABLE_CATALOG_MIRROR ?? null,
        enabled_by_rehearsal: false,
      },
      ports: {
        postgres: DISPOSABLE_PG_PORT,
        api: apiPorts,
      },
      ports_touched: [DISPOSABLE_PG_PORT],
      forbidden_ports: [5544, 5545],
      frozen_ids: FROZEN_IDS,
      frozen_ids_touched: false,
      schemas: opened.map((db) => db.schema),
      release_counts: {
        primary_after_register: releasesAfterRegister,
        primary_before_rollback: releasesBeforeRollback,
        primary_after_rollback: releasesAfterRollback,
        primary_after_pins_only: await performanceReleaseCount(primary.pool),
        remap_schema: await performanceReleaseCount(remapDb.pool),
        register_from_trees_schema: await performanceReleaseCount(registerDb.pool),
        recovery_schema: await performanceReleaseCount(recoveryDb.pool),
      },
      evo_reference_pointers: {
        primary: await evoPointerCount(primary.pool),
        remap: await evoPointerCount(remapDb.pool),
        register_from_trees: await evoPointerCount(registerDb.pool),
        recovery: await evoPointerCount(recoveryDb.pool),
      },
      expand_parity: {
        catalog_equal: true,
        asec_nitro: VENOM_NITRO,
        a9_nitro: VENOM_NITRO,
      },
      concurrency: {
        open_tab_count_2: 'blocked',
        open_tab_count_1: 'allowed',
        server_enforces_open_tab_count: false,
        stale_revision: 'REVISION_CONFLICT',
      },
      rollback: {
        method: 'explicit expanded legacy save; workspace_storage and reference_pins omitted',
        get_after_restart: 'expanded_legacy',
        release_count_unchanged: releasesAfterRollback === releasesBeforeRollback,
      },
      pins_only_shape: {
        http_put: 'out_of_scope_ingest_requires_catalog',
        save_path: 'savePersonalState jsonb',
        projection: 'projectDurableWorkspacePersistence',
        durable_has_catalog: false,
        get_after_restart_has_catalog: false,
      },
      revision_trace: trace,
    };
    mkdirSync(evidenceDir, {recursive: true});
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  } finally {
    if (api) await api.stop();
    for (const db of opened.reverse()) {
      await db.drop();
    }
  }
});
