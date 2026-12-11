/**
 * Local username/password accounts with server-side sessions (GL_AUTH_MODE=local_account).
 * Stores argon2id password hashes and sha256 session-token hashes only.
 * Passwords and raw session tokens are never logged or returned in response bodies.
 */
import argon2 from 'argon2';
import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';

export const SESSION_COOKIE = 'gl_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const USERNAME_RE = /^[a-z0-9_]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;
export const MIN_BOOTSTRAP_TOKEN_LENGTH = 16;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_TOKEN_BYTES = 32;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const INVALID_CREDENTIALS = 'Invalid username or password';

export class AuthError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

function safeEqual(a, b) {
  const left = createHash('sha256').update(String(a)).digest();
  const right = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(left, right);
}

export function isMutatingMethod(method) {
  return MUTATING_METHODS.has(String(method || 'GET').toUpperCase());
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || !password || password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError('Password is not acceptable', 400, 'WEAK_PASSWORD');
  }
  return argon2.hash(password, {type: argon2.argon2id});
}

export async function verifyPassword(hash, password) {
  if (typeof hash !== 'string' || typeof password !== 'string') return false;
  if (!password || password.length > MAX_PASSWORD_LENGTH) return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash = null;

/** Spend the same verify cost for unknown usernames so timing does not reveal accounts. */
async function verifyAgainstDummy(password) {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(await dummyHash, typeof password === 'string' ? password : '');
  return false;
}

export function normalizeUsername(value) {
  const username = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!USERNAME_RE.test(username)) {
    throw new AuthError('Username must be 3-32 characters using a-z, 0-9, or underscore', 400, 'INVALID_USERNAME');
  }
  return username;
}

export function assertNewPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters`, 400, 'WEAK_PASSWORD');
  }
}

export function ownerKeyForAccountId(id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) throw new Error('Invalid account id');
  return `account:${id.toLowerCase()}`;
}

export function parseCookies(header) {
  const out = Object.create(null);
  if (typeof header !== 'string' || !header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    if (!name || name in out) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

function appendSetCookie(res, cookie) {
  const prev = res.getHeader?.('Set-Cookie');
  if (!prev) res.setHeader('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : [String(prev)]), cookie]);
}

function cookieAttributes(maxAgeSeconds, secure) {
  const attrs = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) attrs.push('Secure');
  return attrs;
}

export function setSessionCookie(res, token, {maxAgeMs = SESSION_TTL_MS, secure = false} = {}) {
  const cookie = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, ...cookieAttributes(Math.floor(maxAgeMs / 1000), secure)].join('; ');
  appendSetCookie(res, cookie);
  return cookie;
}

export function clearSessionCookie(res, {secure = false} = {}) {
  const cookie = [`${SESSION_COOKIE}=`, ...cookieAttributes(0, secure)].join('; ');
  appendSetCookie(res, cookie);
  return cookie;
}

export function sessionTokenFromCookieHeader(header) {
  return parseCookies(header)[SESSION_COOKIE] ?? null;
}

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}

async function assertNotRateLimited(db, keys, now) {
  const {rows} = await db.query(
    `SELECT attempt_key, fail_count, window_start FROM login_attempts WHERE attempt_key = ANY($1::text[])`,
    [keys],
  );
  for (const row of rows) {
    const started = new Date(row.window_start).getTime();
    if (started + LOGIN_WINDOW_MS > now.getTime() && Number(row.fail_count) >= LOGIN_MAX_FAILURES) {
      const err = new AuthError('Too many failed attempts; try again later', 429, 'RATE_LIMITED');
      err.retryAfterSeconds = Math.max(1, Math.ceil((started + LOGIN_WINDOW_MS - now.getTime()) / 1000));
      throw err;
    }
  }
}

async function recordFailure(db, keys, now) {
  const windowFloor = new Date(now.getTime() - LOGIN_WINDOW_MS);
  for (const key of keys) {
    await db.query(
      `INSERT INTO login_attempts(attempt_key, fail_count, window_start) VALUES ($1, 1, $2)
       ON CONFLICT (attempt_key) DO UPDATE SET
         fail_count = CASE WHEN login_attempts.window_start <= $3 THEN 1 ELSE login_attempts.fail_count + 1 END,
         window_start = CASE WHEN login_attempts.window_start <= $3 THEN $2 ELSE login_attempts.window_start END`,
      [key, now, windowFloor],
    );
  }
}

async function clearFailures(db, keys) {
  await db.query(`DELETE FROM login_attempts WHERE attempt_key = ANY($1::text[])`, [keys]);
}

function loginAttemptKeys(username, ip) {
  const keys = [`user:${username}`];
  if (ip) keys.push(`ip:${sha256(ip)}`);
  return keys;
}

async function createSession(db, accountId, {ip, userAgent, now}) {
  const sessionToken = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
  const csrfToken = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const {rows} = await db.query(
    `INSERT INTO sessions(account_id, token_hash, csrf_secret, expires_at, created_at, ip_hash, user_agent_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [accountId, sha256(sessionToken), csrfToken, expiresAt, now, ip ? sha256(ip) : null, userAgent ? sha256(userAgent) : null],
  );
  return {sessionId: rows[0].id, sessionToken, csrfToken, expiresAt};
}

