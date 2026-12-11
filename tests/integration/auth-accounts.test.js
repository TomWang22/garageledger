import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import net from 'node:net';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {empty, ingest} from '../../src/model.js';
import {
  LOGIN_MAX_FAILURES,
  bootstrapAccount,
  changePassword,
  hashPassword,
  login,
  logout,
  resolveSession,
} from '../../server/password-auth.mjs';
import {CLAIM_CONFIRM_PHRASE, applyClaim, previewClaim, stateFingerprint} from '../../server/workspace-claim.mjs';

// Every table lives in a throwaway schema; live public rows (personal-garage rev 4,
// validation-rc1-276 rev 9, local rev 1) are only read to prove they stay unchanged.
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT || 5545);
const BOOTSTRAP_TOKEN = randomBytes(24).toString('hex');
const FIXTURE = 'personal-garage-pr32-claim-fixture';
const LIVE_IDS = ['personal-garage', 'validation-rc1-276', 'local'];
const OWNER_PASSWORD = 'owner passphrase 2026';
const OTHER_PASSWORD = 'second account passphrase';

function schemaPool(schema) {
  if (!password) throw new Error('GL_DB_PASSWORD required');
  return new pg.Pool({
    host: '127.0.0.1',
    port,
    database: 'garageledger',
    user: 'garageledger',
    password,
    options: `-c search_path=${schema},public`,
  });
}

async function createIsolatedSchema() {
  const schema = `gl_pr32_${randomBytes(6).toString('hex')}`;
  const pool = schemaPool(schema);
  const drop = async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  };
  await pool.query(`CREATE SCHEMA ${schema}`);
  try {
    for (const f of ['001.sql', '002_personal_normalized.sql', '003_persistence_hardening.sql', '004_tenant_rls.sql', '005_accounts.sql']) {
      await pool.query(readFileSync(join(root, 'db', f), 'utf8'));
    }
    const {rows} = await pool.query(
      `SELECT c.relname, n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.oid IN (to_regclass('accounts'), to_regclass('sessions'), to_regclass('workspaces'), to_regclass('personal_garages'))`,
    );
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.nspname === schema), JSON.stringify(rows));
  } catch (e) {
    await drop();
    throw e;
  }
  return {schema, pool, drop};
}

/**
 * Snapshot selected live public workspace rows for before/after equality.
 * CI starts from an empty postgres:17 with no public migrations — there is no
 * public.workspaces relation. Return [] in that case so auth tests still run
 * against throwaway schemas without requiring a pre-seeded public catalog.
 * When public.workspaces exists (developer / personal-garage hosts), digests
 * must remain unchanged across the test.
 */
async function liveRevisions() {
  const pool = schemaPool('public');
  try {
    const {rows: reg} = await pool.query(`SELECT to_regclass('public.workspaces') AS rel`);
    if (!reg[0]?.rel) return [];
    const {rows} = await pool.query(
      `SELECT id, revision::text AS revision, md5(state::text) AS digest FROM public.workspaces WHERE id = ANY($1::text[]) ORDER BY id`,
      [LIVE_IDS],
    );
    return rows;
  } finally {
    await pool.end();
  }
}

function fixtureState(cars) {
  return ingest(empty(), {
    a9garage_export: 1,
    cars: Array.from({length: cars}, (_, i) => ({
      carId: `fixture-car-${i}`, car: `Fixture Car ${i}`, locked: false, star: 1, upgStar: 0, evo: false, oc: false,
    })),
  });
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const {port: p} = srv.address();
      srv.close(() => resolve(p));
    });
  });
}

async function startApi(schema, extraEnv = {}) {
  const apiPort = await freePort();
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GL_DB_PASSWORD: password,
    GL_DB_PORT: String(port),
    GL_API_PORT: String(apiPort),
    GL_API_BIND: '127.0.0.1',
    GL_ENV: 'development',
    GL_PERSONAL_STORE: 'dual',
    GL_AUTH_MODE: 'local_account',
    GL_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
    PGOPTIONS: `-c search_path=${schema},public`,
    ...extraEnv,
  };
  const child = spawn(process.execPath, ['server/local.mjs'], {cwd: root, env, stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const base = `http://127.0.0.1:${apiPort}`;
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return {base, child, stop: () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); })};
    } catch { /* not up yet */ }
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 125));
  }
  child.kill();
  throw new Error(`API did not start:\n${output}`);
}

