#!/usr/bin/env node
/**
 * Publish / activate / deactivate / rollback a9garage-rank releases.
 * Default: dry-run. Writes require explicit --confirm and target schema.
 * Never publishes the operator public catalog unless --allow-operator-public
 * is also supplied (not used for Approach 3; actual acquired artifact remains unauthorized).
 *
 * Usage examples:
 *   node tools/rank-catalog-publish.mjs --file=fixture.json --dry-run
 *   node tools/rank-catalog-publish.mjs --file=fixture.json --schema=gl_account_test_… --confirm --publish --attest-reuse --published-by=test
 *   node tools/rank-catalog-publish.mjs --schema=… --confirm --activate --release-id=1 --actor=test
 */
import fs from 'node:fs';
import pg from 'pg';
import {
  activateRankRelease,
  deactivateRankRelease,
  listRankReleases,
  publishRankRelease,
  rankReleaseSha256,
  rollbackRankRelease,
} from '../server/rank-catalog-store.mjs';
import {RANK_RELEASE_PROVIDER, assertRankEnvelope} from '../src/rank-catalog-release.js';

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}
function has(flag) {
  return process.argv.includes(`--${flag}`);
}

const file = arg('file');
const schema = arg('schema');
const releaseId = arg('release-id');
const actor = arg('actor') || arg('published-by') || 'operator';
const port = Number(process.env.GL_DB_PORT || arg('port') || 5556);
const password = process.env.GL_DB_PASSWORD;
const confirm = has('confirm');
const dryRun = has('dry-run') || !confirm;
const doPublish = has('publish');
const doActivate = has('activate');
const doDeactivate = has('deactivate');
const doRollback = has('rollback');
const attest = has('attest-reuse');
const allowOperatorPublic = has('allow-operator-public');

if (!password) throw new Error('GL_DB_PASSWORD required');
if (port !== 5556 && !has('confirm-non-5556')) {
  throw new Error('Refusing non-5556 without --confirm-non-5556');
}
if (!dryRun && !schema && !allowOperatorPublic) {
  throw new Error('Writes require --schema=<isolated> (or explicit --allow-operator-public, not for Approach 3)');
}
if (schema === 'public' && !allowOperatorPublic) {
  throw new Error('Refusing schema=public without --allow-operator-public');
}

const pool = new pg.Pool({
  host: '127.0.0.1',
  port,
  user: 'garageledger',
  database: 'garageledger',
  password,
  options: schema ? `-c search_path=${schema},public` : undefined,
});

const client = await pool.connect();
try {
  if (schema) {
    const {rows} = await client.query(
      `SELECT nspname FROM pg_namespace WHERE nspname = $1`, [schema]);
    if (!rows.length) throw new Error(`Schema not found: ${schema}`);
  }

  if (doPublish) {
    if (!file) throw new Error('--file required for --publish');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assertRankEnvelope(doc);
    const sha256 = rankReleaseSha256(doc);
    const plan = {
      action: 'publish',
      provider: RANK_RELEASE_PROVIDER,
      version: doc.version,
      cars: doc.cars.length,
      sha256,
      reuse_authorized: doc.reuse_authorized === true,
      redistribution_authorized: doc.redistribution_authorized === true,
      schema: schema || 'default',
      dryRun,
    };
    console.log(JSON.stringify(plan, null, 2));
    if (dryRun) return;
    if (!attest) throw new Error('--attest-reuse required for publish');
    const attested = {...doc, reuse_authorized: true, redistribution_authorized: false};
    const result = await publishRankRelease(client, attested, {
      publishedBy: actor,
      reuseAttestation: true,
      allowPublicSchema: allowOperatorPublic,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (doActivate) {
    const plan = {action: 'activate', releaseId, actor, schema: schema || 'default', dryRun};
    console.log(JSON.stringify(plan, null, 2));
    if (dryRun) return;
    console.log(JSON.stringify(await activateRankRelease(client, {releaseId, actor}), null, 2));
    return;
  }
  if (doDeactivate) {
    const plan = {action: 'deactivate', actor, schema: schema || 'default', dryRun};
    console.log(JSON.stringify(plan, null, 2));
    if (dryRun) return;
    console.log(JSON.stringify(await deactivateRankRelease(client, {actor}), null, 2));
    return;
  }
  if (doRollback) {
    const plan = {action: 'rollback', releaseId, actor, schema: schema || 'default', dryRun};
    console.log(JSON.stringify(plan, null, 2));
    if (dryRun) return;
    console.log(JSON.stringify(await rollbackRankRelease(client, {releaseId, actor}), null, 2));
    return;
  }

  console.log(JSON.stringify(await listRankReleases(client), null, 2));
} finally {
  client.release();
  await pool.end();
}
