import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  AuthError,
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  adminResetPassword,
  assertCsrf,
  bootstrapAccount,
  changePassword,
  clearSessionCookie,
  hashPassword,
  isMutatingMethod,
  login,
  logout,
  normalizeUsername,
  ownerKeyForAccountId,
  parseCookies,
  resolveSession,
  setSessionCookie,
  verifyAccountPassword,
  verifyPassword,
} from '../server/password-auth.mjs';
import {createFakeAuthPool} from './helpers/fake-auth-pool.js';

const TOKEN = 'bootstrap-token-0123456789abcdef';
const ENV = {GL_BOOTSTRAP_TOKEN: TOKEN};
const PASSWORD = 'correct horse battery';

async function bootstrapped(overrides = {}) {
  const pool = createFakeAuthPool();
  const result = await bootstrapAccount(pool, {
    username: 'Tom_Owner',
    password: PASSWORD,
    bootstrapToken: TOKEN,
    env: ENV,
    ip: '127.0.0.1',
    userAgent: 'test-agent',
    ...overrides,
  });
  return {pool, result};
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (e) => e instanceof AuthError && e.status === status && (!code || e.code === code));
}

function fakeRes() {
  const headers = {};
  return {
    headers,
    getHeader: (name) => headers[name.toLowerCase()],
    setHeader: (name, value) => {
      headers[name.toLowerCase()] = value;
    },
  };
}

test('argon2id hash verifies the right password only', async () => {
  const hash = await hashPassword(PASSWORD);
  assert.match(hash, /^\$argon2id\$/);
  assert.equal(hash.includes(PASSWORD), false);
  assert.equal(await verifyPassword(hash, PASSWORD), true);
  assert.equal(await verifyPassword(hash, 'wrong password!!'), false);
  assert.equal(await verifyPassword('not-a-hash', PASSWORD), false);
  assert.equal(await verifyPassword(hash, undefined), false);
});

test('usernames normalize to lowercase and must match the allowed pattern', () => {
  assert.equal(normalizeUsername('  Tom_Owner '), 'tom_owner');
  for (const bad of ['ab', 'a'.repeat(33), 'tom owner', 'tom-owner', 'tóm', '', null]) {
    assert.throws(() => normalizeUsername(bad), AuthError, String(bad));
  }
});

test('owner key is account:<uuid> and rejects non-uuid ids', () => {
  assert.equal(
    ownerKeyForAccountId('ABCDEF12-1234-1234-1234-123456789ABC'),
    'account:abcdef12-1234-1234-1234-123456789abc',
  );
  assert.throws(() => ownerKeyForAccountId('local'));
  assert.throws(() => ownerKeyForAccountId(undefined));
});

test('cookies parse safely and session cookie is HttpOnly SameSite=Lax', () => {
  const parsed = parseCookies('a=1; gl_session=abc%2Bdef; __proto__=x; gl_session=second; bad');
  assert.equal(parsed.gl_session, 'abc+def');
  assert.equal(parsed.a, '1');
  assert.equal(Object.getPrototypeOf(parsed), null);
  assert.deepEqual(parseCookies(undefined), Object.create(null));

  const res = fakeRes();
  const cookie = setSessionCookie(res, 'tok', {secure: true});
  assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=tok;`));
  for (const attr of ['HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${SESSION_TTL_MS / 1000}`, 'Secure']) {
    assert.ok(cookie.includes(attr), attr);
  }
  const cleared = clearSessionCookie(res);
  assert.match(cleared, /^gl_session=; /);
  assert.ok(cleared.includes('Max-Age=0'));
  assert.equal(cleared.includes('Secure'), false);
  assert.deepEqual(res.headers['set-cookie'], [cookie, cleared]);
});

test('bootstrap requires a configured token and correct token, with no default password', async () => {
  const pool = createFakeAuthPool();
  const base = {username: 'owner', password: PASSWORD, bootstrapToken: TOKEN};
  await rejectsWith(bootstrapAccount(pool, {...base, env: {}}), 403, 'BOOTSTRAP_DISABLED');
  await rejectsWith(bootstrapAccount(pool, {...base, env: {GL_BOOTSTRAP_TOKEN: 'short'}, bootstrapToken: 'short'}), 403, 'BOOTSTRAP_DISABLED');
  await rejectsWith(bootstrapAccount(pool, {...base, env: ENV, bootstrapToken: 'wrong-token-0123456789'}), 403, 'BOOTSTRAP_TOKEN');
  await rejectsWith(bootstrapAccount(pool, {...base, env: ENV, password: undefined}), 400, 'WEAK_PASSWORD');
  await rejectsWith(bootstrapAccount(pool, {...base, env: ENV, password: 'short-pass'}), 400, 'WEAK_PASSWORD');
  await rejectsWith(bootstrapAccount(pool, {...base, env: ENV, username: 'no spaces'}), 400, 'INVALID_USERNAME');
  assert.equal(pool.data.accounts.length, 0);
});

