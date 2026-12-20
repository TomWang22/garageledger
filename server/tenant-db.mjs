/**
 * Tenant-scoped DB helpers. Always set app.owner_key transaction-locally.
 * Fail closed when owner key is missing.
 */
import pg from 'pg';

export const AUTH_MODES = ['local', 'local_account', 'account'];
const LOOPBACK_BINDS = new Set(['127.0.0.1', 'localhost']);

/** `local` and `local_account` are personal/lab deployments: loopback only, never production. */
function loopbackOnly(mode) {
  switch (mode) {
    case 'local':
    case 'local_account':
      return true;
    case 'account':
      return false;
    default: {
      const unknown = mode;
      throw new Error('Invalid GL_AUTH_MODE: ' + String(unknown));
    }
  }
}

export function assertSafeRuntime(env = process.env) {
  const mode = env.GL_AUTH_MODE || 'local';
  if (!AUTH_MODES.includes(mode)) throw new Error('Invalid GL_AUTH_MODE: ' + mode);
  const profile = (env.GL_ENV || env.NODE_ENV || 'development').toLowerCase();
  const bind = env.GL_API_BIND || '127.0.0.1';
  const allowPublic = env.GL_ALLOW_PUBLIC_BIND === 'true';
  const restricted = loopbackOnly(mode);

  if (restricted && (profile === 'production' || env.GL_PRODUCTION === 'true')) {
    throw new Error(`${mode} auth mode is rejected in production configuration`);
  }
  if (restricted && !LOOPBACK_BINDS.has(bind) && !allowPublic) {
    throw new Error(`${mode} mode refuses non-loopback bind; set GL_ALLOW_PUBLIC_BIND=true only for reviewed lab use`);
  }
  if (allowPublic && restricted) {
    console.warn(`WARNING: GL_ALLOW_PUBLIC_BIND with ${mode} mode — never use on the public internet`);
  }
  return {mode, profile, bind};
}

/** Named `/dev/*` workspaces and dev artwork: anonymous local mode + GL_DEV_TOOLS=true + loopback bind. */
export function devToolsEnabled(env = process.env) {
  const mode = env.GL_AUTH_MODE || 'local';
  const bind = env.GL_API_BIND || '127.0.0.1';
  return mode === 'local' && env.GL_DEV_TOOLS === 'true' && LOOPBACK_BINDS.has(bind);
}

export const DEFAULT_PG_PORT = 5556;
export const FORBIDDEN_PG_PORTS = Object.freeze([5544, 5545]);

export function createPools(env = process.env) {
  const port = Number(env.GL_DB_PORT || DEFAULT_PG_PORT);
  if (FORBIDDEN_PG_PORTS.includes(port)) {
    throw new Error(`Refusing GL_DB_PORT=${port} (retired Compose 5545 or Auction ETL 5544). Use isolated Postgres ${DEFAULT_PG_PORT}.`);
  }
  const admin = new pg.Pool({
    host: '127.0.0.1',
    port,
    database: 'garageledger',
    user: 'garageledger',
    password: env.GL_DB_PASSWORD,
  });
  const appUser = env.GL_DB_APP_USER || '';
  const app = appUser
    ? new pg.Pool({
      host: '127.0.0.1',
      port,
      database: 'garageledger',
      user: appUser,
      password: env.GL_DB_APP_PASSWORD || env.GL_DB_PASSWORD,
    })
    : null;
  return {admin, app, runtime: app || admin, rlsEnforced: !!app};
}

export async function withTenant(pool, ownerKey, fn) {
  if (!ownerKey || typeof ownerKey !== 'string') {
    const err = new Error('Missing tenant context');
    err.code = 'MISSING_TENANT';
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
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
