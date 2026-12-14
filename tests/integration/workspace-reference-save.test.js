/**
 * Disposable PG 5556: omitted catalog references stay on the locked account row.
 * Never touches tw5126, account:fdd44f8b, 5545, or 5544.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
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

function snapshot(star = 2, catalogRank = 3) {
  return {
    schema: 'garageledger-1',
    cars: [car('alpha', star)],
    imports: [{at: '2026-12-14T00:00:00.000Z', source: {kind: 'fixture'}}],
    catalog: {alpha: {rank: catalogRank, name: 'Alpha'}, zeta: {rank: 9, name: 'Zeta'}},
    catalogViews: {asec: {alpha: {rank: catalogRank + 1}}, a9: {alpha: {rank: catalogRank + 2}}},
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

async function createOwner(base, prefix) {
  const username = `${prefix}_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  assert.equal(bootstrap.status, 201, await bootstrap.text());
  const cookie = cookieFromResponse(bootstrap);
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  assert.equal(typeof me.ownerKey, 'string');
  assert.equal(me.ownerKey.includes(FROZEN_ACCOUNT), false);
  return {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username};
}

function put(base, owner, body) {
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

test('integration: omit keeps catalog, mismatch and conflict do not wipe it, export stays complete', async (t) => {
  if (!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const owner = await createOwner(api.base, 'tiera');
    const otherKey = 'account:11111111-1111-4111-8111-111111111111';
    assert.equal(otherKey.includes(FROZEN_ACCOUNT), false);
    assert.notEqual(otherKey, owner.ownerKey);
    const original = snapshot(2, 3);
    const created = await put(api.base, owner, {revision: 0, state: original});
    assert.equal(created.status, 200, await created.clone().text());
    const createdBody = await created.json();
    assert.equal(createdBody.reference_fingerprint, await fingerprintWorkspaceReferences(original));

    const otherState = snapshot(1, 50);
    await db.pool.query(
      `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
      [otherKey, JSON.stringify(otherState)],
    );

    const edited = snapshot(4, 3);
    edited.cars[0].parts.top_speed.epic = 2;
    edited.meta = {policy: 'asec_only'};
    edited.imports = [{at: '2026-12-14T01:00:00.000Z', source: {kind: 'eip'}}];
    const {catalog, catalogViews, ...slim} = edited;
    const omitted = await put(api.base, owner, {
      revision: createdBody.revision,
      state: slim,
      reference_fingerprint: createdBody.reference_fingerprint,
      omit_unchanged_references: true,
    });
    assert.equal(omitted.status, 200, await omitted.clone().text());
    const omittedBody = await omitted.json();
    assert.equal(omittedBody.reference_fingerprint, createdBody.reference_fingerprint);

    const loaded = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
    assert.equal(loaded.revision, omittedBody.revision);
    assert.deepEqual(loaded.state.catalog, original.catalog);
    assert.deepEqual(loaded.state.catalogViews, original.catalogViews);
    assert.equal(loaded.state.cars[0].raw.star, 4);
    assert.equal(loaded.state.cars[0].parts.top_speed.epic, 2);
    assert.deepEqual(loaded.state.meta, edited.meta);
    assert.deepEqual(loaded.state.imports, edited.imports);
    assert.equal(loaded.reference_fingerprint, createdBody.reference_fingerprint);

    const cache = await db.pool.query(
      `SELECT catalog_cache, legacy_payload->'catalogViews' AS views FROM personal_garages WHERE owner_key = $1`,
      [owner.ownerKey],
    );
    assert.equal(cache.rows.length, 1);
    assert.deepEqual(cache.rows[0].catalog_cache, original.catalog);
    assert.deepEqual(cache.rows[0].views, original.catalogViews);

    const mismatch = await put(api.base, owner, {
      revision: loaded.revision,
      state: {...slim, cars: [car('alpha', 6)]},
      reference_fingerprint: 'f'.repeat(64),
      omit_unchanged_references: true,
    });
    assert.equal(mismatch.status, 409);
    const mismatchBody = await mismatch.json();
    assert.equal(mismatchBody.code, 'REFERENCE_FINGERPRINT_MISMATCH');
    const afterMismatch = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
    assert.equal(afterMismatch.revision, loaded.revision);
    assert.deepEqual(afterMismatch.state.catalog, original.catalog);
    assert.equal(afterMismatch.state.cars[0].raw.star, 4);

    const missingFingerprint = await put(api.base, owner, {
      revision: loaded.revision,
      state: slim,
      omit_unchanged_references: true,
    });
    assert.equal(missingFingerprint.status, 400);
    assert.equal((await missingFingerprint.json()).code, 'FULL_SAVE_REQUIRED');

    const conflict = await put(api.base, owner, {
      revision: createdBody.revision,
      state: {...slim, cars: [car('alpha', 7)]},
      reference_fingerprint: createdBody.reference_fingerprint,
      omit_unchanged_references: true,
    });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).code, 'REVISION_CONFLICT');
    const afterConflict = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
    assert.deepEqual(afterConflict.state.catalog, original.catalog);
    assert.equal(afterConflict.state.cars[0].raw.star, 4);

    const crossed = await put(api.base, owner, {
      revision: afterConflict.revision,
      state: slim,
      reference_fingerprint: await fingerprintWorkspaceReferences(otherState),
      omit_unchanged_references: true,
    });
    assert.equal(crossed.status, 409);
    assert.equal((await crossed.json()).code, 'REFERENCE_FINGERPRINT_MISMATCH');
    const otherRow = await db.pool.query(`SELECT state FROM workspaces WHERE id = $1`, [otherKey]);
    assert.deepEqual(otherRow.rows[0].state.catalog, otherState.catalog);
    assert.equal(otherRow.rows[0].state.cars[0].raw.star, 1);

    const replaced = snapshot(4, 11);
    replaced.cars[0].parts.top_speed.epic = 2;
    const full = await put(api.base, owner, {revision: afterConflict.revision, state: replaced});
    assert.equal(full.status, 200, await full.clone().text());
    const fullBody = await full.json();
    assert.equal(fullBody.reference_fingerprint, await fingerprintWorkspaceReferences(replaced));
    const exported = await (await fetch(`${api.base}/workspace/export`, {headers: {cookie: owner.cookie}})).json();
    assert.deepEqual(exported.state.catalog, replaced.catalog);
    assert.deepEqual(exported.state.catalogViews, replaced.catalogViews);
    assert.equal(exported.state.cars[0].raw.star, 4);
    assert.equal(exported.reference_fingerprint, fullBody.reference_fingerprint);
    assert.equal(typeof exported.exportedAt, 'string');
  } finally {
    await api.stop();
    await db.drop();
  }
});
