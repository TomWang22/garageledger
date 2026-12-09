/**
 * Tenant-scoped DB helpers. Always set app.owner_key transaction-locally.
 * Fail closed when owner key is missing.
 */
import pg from 'pg';

export function assertSafeRuntime(env = process.env) {
  const mode = env.GL_AUTH_MODE || 'local';
  const profile = (env.GL_ENV || env.NODE_ENV || 'development').toLowerCase();
  const bind = env.GL_API_BIND || '127.0.0.1';
  const allowPublic = env.GL_ALLOW_PUBLIC_BIND === 'true';

  if (mode === 'local' && (profile === 'production' || env.GL_PRODUCTION === 'true')) {
    throw new Error('Local auth bypass is rejected in production configuration');
  }
  if (mode === 'local' && bind !== '127.0.0.1' && bind !== 'localhost' && !allowPublic) {
    throw new Error('Local mode refuses non-loopback bind; set GL_ALLOW_PUBLIC_BIND=true only for reviewed lab use');
  }
  if (allowPublic && mode === 'local') {
    console.warn('WARNING: GL_ALLOW_PUBLIC_BIND with local mode — never use on the public internet');
  }
  return {mode, profile, bind};
}

export function createPools(env = process.env) {
  const port = Number(env.GL_DB_PORT || 5545);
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