function client(base) {
  let cookie = null;
  let csrf = null;
  async function call(path, {method = 'GET', body, headers = {}, withCsrf = true, contentType = 'application/json'} = {}) {
    const h = {...headers};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = contentType;
    if (withCsrf && csrf && method !== 'GET') h['X-CSRF-Token'] = csrf;
    const r = await fetch(base + path, {method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))});
    const setCookie = r.headers.get('set-cookie');
    let json = null;
    try { json = await r.json(); } catch { /* empty */ }
    return {status: r.status, body: json, setCookie, headers: r.headers};
  }
  return {
    call,
    adopt(res) {
      const match = /gl_session=([^;]*)/.exec(res.setCookie || '');
      cookie = match && match[1] ? `gl_session=${match[1]}` : null;
      if (res.body?.csrfToken) csrf = res.body.csrfToken;
    },
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
    get csrf() { return csrf; },
    set csrf(value) { csrf = value; },
  };
}

test('password-auth SQL works against real PostgreSQL tables', async () => {
  const db = await createIsolatedSchema();
  try {
    const env = {GL_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN};
    const boot = await bootstrapAccount(db.pool, {username: 'Owner_One', password: OWNER_PASSWORD, bootstrapToken: BOOTSTRAP_TOKEN, env, ip: '127.0.0.1'});
    await assert.rejects(bootstrapAccount(db.pool, {username: 'owner_two', password: OWNER_PASSWORD, bootstrapToken: BOOTSTRAP_TOKEN, env}), {status: 409});
    const {rows: stored} = await db.pool.query(`SELECT username::text AS username, password_hash FROM accounts`);
    assert.deepEqual(stored.map((r) => r.username), ['owner_one']);
    assert.match(stored[0].password_hash, /^\$argon2id\$/);
    await assert.rejects(db.pool.query(`INSERT INTO accounts(username, password_hash) VALUES ('OWNER_ONE', 'x')`));

    const session = await resolveSession(db.pool, boot.sessionToken);
    assert.equal(session.ownerKey, boot.ownerKey);
    const {rows: tokens} = await db.pool.query(`SELECT token_hash FROM sessions`);
    assert.equal(tokens.some((r) => r.token_hash === boot.sessionToken), false);

    const t0 = new Date();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      await assert.rejects(login(db.pool, {username: 'owner_one', password: 'wrong wrong wrong', ip: '198.51.100.1', now: t0}), {status: 401});
    }
    await assert.rejects(login(db.pool, {username: 'owner_one', password: OWNER_PASSWORD, ip: '198.51.100.2', now: t0}), {status: 429});
    const {rows: attempts} = await db.pool.query(`SELECT attempt_key, fail_count FROM login_attempts ORDER BY attempt_key`);
    assert.ok(attempts.some((r) => r.attempt_key === 'user:owner_one' && r.fail_count === LOGIN_MAX_FAILURES));
    assert.equal(attempts.some((r) => r.attempt_key.includes('198.51.100.1')), false, 'IPs are stored hashed');
    await db.pool.query(`DELETE FROM login_attempts`);

    const second = await login(db.pool, {username: 'OWNER_ONE', password: OWNER_PASSWORD});
    assert.deepEqual(await logout(db.pool, second.sessionToken), {revoked: true});
    assert.equal(await resolveSession(db.pool, second.sessionToken), null);
    const out = await changePassword(db.pool, {accountId: boot.account.id, currentPassword: OWNER_PASSWORD, newPassword: OTHER_PASSWORD});
    assert.equal(out.revokedSessions, 1);
    assert.equal(await resolveSession(db.pool, boot.sessionToken), null);
    assert.ok(await login(db.pool, {username: 'owner_one', password: OTHER_PASSWORD}));
  } finally {
    await db.drop();
  }
});

