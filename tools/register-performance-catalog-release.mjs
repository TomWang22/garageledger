#!/usr/bin/env node
/**
 * Stage I3b — register / dry-run / verify Standard performance catalog releases.
 *
 * Disposable schemas only for writes. Never prints payload bodies.
 * Does not create attestations, activate pointers, or convert personal workspaces.
 *
 *   node tools/register-performance-catalog-release.mjs dry-run --fixture=... --provider=asec --version=...
 *   node tools/register-performance-catalog-release.mjs register --fixture=... ...
 *   node tools/register-performance-catalog-release.mjs verify --release-id=...
 *
 * Requires GL_DB_* and that db/008 has been applied on the target search_path.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';
import {
  dryRunPerformanceCatalogRegistration,
  registerPerformanceCatalogRelease,
  registrationSummary,
  verifyPerformanceCatalogRelease,
} from '../server/performance-catalog-store.mjs';

function usage(code = 2) {
  console.error(`Usage:
  register-performance-catalog-release.mjs dry-run|register --fixture=<json> --provider=asec|a9garage|merged --version=<label> --source-url=<uri> [--expected-sha256=<hex>] [--lineage-json=<path>]
  register-performance-catalog-release.mjs verify --release-id=<id> | --provider=... --version=...

  --lineage-json must be a provenance object, e.g. {"merged_lineage":{"asec_sha256":"…","a9_sha256":"…","policy_id":"merged_strict","policy_version":1}}
  (not the lineage object alone). Registration always stores redistribution_authorized=false.`);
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

function poolFromEnv() {
  const port = Number(process.env.GL_DB_PORT || 0);
  if (port === 5545 || port === 5544) {
    throw new Error(`Refusing GL_DB_PORT=${port} (frozen live/ETL). Use disposable 5556 + search_path.`);
  }
  if (!process.env.GL_DB_PASSWORD) throw new Error('GL_DB_PASSWORD required');
  return new pg.Pool({
    host: process.env.GL_DB_HOST || '127.0.0.1',
    port: port || 5556,
    database: process.env.GL_DB_NAME || 'garageledger',
    user: process.env.GL_DB_USER || 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  });
}

const argv = process.argv.slice(2);
const mode = argv[0];
if (!mode || hasFlag('help', argv)) usage(mode ? 0 : 2);

const pool = poolFromEnv();
try {
  if (mode === 'verify') {
    const releaseId = arg('release-id', argv);
    const provider = arg('provider', argv);
    const version = arg('version', argv);
    const result = await verifyPerformanceCatalogRelease(pool, {releaseId, provider, version});
    console.log(JSON.stringify(registrationSummary(result), null, 2));
    process.exitCode = result.status === 'verified' ? 0 : 1;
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
      const result = await dryRunPerformanceCatalogRegistration(pool, input);
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.status === 'conflict' ? 1 : 0;
    } else {
      const client = await pool.connect();
      try {
        const result = await registerPerformanceCatalogRelease(client, input);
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