test('bootstrap creates exactly one account and stores only hashes', async () => {
  const {pool, result} = await bootstrapped();
  assert.equal(result.account.username, 'tom_owner');
  assert.equal(result.ownerKey, `account:${result.account.id}`);
  assert.ok(result.sessionToken.length >= 43);
  assert.ok(result.csrfToken.length >= 43);
  assert.equal(pool.data.accounts.length, 1);
  const [account] = pool.data.accounts;
  assert.match(account.password_hash, /^\$argon2id\$/);
  const [session] = pool.data.sessions;
  assert.equal(session.token_hash, createHash('sha256').update(result.sessionToken).digest('hex'));
  assert.equal(JSON.stringify(pool.data).includes(result.sessionToken), false);
  assert.equal(JSON.stringify(pool.data).includes(PASSWORD), false);
  assert.notEqual(session.ip_hash, '127.0.0.1');

  await rejectsWith(
    bootstrapAccount(pool, {username: 'second', password: PASSWORD, bootstrapToken: TOKEN, env: ENV}),
    409,
    'ALREADY_BOOTSTRAPPED',
  );
  assert.equal(pool.data.accounts.length, 1);
});

test('login issues a session that resolves to the account owner key', async () => {
  const {pool, result} = await bootstrapped();
  const signedIn = await login(pool, {username: ' TOM_OWNER ', password: PASSWORD, ip: '10.0.0.1'});
  assert.equal(signedIn.account.id, result.account.id);
  assert.notEqual(signedIn.sessionToken, result.sessionToken);
  const session = await resolveSession(pool, signedIn.sessionToken);
  assert.deepEqual(
    {accountId: session.accountId, username: session.username, ownerKey: session.ownerKey, csrfSecret: session.csrfSecret},
    {accountId: result.account.id, username: 'tom_owner', ownerKey: result.ownerKey, csrfSecret: signedIn.csrfToken},
  );
  assert.equal(await resolveSession(pool, 'x'.repeat(43)), null);
  assert.equal(await resolveSession(pool, undefined), null);
  assert.equal(await resolveSession(pool, 'short'), null);
});

test('wrong password and unknown user return the same generic error', async () => {
  const {pool} = await bootstrapped();
  const wrong = await login(pool, {username: 'tom_owner', password: 'not the password', ip: '10.0.0.2'}).catch((e) => e);
  const unknown = await login(pool, {username: 'nobody', password: PASSWORD, ip: '10.0.0.3'}).catch((e) => e);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.message, unknown.message);
});

test('login is rate limited per username and per IP within the window', async () => {
  const {pool} = await bootstrapped();
  const t0 = new Date('2026-12-10T12:00:00Z');
  for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
    await rejectsWith(login(pool, {username: 'tom_owner', password: 'bad password!', ip: `10.1.0.${i}`, now: t0}), 401);
  }
  // Correct password is still refused while the username is locked.
  await rejectsWith(login(pool, {username: 'tom_owner', password: PASSWORD, ip: '10.9.9.9', now: t0}), 429, 'RATE_LIMITED');

  const later = new Date(t0.getTime() + LOGIN_WINDOW_MS + 1000);
  const ok = await login(pool, {username: 'tom_owner', password: PASSWORD, ip: '10.9.9.9', now: later});
  assert.ok(ok.sessionToken);

  const ipPool = (await bootstrapped()).pool;
  for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
    await rejectsWith(login(ipPool, {username: `guess_${i}`, password: 'bad password!', ip: '192.0.2.7', now: t0}), 401);
  }
  const limited = await login(ipPool, {username: 'tom_owner', password: PASSWORD, ip: '192.0.2.7', now: t0}).catch((e) => e);
  assert.equal(limited.status, 429);
  assert.ok(limited.retryAfterSeconds > 0);
  assert.ok(await login(ipPool, {username: 'tom_owner', password: PASSWORD, ip: '192.0.2.8', now: t0}));
});

test('successful login resets the username failure counter', async () => {
  const {pool} = await bootstrapped();
  for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i += 1) {
    await rejectsWith(login(pool, {username: 'tom_owner', password: 'bad password!'}), 401);
  }
  await login(pool, {username: 'tom_owner', password: PASSWORD});
  await rejectsWith(login(pool, {username: 'tom_owner', password: 'bad password!'}), 401);
  assert.ok(await login(pool, {username: 'tom_owner', password: PASSWORD}));
});

test('CSRF requires the session token on mutating requests', async () => {
  const {pool, result} = await bootstrapped();
  const session = await resolveSession(pool, result.sessionToken);
  assert.doesNotThrow(() => assertCsrf(session, result.csrfToken));
  assert.throws(() => assertCsrf(session, undefined), (e) => e.status === 403 && e.code === 'CSRF');
  assert.throws(() => assertCsrf(session, ''), AuthError);
  assert.throws(() => assertCsrf(session, `${result.csrfToken}x`), AuthError);
  assert.throws(() => assertCsrf(null, result.csrfToken), AuthError);
  const other = await login(pool, {username: 'tom_owner', password: PASSWORD});
  assert.throws(() => assertCsrf(session, other.csrfToken), AuthError);
  assert.deepEqual(['GET', 'HEAD', 'OPTIONS', 'POST', 'put', 'DELETE', 'PATCH'].map(isMutatingMethod), [false, false, false, true, true, true, true]);
});