test('claim re-keys a fixture copy in PostgreSQL and preserves its fingerprint', async () => {
  const before = await liveRevisions();
  const db = await createIsolatedSchema();
  try {
    const state = fixtureState(4);
    await db.pool.query(`INSERT INTO workspaces(id, revision, state) VALUES ($1, 4, $2::jsonb)`, [FIXTURE, JSON.stringify(state)]);
    await db.pool.query(`INSERT INTO workspaces(id, revision, state) VALUES ('validation-rc1-276', 9, $1::jsonb)`, [JSON.stringify(fixtureState(2))]);
    const owner = 'account:0f0f0f0f-1234-4abc-8def-000000000001';
    const preview = await previewClaim(db.pool, {sourceWorkspaceId: FIXTURE, ownerKey: owner});
    assert.equal(preview.revision, '4');
    assert.equal(preview.counts.cars, 4);
    await assert.rejects(previewClaim(db.pool, {sourceWorkspaceId: 'validation-rc1-276', ownerKey: owner}), {status: 400});

    const out = await applyClaim(db.pool, {sourceWorkspaceId: FIXTURE, ownerKey: owner, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE});
    assert.equal(out.fingerprint, preview.fingerprint);
    const {rows} = await db.pool.query(`SELECT id, revision::text AS revision, state FROM workspaces ORDER BY id`);
    assert.deepEqual(rows.map((r) => [r.id, r.revision]), [[owner, '4'], ['validation-rc1-276', '9']]);
    assert.equal(stateFingerprint(rows[0].state), preview.fingerprint);
  } finally {
    await db.drop();
  }
  assert.deepEqual(await liveRevisions(), before);
});

