import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {AUTH_MODES, assertSafeRuntime, createPools, devToolsEnabled} from '../server/tenant-db.mjs';

test('runtime accepts exactly local, local_account, and account modes', () => {
  assert.deepEqual(AUTH_MODES, ['local', 'local_account', 'account']);
  assert.equal(assertSafeRuntime({}).mode, 'local');
  assert.equal(assertSafeRuntime({GL_AUTH_MODE: 'local_account'}).mode, 'local_account');
  assert.equal(assertSafeRuntime({GL_AUTH_MODE: 'account'}).mode, 'account');
  assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: 'supabase'}), /Invalid GL_AUTH_MODE/);
});

test('local_account is loopback-only and rejected in production like local', () => {
  for (const mode of ['local', 'local_account']) {
    assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: mode, GL_ENV: 'production'}), /production/);
    assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: mode, NODE_ENV: 'production'}), /production/);
    assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: mode, GL_PRODUCTION: 'true'}), /production/);
    assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: mode, GL_API_BIND: '0.0.0.0'}), /non-loopback/);
    assert.doesNotThrow(() => assertSafeRuntime({GL_AUTH_MODE: mode, GL_API_BIND: 'localhost'}));
  }
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.doesNotThrow(() => assertSafeRuntime({GL_AUTH_MODE: 'local_account', GL_API_BIND: '0.0.0.0', GL_ALLOW_PUBLIC_BIND: 'true'}));
  } finally {
    console.warn = warn;
  }
  assert.doesNotThrow(() => assertSafeRuntime({GL_AUTH_MODE: 'account', GL_API_BIND: '0.0.0.0', GL_ENV: 'production'}));
});

test('dev tools need local mode, GL_DEV_TOOLS=true, and a loopback bind', () => {
  assert.equal(devToolsEnabled({}), false);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'local'}), false);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'local', GL_DEV_TOOLS: 'false'}), false);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'local', GL_DEV_TOOLS: 'true'}), true);
  assert.equal(devToolsEnabled({GL_DEV_TOOLS: 'true'}), true);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'local', GL_DEV_TOOLS: 'true', GL_API_BIND: '0.0.0.0'}), false);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'local_account', GL_DEV_TOOLS: 'true'}), false);
  assert.equal(devToolsEnabled({GL_AUTH_MODE: 'account', GL_DEV_TOOLS: 'true'}), false);
});

test('API pools default to isolated Postgres 5556 and refuse retired 5545 and ETL 5544', async () => {
  const pools = createPools({GL_DB_PASSWORD: 'x'});
  try {
    assert.equal(pools.admin.options.port, 5556);
  } finally {
    await pools.admin.end();
  }
  assert.throws(() => createPools({GL_DB_PORT: '5545', GL_DB_PASSWORD: 'x'}), /5545/);
  assert.throws(() => createPools({GL_DB_PORT: '5544', GL_DB_PASSWORD: 'x'}), /5544/);
  const fresh = createPools({GL_DB_PORT: '5546', GL_DB_PASSWORD: 'x'});
  try {
    assert.equal(fresh.admin.options.port, 5546);
  } finally {
    await fresh.admin.end();
  }
});

test('local server gates dev routes on devTools and CSRF-checks cookie sessions', () => {
  const server = fs.readFileSync(new URL('../server/local.mjs', import.meta.url), 'utf8');
  assert.match(server, /const devTools = devToolsEnabled\(\)/);
  assert.match(server, /if \(devMatch\) \{\s*if \(!devTools\)/);
  assert.match(server, /if \(parseArtworkDevUrl\(req\.url\)\) \{\s*if \(!devTools\)/);
  assert.doesNotMatch(server, /authConfig\.mode !== 'local'\)\s*\{\s*return reply\(res, 403/);
  assert.match(server, /authConfig\.mode === 'local_account' && isMutatingMethod\(req\.method\)/);
  assert.match(server, /assertCsrf\(session, req\.headers\['x-csrf-token'\]\)/);
  for (const route of ['/auth/bootstrap', '/auth/login', '/auth/logout', '/auth/password', '/auth/me', '/workspace/claim-preview', '/workspace/claim']) {
    assert.ok(server.includes(`'${route}'`), route);
  }
});