test('logout revokes only that session', async () => {
  const {pool, result} = await bootstrapped();
  const second = await login(pool, {username: 'tom_owner', password: PASSWORD});
  assert.deepEqual(await logout(pool, result.sessionToken), {revoked: true});
  assert.equal(await resolveSession(pool, result.sessionToken), null);
  assert.ok(await resolveSession(pool, second.sessionToken));
  assert.deepEqual(await logout(pool, result.sessionToken), {revoked: false});
  assert.deepEqual(await logout(pool, undefined), {revoked: false});
});

test('expired sessions do not resolve', async () => {
  const {pool, result} = await bootstrapped();
  const after = new Date(Date.now() + SESSION_TTL_MS + 60_000);
  assert.equal(await resolveSession(pool, result.sessionToken, {now: after}), null);
});

test('password change verifies the current password and revokes every session', async () => {
  const {pool, result} = await bootstrapped();
  const second = await login(pool, {username: 'tom_owner', password: PASSWORD});
  const accountId = result.account.id;
  const next = 'a brand new passphrase';

  await rejectsWith(changePassword(pool, {accountId, currentPassword: 'wrong password!!', newPassword: next}), 401);
  await rejectsWith(changePassword(pool, {accountId, currentPassword: PASSWORD, newPassword: 'too-short'}), 400, 'WEAK_PASSWORD');
  await rejectsWith(changePassword(pool, {accountId, currentPassword: PASSWORD, newPassword: PASSWORD}), 400, 'WEAK_PASSWORD');
  assert.ok(await resolveSession(pool, result.sessionToken));

  const out = await changePassword(pool, {accountId, currentPassword: PASSWORD, newPassword: next});
  assert.deepEqual(out, {changed: true, revokedSessions: 2});
  assert.equal(await resolveSession(pool, result.sessionToken), null);
  assert.equal(await resolveSession(pool, second.sessionToken), null);
  await rejectsWith(login(pool, {username: 'tom_owner', password: PASSWORD}), 401);
  assert.ok(await login(pool, {username: 'tom_owner', password: next}));
});

test('re-authentication is rate limited per account', async () => {
  const {pool, result} = await bootstrapped();
  const accountId = result.account.id;
  for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
    await rejectsWith(verifyAccountPassword(pool, {accountId, password: 'wrong password!!'}), 401);
  }
  await rejectsWith(verifyAccountPassword(pool, {accountId, password: PASSWORD}), 429, 'RATE_LIMITED');
  await rejectsWith(verifyAccountPassword(pool, {accountId: 'local', password: PASSWORD}), 401);
});

test('administrative reset preserves identity, updates timestamps and revokes sessions', async () => {
  const {pool, result} = await bootstrapped();
  const second = await login(pool, {username: result.account.username, password: PASSWORD});
  const now = new Date();
  const next = 'replacement passphrase';
  const out = await adminResetPassword(pool, {username: ' TOM_OWNER ', newPassword: next, now});
  assert.deepEqual(out, {accountId: result.account.id, username: result.account.username, ownerKey: result.ownerKey, revokedSessions: 2});
  assert.equal(pool.data.accounts[0].updated_at, now);
  assert.equal(pool.data.accounts[0].password_changed_at, now);
  assert.equal(await resolveSession(pool, result.sessionToken), null);
  assert.equal(await resolveSession(pool, second.sessionToken), null);
  await rejectsWith(login(pool, {username: out.username, password: PASSWORD}), 401, 'INVALID_CREDENTIALS');
  assert.equal((await login(pool, {username: out.username, password: next})).ownerKey, result.ownerKey);
});

test('administrative reset rejects invalid input and missing accounts without mutation', async () => {
  const {pool, result} = await bootstrapped();
  await rejectsWith(adminResetPassword(pool, {username: 'a', newPassword: PASSWORD}), 400, 'INVALID_USERNAME');
  await rejectsWith(adminResetPassword(pool, {username: result.account.username, newPassword: 'weak'}), 400, 'WEAK_PASSWORD');
  await rejectsWith(adminResetPassword(pool, {username: 'missing', newPassword: PASSWORD}), 404, 'ACCOUNT_NOT_FOUND');
  assert.ok(await resolveSession(pool, result.sessionToken));
});

test('a concurrent reset invalidates credentials already checked by login or password change', async () => {
  for (const action of ['login', 'change']) {
    const {pool, result} = await bootstrapped();
    const username = result.account.username;
    const next = 'operator replacement passphrase';
    const racingPool = {
      query: pool.query,
      async connect() {
        await adminResetPassword(pool, {username, newPassword: next});
        return pool.connect();
      },
    };
    const pending = action === 'login'
      ? login(racingPool, {username, password: PASSWORD})
      : changePassword(racingPool, {accountId: result.account.id, currentPassword: PASSWORD, newPassword: 'concurrent change'});
    await rejectsWith(pending, 401, 'INVALID_CREDENTIALS');
    assert.ok(pool.data.sessions.every(session => session.revoked_at));
    assert.equal((await login(pool, {username, password: next})).ownerKey, result.ownerKey);
  }
});