test('local_account HTTP API: bootstrap, CSRF, isolation, claim, logout, password change', async () => {
  const before = await liveRevisions();
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const anon = client(api.base);
    const health = await anon.call('/health');
    assert.equal(health.body.mode, 'local_account');
    assert.equal(health.body.bootstrapRequired, true);
    assert.equal(health.body.devTools, false);
    assert.equal((await anon.call('/workspace')).status, 401);
    assert.equal((await anon.call('/workspace/export')).status, 401);
    assert.equal((await anon.call('/artwork-manifest')).status, 401);
    assert.equal((await anon.call('/dev/workspace/personal-garage')).status, 403);
    assert.equal((await anon.call('/dev/artwork-manifest')).status, 403);
    assert.equal((await anon.call('/workspace', {method: 'PUT', body: {revision: 0, state: fixtureState(1)}})).status, 401);
    const me = await anon.call('/auth/me');
    assert.equal(me.status, 401);
    assert.equal(me.body.bootstrapRequired, true);

    const owner = client(api.base);
    const creds = {username: 'garage_owner', password: OWNER_PASSWORD};
    assert.equal((await owner.call('/auth/bootstrap', {method: 'POST', body: {...creds, bootstrapToken: 'nope-nope-nope-nope'}})).status, 403);
    assert.equal((await owner.call('/auth/bootstrap', {method: 'POST', body: JSON.stringify({...creds, bootstrapToken: BOOTSTRAP_TOKEN}), contentType: 'text/plain'})).status, 415);
    assert.equal((await owner.call('/auth/bootstrap', {method: 'POST', body: {username: 'garage_owner', password: 'short', bootstrapToken: BOOTSTRAP_TOKEN}})).status, 400);
    const boot = await owner.call('/auth/bootstrap', {method: 'POST', body: {...creds, bootstrapToken: BOOTSTRAP_TOKEN}});
    assert.equal(boot.status, 201);
    assert.match(boot.setCookie, /gl_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+/);
    assert.equal(boot.body.sessionToken, undefined);
    assert.equal(JSON.stringify(boot.body).includes(OWNER_PASSWORD), false);
    owner.adopt(boot);
    assert.equal((await anon.call('/auth/bootstrap', {method: 'POST', body: {username: 'intruder', password: OTHER_PASSWORD, bootstrapToken: BOOTSTRAP_TOKEN}})).status, 409);

    const meOwner = await owner.call('/auth/me');
    assert.equal(meOwner.status, 200);
    assert.equal(meOwner.body.account.username, 'garage_owner');
    assert.equal(meOwner.body.csrfToken, owner.csrf);

    const put = {method: 'PUT', body: {revision: 0, state: fixtureState(2)}};
    assert.equal((await owner.call('/workspace', {...put, withCsrf: false})).status, 403);
    assert.equal((await owner.call('/workspace', {...put, headers: {'X-CSRF-Token': 'forged'}, withCsrf: false})).status, 403);
    assert.equal((await owner.call('/workspace', {...put, body: {...put.body, ownerKey: 'account:x'}})).status, 400);
    const saved = await owner.call('/workspace', put);
    assert.equal(saved.status, 200);
    assert.equal(saved.body.revision, '1');
    const read = await owner.call('/workspace?workspace=validation-rc1-276');
    assert.equal(read.body.revision, '1');
    assert.equal(read.body.state.cars.length, 2);
    assert.equal((await owner.call('/dev/workspace/personal-garage')).status, 403);
    assert.equal((await owner.call('/artwork-manifest')).status, 200);

    // Second account is created out-of-band; bootstrap stays closed.
    await db.pool.query(`INSERT INTO accounts(username, password_hash) VALUES ('second_owner', $1)`, [await hashPassword(OTHER_PASSWORD)]);
    const other = client(api.base);
    const otherLogin = await other.call('/auth/login', {method: 'POST', body: {username: 'second_owner', password: OTHER_PASSWORD}});
    assert.equal(otherLogin.status, 200);
    other.adopt(otherLogin);
    const otherRead = await other.call('/workspace');
    assert.equal(otherRead.body.revision, '0');
    assert.equal(otherRead.body.state, null);
    const swapped = client(api.base);
    swapped.cookie = other.cookie;
    swapped.csrf = owner.csrf;
    assert.equal((await swapped.call('/workspace', {method: 'PUT', body: {revision: 0, state: fixtureState(1)}})).status, 403);

    // Claim a fixture copy into the second account.
    const state = fixtureState(5);
    await db.pool.query(`INSERT INTO workspaces(id, revision, state) VALUES ($1, 4, $2::jsonb)`, [FIXTURE, JSON.stringify(state)]);
    assert.equal((await other.call('/workspace/claim-preview', {method: 'POST', body: {sourceWorkspaceId: FIXTURE}, withCsrf: false})).status, 403);
    const preview = await other.call('/workspace/claim-preview', {method: 'POST', body: {sourceWorkspaceId: FIXTURE}});
    assert.equal(preview.status, 200);
    assert.equal(preview.body.revision, '4');
    assert.equal(preview.body.counts.cars, 5);
    assert.equal(preview.body.canApply, true);
    const claimBody = {sourceWorkspaceId: FIXTURE, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE, password: OTHER_PASSWORD};
    assert.equal((await other.call('/workspace/claim', {method: 'POST', body: {...claimBody, password: 'wrong wrong wrong'}})).status, 401);
    assert.equal((await other.call('/workspace/claim', {method: 'POST', body: {...claimBody, confirmPhrase: 'yes'}})).status, 400);
    assert.equal((await other.call('/workspace/claim', {method: 'POST', body: {...claimBody, ownerKey: 'account:x'}})).status, 400);
    assert.equal((await other.call('/workspace/claim', {method: 'POST', body: {...claimBody, sourceWorkspaceId: 'local'}})).status, 400);
    const claimed = await other.call('/workspace/claim', {method: 'POST', body: claimBody});
    assert.equal(claimed.status, 200);
    assert.equal(claimed.body.fingerprint, preview.body.fingerprint);
    const afterClaim = await other.call('/workspace');
    assert.equal(afterClaim.body.revision, '4');
    assert.equal(afterClaim.body.state.cars.length, 5);
    assert.equal((await owner.call('/workspace')).body.revision, '1');
    // Owner already has cars, so a second claim attempt into it is refused.
    await db.pool.query(`INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`, [`${FIXTURE}-2`, JSON.stringify(state)]);
    const blocked = await owner.call('/workspace/claim', {method: 'POST', body: {...claimBody, sourceWorkspaceId: `${FIXTURE}-2`, expectedRevision: '1', password: OWNER_PASSWORD}});
    assert.equal(blocked.status, 409);

    // Both garages belong to disposable fixture accounts in this test's schema.
    const remove = {method: 'DELETE', body: {confirm: true, currentPassword: OTHER_PASSWORD}};
    assert.equal((await anon.call('/workspace', remove)).status, 401);
    assert.equal((await other.call('/workspace', {...remove, withCsrf: false})).status, 403);
    assert.equal((await other.call('/workspace', {method: 'DELETE', headers: {'X-Confirm-Delete': 'DELETE-MY-GARAGE'}})).status, 415);
    for (const body of [null, {}, {confirm: true}, {...remove.body, confirm: false}, {...remove.body, ownerKey: boot.body.ownerKey}]) {
      assert.equal((await other.call('/workspace', {...remove, body})).status, 400);
    }
    const rejected = await other.call('/workspace', {...remove, body: {...remove.body, currentPassword: OWNER_PASSWORD}});
    assert.equal(rejected.status, 401);
    assert.equal(rejected.body.code, 'INVALID_CREDENTIALS');
    assert.equal((await other.call('/workspace')).body.revision, '4');
    assert.equal((await other.call(`/workspace?workspace=${encodeURIComponent(boot.body.ownerKey)}`, remove)).body.deleted, true);
    assert.equal((await other.call('/workspace')).body.state, null);
    const preserved = await owner.call('/workspace');
    assert.equal(preserved.body.revision, '1');
    assert.equal(preserved.body.state.cars.length, 2);

    // Logout revokes the server session even if the cookie is replayed.
    const oldCookie = owner.cookie;
    const out = await owner.call('/auth/logout', {method: 'POST', body: {}});
    assert.equal(out.status, 200);
    assert.match(out.setCookie, /gl_session=; .*Max-Age=0/);
    const replay = client(api.base);
    replay.cookie = oldCookie;
    assert.equal((await replay.call('/workspace')).status, 401);

    // Password change revokes all sessions for that account.
    const pw = await other.call('/auth/password', {method: 'POST', body: {currentPassword: OTHER_PASSWORD, newPassword: 'rotated passphrase 2026'}});
    assert.equal(pw.status, 200);
    assert.equal(pw.body.reloginRequired, true);
    const stale = client(api.base);
    stale.cookie = other.cookie;
    assert.equal((await stale.call('/workspace')).status, 401);

    // Login brute force is rate limited with Retry-After.
    const attacker = client(api.base);
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      assert.equal((await attacker.call('/auth/login', {method: 'POST', body: {username: 'garage_owner', password: 'guess guess guess'}})).status, 401);
    }
    const limited = await attacker.call('/auth/login', {method: 'POST', body: {username: 'garage_owner', password: OWNER_PASSWORD}});
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  } finally {
    await api.stop();
    await db.drop();
  }
  assert.deepEqual(await liveRevisions(), before);
});

