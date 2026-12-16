import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import net from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';

const apiScript = fileURLToPath(new URL('../../server/local.mjs', import.meta.url));
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT);
export const BOOTSTRAP_TOKEN = randomBytes(24).toString('hex');

export function schemaPool(schema) {
  if (port !== 5556) throw Error('Disposable account tests require GL_DB_PORT=5556');
  if (!password) throw Error('GL_DB_PASSWORD required');
  return new pg.Pool({host: '127.0.0.1', port, database: 'garageledger', user: 'garageledger', password,
    application_name: 'gl-pcat-disposable:5556',
    options: `-c search_path=${schema},public`});
}

export async function createIsolatedSchema() {
  const schema = `gl_account_test_${randomBytes(6).toString('hex')}`;
  const pool = schemaPool(schema);
  const drop = async () => {
    try { await pool.query(`DROP SCHEMA ${schema} CASCADE`); } finally { await pool.end(); }
  };
  await pool.query(`CREATE SCHEMA ${schema}`);
  try {
    for (const f of ['001.sql', '002_personal_normalized.sql', '003_persistence_hardening.sql', '004_tenant_rls.sql', '005_accounts.sql']) {
      await pool.query(readFileSync(new URL(`../../db/${f}`, import.meta.url), 'utf8'));
    }
    const {rows} = await pool.query(
      `SELECT c.relname, n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.oid IN (to_regclass('accounts'), to_regclass('sessions'), to_regclass('workspaces'), to_regclass('personal_garages'))`,
    );
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.nspname === schema));
  } catch (e) { await drop(); throw e; }
  return {schema, pool, drop};
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const {port: p} = srv.address();
      srv.close(() => resolve(p));
    });
  });
}

export async function startApi(schema, extraEnv = {}, {cwd} = {}) {
  if (port !== 5556) throw Error('Disposable account API requires GL_DB_PORT=5556');
  const apiPort = await freePort();
  const tmpRoot = cwd ? null : await mkdtemp(join(tmpdir(), 'gl-account-api-'));
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, GL_DB_PASSWORD: password, GL_DB_PORT: String(port),
    GL_API_PORT: String(apiPort), GL_API_BIND: '127.0.0.1', GL_ENV: 'development',
    GL_PERSONAL_STORE: 'dual', GL_AUTH_MODE: 'local_account', GL_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
    PGOPTIONS: `-c search_path=${schema},public`, ...extraEnv,
  };
  let stderr = '';
  const child = spawn(process.execPath, [apiScript], {cwd: cwd ?? tmpRoot, env, stdio: ['ignore', 'ignore', 'pipe']});
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
    if (stderr.length > 8000) stderr = stderr.slice(-8000);
  });
  const exited = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', resolve);
  });
  const stop = async () => {
    child.kill();
    await exited;
    if (tmpRoot) await rm(tmpRoot, {recursive: true, force: true});
  };
  const base = `http://127.0.0.1:${apiPort}`;
  for (let i = 0; i < 80 && child.exitCode === null; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return {base, stop}; } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 125));
  }
  await stop();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const lines = stderr.trim().split('\n').map((line) => line.trim()).filter(Boolean);
  const headline = lines.find((line) => /Error:/.test(line)) || lines[0] || '';
  const detail = headline.slice(0, 500);
  throw Error(detail ? `Disposable account API did not start: ${detail}` : 'Disposable account API did not start');
}
