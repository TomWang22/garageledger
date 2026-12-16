#!/usr/bin/env node
/**
 * Stage I3b — register / dry-run / verify Standard performance catalog releases.
 *
 * Registration writes require explicit disposable target selection:
 *   GL_DB_PORT=5556 (required; no default)
 *   GL_DB_NAME=<db> (required; no default)
 *   --schema=<disposable_schema> (required for register; never public)
 *   GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE=1
 *
 * Never prints payload bodies. Does not create attestations, activate pointers,
 * or convert personal workspaces.
 *
 *   node tools/register-performance-catalog-release.mjs dry-run --fixture=... --provider=asec --version=...
 *   node tools/register-performance-catalog-release.mjs register --fixture=... --schema=gl_tmp_... ...
 *   node tools/register-performance-catalog-release.mjs verify --release-id=... [--schema=...]
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';
import {
  DISPOSABLE_PG_PORT,
  FORBIDDEN_PG_PORTS,
  DISPOSABLE_REGISTER_APP_NAME,
  dryRunPerformanceCatalogRegistration,
  normalizeDisposableRegistrationTarget,
  registerPerformanceCatalogRelease,
  registrationSummary,
  verifyPerformanceCatalogRelease,
} from '../server/performance-catalog-store.mjs';

function usage(code = 2) {
  console.error(`Usage:
  register-performance-catalog-release.mjs dry-run|register --fixture=<json> --provider=asec|a9garage|merged --version=<label> --source-url=<uri> [--expected-sha256=<hex>] [--lineage-json=<path>] [--schema=<disposable>]
  register-performance-catalog-release.mjs verify --release-id=<id> | --provider=... --version=... [--schema=<disposable>]

  Register requires:
    GL_DB_PORT=${DISPOSABLE_PG_PORT}  GL_DB_NAME=<db>  GL_DB_PASSWORD=…
    --schema=<non-public disposable schema>
    GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE=1

  --lineage-json must be a provenance object, e.g. {"merged_lineage":{"asec_sha256":"…","a9_sha256":"…","policy_id":"merged_strict","policy_version":1}}
  (not the lineage object alone). Authorization-bearing provenance grants are rejected; redistribution_authorized is always stored false.`);
  process.exit(code);
}

function arg(name, argv) {
  const prefix = `--${name}=`;
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

function hasFlag(name, argv) {
  return argv.includes(`--${name}`);
}

function loadBody(fixturePath) {
  const raw = JSON.parse(readFileSync(resolve(fixturePath), 'utf8'));
  if (raw && typeof raw === 'object' && raw.body && typeof raw.body === 'object') return raw.body;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  throw new Error('fixture must be a tree map object or { body: tree }');
}

function requireExplicitEnv(name) {
  const value = process.env[name];
  if (value == null || value === '') {
    throw new Error(`${name} required (no implicit default)`);
  }
  return value;
}

function poolFromEnv({forRegister}) {
  const portRaw = requireExplicitEnv('GL_DB_PORT');
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`GL_DB_PORT must be an integer port; got ${portRaw}`);
  }
  if (FORBIDDEN_PG_PORTS.includes(port)) {
    throw new Error(`Refusing GL_DB_PORT=${port} (frozen live/ETL). Use disposable ${DISPOSABLE_PG_PORT} + --schema.`);
  }
  if (forRegister && port !== DISPOSABLE_PG_PORT) {
    throw new Error(`Register requires GL_DB_PORT=${DISPOSABLE_PG_PORT}; got ${port}`);
  }
  const database = requireExplicitEnv('GL_DB_NAME');
  const password = requireExplicitEnv('GL_DB_PASSWORD');
  const user = process.env.GL_DB_USER || 'garageledger';
  const host = process.env.GL_DB_HOST || '127.0.0.1';
  const schema = process.env.GL_DB_SCHEMA || null;
  return {
    pool: new pg.Pool({
      host,
      port,
      database,
      user,
      password,
      application_name: forRegister ? DISPOSABLE_REGISTER_APP_NAME : 'gl-pcat-readonly',
    }),
    port,
    database,
    schema,
  };
}

function registrationTargetFromArgs(argv, conn) {
  const schema = arg('schema', argv) || conn.schema;
  if (!schema) {
    throw new Error('--schema=<disposable_schema> required for register (never public)');
  }
  const allow = process.env.GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE === '1';
  return normalizeDisposableRegistrationTarget({
    port: conn.port,
    database: conn.database,
    schema,
    allowDisposableWrite: allow,
  });
}

const argv = process.argv.slice(2);
const mode = argv[0];
if (!mode || hasFlag('help', argv)) usage(mode ? 0 : 2);

const forRegister = mode === 'register';
const conn = poolFromEnv({forRegister});
const pool = conn.pool;
try {
  if (mode === 'verify') {
    const releaseId = arg('release-id', argv);
    const provider = arg('provider', argv);
    const version = arg('version', argv);
    const schema = arg('schema', argv) || conn.schema;
    const client = await pool.connect();
    try {
      if (schema) {
        if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error(`invalid --schema=${schema}`);
        await client.query(`SET search_path TO "${schema}"`);
      }
      const result = await verifyPerformanceCatalogRelease(client, {releaseId, provider, version});
      console.log(JSON.stringify(registrationSummary(result), null, 2));
      process.exitCode = result.status === 'verified' ? 0 : 1;
    } finally {
      client.release();
    }
  } else if (mode === 'dry-run' || mode === 'register') {
    const fixture = arg('fixture', argv);
    const provider = arg('provider', argv);
    const version = arg('version', argv);
    const sourceUrl = arg('source-url', argv) || (fixture ? `fixture://${fixture}` : null);
    const expectedSha256 = arg('expected-sha256', argv);
    const lineagePath = arg('lineage-json', argv);
    if (!fixture || !provider || !version || !sourceUrl) usage();
    const body = loadBody(fixture);
    let provenance = {};
    if (lineagePath) {
      provenance = JSON.parse(readFileSync(resolve(lineagePath), 'utf8'));
    }
    const input = {provider, version, sourceUrl, body, expectedSha256, provenance};
    if (mode === 'dry-run') {
      const schema = arg('schema', argv) || conn.schema;
      const client = await pool.connect();
      try {
        if (schema) {
          if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error(`invalid --schema=${schema}`);
          await client.query(`SET search_path TO "${schema}"`);
        }
        const result = await dryRunPerformanceCatalogRegistration(client, input);
        console.log(JSON.stringify(result, null, 2));
        process.exitCode = result.status === 'conflict' ? 1 : 0;
      } finally {
        client.release();
      }
    } else {
      const target = registrationTargetFromArgs(argv, conn);
      const client = await pool.connect();
      try {
        const result = await registerPerformanceCatalogRelease(client, input, target);
        console.log(JSON.stringify(result, null, 2));
        process.exitCode = result.status === 'registered' || result.status === 'already_registered' ? 0 : 1;
      } finally {
        client.release();
      }
    }
  } else {
    usage();
  }
} catch (error) {
  console.error(JSON.stringify({
    ok: false,
    code: error.code || 'error',
    message: error.message,
  }));
  process.exitCode = 1;
} finally {
  await pool.end();
}