test('local mode without GL_DEV_TOOLS refuses /dev routes and auth routes', async () => {
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema, {GL_AUTH_MODE: 'local', GL_BOOTSTRAP_TOKEN: ''});
  try {
    const anon = client(api.base);
    assert.equal((await anon.call('/health')).body.devTools, false);
    assert.equal((await anon.call('/dev/workspace')).status, 403);
    assert.equal((await anon.call('/dev/artwork-manifest')).status, 403);
    assert.equal((await anon.call('/auth/me')).status, 404);
    assert.equal((await anon.call('/workspace/claim-preview', {method: 'POST', body: {}})).status, 404);
    assert.equal((await anon.call('/workspace')).status, 200);
    assert.equal((await anon.call('/workspace', {method: 'DELETE', headers: {'X-Confirm-Delete': 'DELETE-MY-GARAGE'}})).status, 403);
  } finally {
    await api.stop();
  }
  const lab = await startApi(db.schema, {GL_AUTH_MODE: 'local', GL_DEV_TOOLS: 'true', GL_BOOTSTRAP_TOKEN: ''});
  try {
    const anon = client(lab.base);
    assert.equal((await anon.call('/health')).body.devTools, true);
    const list = await anon.call('/dev/workspace');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.workspaces, []);
  } finally {
    await lab.stop();
    await db.drop();
  }
});
