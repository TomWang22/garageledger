/**
 * Disposable PG 5556: GL_DROP_DURABLE_CATALOG_MIRROR on a fresh isolated schema.
 * Never touches tw5126, account:fdd44f8b, 5545, or 5544.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {CATALOG_MIRROR_KEY} from '../../src/catalog-mirror.js';
import {fingerprintWorkspaceReferences} from '../../src/workspace-reference-fingerprint.js';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';

const FROZEN_ACCOUNT = 'fdd44f8b';

function car(id, star) {
  return {
    raw: {carId: id, car: id, locked: false, star, upgStar: 0, evo: false, oc: false, noEip: false},
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    parts: {top_speed: {stage: 1, epic: 0}},
    evoParts: {},
    active: true,
  };
}

function snapshot(star = 2) {
  const merged = {alpha: {car_id: 'alpha', rank: 3, raw: {conflicts: []}}, zeta: {car_id: 'zeta', rank: 9, raw: {}}};
  return {
    schema: 'garageledger-1',
    cars: [car('alpha', star)],
    imports: [{at: '2026-12-15T00:00:00.000Z', source: {kind: 'fixture'}}],
    catalog: structuredClone(merged),
    catalogViews: {merged, asec: {alpha: {rank: 4}}, a9: {alpha: {rank: 5}}},
    meta: {policy: 'merged_strict'},
  };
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

async function createOwner(base) {
  const username = `mirror_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  assert.equal(bootstrap.status, 201, await bootstrap.text());
  const cookie = cookieFromResponse(bootstrap);
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  assert.equal(me.ownerKey.includes(FROZEN_ACCOUNT), false);
  return {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username, password};
}

async function login(base, owner) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username: owner.username, password: owner.password}),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = cookieFromResponse(response);
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  return {...owner, cookie, csrf: me.csrfToken};
}

function put(base, owner, body) {
  return fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', cookie: owner.cookie, 'X-CSRF-Token': owner.csrf},
    body: JSON.stringify(body),
  });
}

async function durableRow(pool, ownerKey) {
  const {rows: [ws]} = await pool.query(
    `SELECT state ? 'catalog' AS has_catalog, state ? $2 AS has_marker FROM workspaces WHERE id = $1`,
    [ownerKey, CATALOG_MIRROR_KEY],
  );
  const {rows: [garage]} = await pool.query(
    `SELECT catalog_cache, legacy_payload ? $2 AS has_marker FROM personal_garages WHERE owner_key = $1`,
    [ownerKey, CATALOG_MIRROR_KEY],
  );
  return {ws, garage};
}

test('integration: mirror flag drops the durable catalog copy, reads stay legacy, rollback re-materializes', async (t) => {
  if (!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  let api = await startApi(db.schema, {GL_DROP_DURABLE_CATALOG_MIRROR: 'true'});
  try {
    let owner = await createOwner(api.base);
    const original = snapshot(2);
    const expectedFp = await fingerprintWorkspaceReferences(original);

    const created = await put(api.base, owner, {revision: 0, state: original, profile: true});
    assert.equal(created.status, 200, await created.clone().text());
    const createdBody = await created.json();
    assert.equal(createdBody.reference_fingerprint, expectedFp);
    assert.equal(createdBody.profile.catalog_mirror, 'omitted');

    let row = await durableRow(db.pool, owner.ownerKey);
    assert.equal(row.ws.has_catalog, false);
    assert.equal(row.ws.has_marker, true);
    assert.deepEqual(row.garage.catalog_cache, {});
    assert.equal(row.garage.has_marker, true);

    const loaded = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
    assert.deepEqual(loaded.state.catalog, original.catalog);
    assert.deepEqual(loaded.state.catalogViews, original.catalogViews);
    assert.equal(Object.hasOwn(loaded.state, CATALOG_MIRROR_KEY), false);
    assert.equal(loaded.reference_fingerprint, expectedFp);

    const exported = await (await fetch(`${api.base}/workspace/export`, {headers: {cookie: owner.cookie}})).json();
    assert.deepEqual(exported.state.catalog, original.catalog);
    assert.equal(Object.hasOwn(exported.state, CATALOG_MIRROR_KEY), false);
    assert.equal(exported.reference_fingerprint, expectedFp);

    const edited = snapshot(4);
    const {catalog: _catalog, catalogViews: _views, ...slim} = edited;
    const omitted = await put(api.base, owner, {
      revision: createdBody.revision,
      state: slim,
      reference_fingerprint: expectedFp,
      omit_unchanged_references: true,
    });
    assert.equal(omitted.status, 200, await omitted.clone().text());
    const omittedBody = await omitted.json();
    assert.equal(omittedBody.reference_fingerprint, expectedFp);
    row = await durableRow(db.pool, owner.ownerKey);
    assert.equal(row.ws.has_catalog, false);

    const restore = await put(api.base, owner, {revision: omittedBody.revision, state: exported.state});
    assert.equal(restore.status, 200, await restore.clone().text());
    const restoreBody = await restore.json();
    assert.equal(restoreBody.reference_fingerprint, expectedFp);

    // Rollback: same rows, flag off. Reads still expand; the next omit-save re-materializes.
    await api.stop();
    api = await startApi(db.schema);
    owner = await login(api.base, owner);
    const afterRollback = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
    assert.deepEqual(afterRollback.state.catalog, original.catalog);
    assert.equal(afterRollback.reference_fingerprint, expectedFp);
    const rematerialized = await put(api.base, owner, {
      revision: restoreBody.revision,
      state: slim,
      reference_fingerprint: expectedFp,
      omit_unchanged_references: true,
    });
    assert.equal(rematerialized.status, 200, await rematerialized.clone().text());
    assert.equal((await rematerialized.json()).reference_fingerprint, expectedFp);
    row = await durableRow(db.pool, owner.ownerKey);
    assert.equal(row.ws.has_catalog, true);
    assert.equal(row.ws.has_marker, false);
    assert.deepEqual(row.garage.catalog_cache, original.catalog);
    assert.equal(row.garage.has_marker, false);
  } finally {
    await api.stop();
    await db.drop();
  }
});

test('integration: flag off by default keeps the durable catalog mirror', async (t) => {
  if (!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const owner = await createOwner(api.base);
    const original = snapshot(2);
    const created = await put(api.base, owner, {revision: 0, state: original, profile: true});
    assert.equal(created.status, 200, await created.clone().text());
    const body = await created.json();
    assert.equal(body.profile.catalog_mirror, 'disabled');
    assert.equal(body.reference_fingerprint, await fingerprintWorkspaceReferences(original));
    const row = await durableRow(db.pool, owner.ownerKey);
    assert.equal(row.ws.has_catalog, true);
    assert.equal(row.ws.has_marker, false);
    assert.deepEqual(row.garage.catalog_cache, original.catalog);
  } finally {
    await api.stop();
    await db.drop();
  }
});