function signedInResult(account, session) {
  return {
    account: {id: account.id, username: account.username},
    ownerKey: ownerKeyForAccountId(account.id),
    ...session,
  };
}

export async function hasAccounts(pool) {
  const {rows} = await pool.query(`SELECT EXISTS (SELECT 1 FROM accounts) AS present`);
  return rows[0]?.present === true;
}

/**
 * First-account setup. Requires GL_BOOTSTRAP_TOKEN and refuses once any account exists.
 * There is no default password.
 */
export async function bootstrapAccount(pool, {username, password, bootstrapToken, env = process.env, ip = null, userAgent = null, now = new Date()} = {}) {
  const expected = typeof env.GL_BOOTSTRAP_TOKEN === 'string' ? env.GL_BOOTSTRAP_TOKEN : '';
  if (expected.length < MIN_BOOTSTRAP_TOKEN_LENGTH) {
    throw new AuthError('Bootstrap is disabled', 403, 'BOOTSTRAP_DISABLED');
  }
  if (typeof bootstrapToken !== 'string' || !safeEqual(bootstrapToken, expected)) {
    throw new AuthError('Invalid bootstrap token', 403, 'BOOTSTRAP_TOKEN');
  }
  const name = normalizeUsername(username);
  assertNewPassword(password);
  const passwordHash = await hashPassword(password);
  return inTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('garageledger.bootstrap'))`);
    const existing = await client.query(`SELECT 1 FROM accounts LIMIT 1`);
    if (existing.rows.length) throw new AuthError('Bootstrap already completed', 409, 'ALREADY_BOOTSTRAPPED');
    const {rows} = await client.query(
      `INSERT INTO accounts(username, password_hash, created_at, updated_at, password_changed_at)
       VALUES ($1, $2, $3, $3, $3)
       RETURNING id, username::text AS username`,
      [name, passwordHash, now],
    );
    const session = await createSession(client, rows[0].id, {ip, userAgent, now});
    return signedInResult(rows[0], session);
  });
}

export async function login(pool, {username, password, ip = null, userAgent = null, now = new Date()} = {}) {
  const name = typeof username === 'string' ? username.trim().toLowerCase().slice(0, 64) : '';
  const keys = loginAttemptKeys(name, ip);
  await assertNotRateLimited(pool, keys, now);
  const {rows} = USERNAME_RE.test(name)
    ? await pool.query(`SELECT id, username::text AS username, password_hash FROM accounts WHERE username = $1`, [name])
    : {rows: []};
  const account = rows[0];
  const ok = account ? await verifyPassword(account.password_hash, password) : await verifyAgainstDummy(password);
  if (!ok) {
    await recordFailure(pool, keys, now);
    throw new AuthError(INVALID_CREDENTIALS, 401, 'INVALID_CREDENTIALS');
  }
  return inTransaction(pool, async (client) => {
    // Order session creation against a concurrent reset, without holding a lock during Argon2.
    const {rowCount} = await client.query(
      `SELECT id FROM accounts WHERE id = $1 AND password_hash = $2 FOR SHARE`, [account.id, account.password_hash],
    );
    if (!rowCount) throw new AuthError(INVALID_CREDENTIALS, 401, 'INVALID_CREDENTIALS');
    await clearFailures(client, [keys[0]]);
    return signedInResult(account, await createSession(client, account.id, {ip, userAgent, now}));
  });
}

export async function logout(pool, sessionToken, {now = new Date()} = {}) {
  if (typeof sessionToken !== 'string' || !sessionToken) return {revoked: false};
  const {rowCount} = await pool.query(
    `UPDATE sessions SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL`,
    [sha256(sessionToken), now],
  );
  return {revoked: rowCount > 0};
}

/** Re-authenticate a signed-in account (password change, claim). Rate limited per account. */
async function verifiedPasswordHash(pool, {accountId, password, now = new Date()}) {
  if (typeof accountId !== 'string' || !UUID_RE.test(accountId)) throw new AuthError('Authentication required', 401, 'UNAUTHENTICATED');
  const keys = [`reauth:${accountId.toLowerCase()}`];
  await assertNotRateLimited(pool, keys, now);
  const {rows} = await pool.query(`SELECT password_hash FROM accounts WHERE id = $1`, [accountId]);
  if (!rows.length || !(await verifyPassword(rows[0].password_hash, password))) {
    await recordFailure(pool, keys, now);
    throw new AuthError('Current password is incorrect', 401, 'INVALID_CREDENTIALS');
  }
  await clearFailures(pool, keys);
  return rows[0].password_hash;
}

export async function verifyAccountPassword(pool, options = {}) {
  await verifiedPasswordHash(pool, options);
  return true;
}

async function revokeAccountSessions(client, accountId, now) {
  const {rowCount} = await client.query(
    `UPDATE sessions SET revoked_at = $2 WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId, now],
  );
  return rowCount;
}

/** Changing the password revokes every session for the account, including the caller's. */
export async function changePassword(pool, {accountId, currentPassword, newPassword, now = new Date()} = {}) {
  assertNewPassword(newPassword);
  const verifiedHash = await verifiedPasswordHash(pool, {accountId, password: currentPassword, now});
  if (currentPassword === newPassword) {
    throw new AuthError('New password must differ from the current password', 400, 'WEAK_PASSWORD');
  }
  const passwordHash = await hashPassword(newPassword);
  const revokedSessions = await inTransaction(pool, async (client) => {
    const {rowCount} = await client.query(
      `UPDATE accounts SET password_hash = $2, password_changed_at = $3, updated_at = $3 WHERE id = $1 AND password_hash = $4`,
      [accountId, passwordHash, now, verifiedHash],
    );
    if (!rowCount) throw new AuthError('Current password is incorrect', 401, 'INVALID_CREDENTIALS');
    return revokeAccountSessions(client, accountId, now);
  });
  return {changed: true, revokedSessions};
}

/** Trusted database operator only; intentionally not exposed by the HTTP API. */
export async function adminResetPassword(pool, {username, newPassword, now = new Date()} = {}) {
  const name = normalizeUsername(username);
  assertNewPassword(newPassword);
  const passwordHash = await hashPassword(newPassword);
  return inTransaction(pool, async (client) => {
    const {rows: [account]} = await client.query(
      `UPDATE accounts SET password_hash = $2, password_changed_at = $3, updated_at = $3
       WHERE username = $1 RETURNING id, username::text AS username`, [name, passwordHash, now],
    );
    if (!account) throw new AuthError('Account not found', 404, 'ACCOUNT_NOT_FOUND');
    const revokedSessions = await revokeAccountSessions(client, account.id, now);
    return {accountId: account.id, username: account.username, ownerKey: ownerKeyForAccountId(account.id), revokedSessions};
  });
}

export async function resolveSession(pool, sessionToken, {now = new Date()} = {}) {
  if (typeof sessionToken !== 'string' || sessionToken.length < 32 || sessionToken.length > 128) return null;
  const {rows} = await pool.query(
    `SELECT s.id AS session_id, s.account_id, s.csrf_secret, a.username::text AS username
     FROM sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2`,
    [sha256(sessionToken), now],
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    sessionId: row.session_id,
    accountId: row.account_id,
    username: row.username,
    ownerKey: ownerKeyForAccountId(row.account_id),
    csrfSecret: row.csrf_secret,
  };
}

export function assertCsrf(session, headerToken) {
  const token = Array.isArray(headerToken) ? headerToken[0] : headerToken;
  if (!session || typeof session.csrfSecret !== 'string' || !session.csrfSecret
    || typeof token !== 'string' || !token || !safeEqual(token, session.csrfSecret)) {
    throw new AuthError('CSRF token missing or invalid', 403, 'CSRF');
  }
}
