#!/usr/bin/env node
/**
 * Stage G — startup and payload-size measurements for the EVO release path.
 *
 *   node tools/evo-release-measure.mjs --build            # vite build into a temp dir: asset raw/gzip bytes, build time
 *   GL_DB_PORT=5556 node tools/evo-release-measure.mjs --api [--reference=<doc>|synthetic] [--cohort=<audit.json>]
 *
 * --api creates a throwaway schema on disposable 5556, applies migrations
 * 001–006, publishes EVO releases there (private document when present,
 * otherwise the synthetic Shelby fixture), cold-starts server/local.mjs against
 * that schema, and measures: API cold start, release list, every per-car
 * lazy load (pinned to the published releases), the unpinned load (no pointer
 * → row null), and the total for a garage cohort (Stage F audit cohort ids).
 * No pointer is activated; the schema is dropped afterwards. 5545 / 5544 are
 * never addressed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {buildEvoReferenceDocument, normalizeA9EvoDocument, normalizeAsecEvoDocument} from '../src/evo-reference.js';
import {buildEvoReleases} from '../src/evo-catalog-release.js';
import {publishEvoReleases} from '../server/evo-catalog-store.mjs';
import {DEFAULT_REFERENCE} from './evo-catalog-publish.mjs';
import {DEFAULT_OUT as AUDIT_OUT} from './evo-personal-reconciliation-audit.mjs';
import {createIsolatedSchema, freePort} from '../tests/helpers/local-account-fixture.js';
import {shelbyRaw} from '../tests/helpers/evo-shelby-fixture.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DISPOSABLE_DB_PORT = 5556;
const DEFAULT_COHORT = path.join(AUDIT_OUT, 'reconciliation-audit-latest.json');

/** Validate arguments. Pure. */
export function resolveMeasurePlan(argv, env = {}) {
  const flags = new Set();
  const values = {};
  for (const arg of argv) {
    const match = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`Unrecognized argument: ${arg}`);
    if (match[2] === undefined) flags.add(match[1]);
    else values[match[1]] = match[2];
  }
  for (const flag of flags) if (!['build', 'api'].includes(flag)) throw new Error(`Unknown flag --${flag}`);
  for (const name of Object.keys(values)) {
    if (!['reference', 'cohort', 'out'].includes(name)) throw new Error(`Unknown option --${name}`);
  }
  if (!flags.size) throw new Error('Choose --build and/or --api');
  const plan = {
    build: flags.has('build'),
    api: flags.has('api'),
    reference: values.reference ?? (fs.existsSync(DEFAULT_REFERENCE) ? DEFAULT_REFERENCE : 'synthetic'),
    cohort: values.cohort ?? (fs.existsSync(DEFAULT_COHORT) ? DEFAULT_COHORT : null),
    out: values.out ?? null,
  };
  if (plan.api && Number(env.GL_DB_PORT) !== DISPOSABLE_DB_PORT) {
    throw new Error(`--api measures on disposable port ${DISPOSABLE_DB_PORT} only (set GL_DB_PORT=5556)`);
  }
  if (plan.api && !env.GL_DB_PASSWORD) throw new Error('--api requires GL_DB_PASSWORD');
  return plan;
}

export function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  const round = (n) => Math.round(n * 10) / 10;
  return {
    n: sorted.length,
    min: round(sorted[0]),
    mean: round(sorted.reduce((a, b) => a + b, 0) / sorted.length),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1]),
    total: round(sorted.reduce((a, b) => a + b, 0)),
  };
}

/** Long free-text strings from the private document; none may appear in client bundles. */
function referenceSentinels(reference) {
  if (reference === 'synthetic' || !fs.existsSync(reference)) return [];
  const doc = JSON.parse(fs.readFileSync(reference, 'utf8'));
  const out = [];
  for (const vehicle of doc.vehicles ?? []) {
    for (const bundle of Object.values(vehicle.bundles ?? {})) {
      for (const parts of Object.values(bundle?.parts ?? {})) {
        for (const part of parts) if (typeof part.description === 'string' && part.description.length > 40) out.push(part.description);
      }
    }
  }
  return out.filter((_, index) => index % 25 === 0).slice(0, 12);
}

export async function measureBuild(reference) {
  const sentinels = referenceSentinels(reference);
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-stage-g-build-'));
  try {
    const started = performance.now();
    await build({
      configFile: path.join(REPO_ROOT, 'vite.config.js'),
      root: REPO_ROOT,
      logLevel: 'silent',
      build: {outDir, emptyOutDir: true},
    });
    const buildMs = Math.round(performance.now() - started);
    const assets = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|css|html)$/.test(entry.name)) {
          const bytes = fs.readFileSync(full);
          assets.push({file: path.relative(outDir, full), bytes: bytes.length, gzip: zlib.gzipSync(bytes).length});
        }
      }
    };
    walk(outDir);
    assets.sort((a, b) => b.bytes - a.bytes);
    const js = assets.filter((asset) => asset.file.endsWith('.js'));
    const evoDocumentBundled = sentinels.length
      ? js.some((asset) => {
        const text = fs.readFileSync(path.join(outDir, asset.file), 'utf8');
        return sentinels.some((sentinel) => text.includes(sentinel));
      })
      : null;
    return {
      build_ms: buildMs,
      assets,
      totals: {
        js_bytes: js.reduce((n, a) => n + a.bytes, 0),
        js_gzip: js.reduce((n, a) => n + a.gzip, 0),
        css_bytes: assets.filter((a) => a.file.endsWith('.css')).reduce((n, a) => n + a.bytes, 0),
      },
      evo_reference_document_bundled: evoDocumentBundled,
      evo_reference_sentinels_checked: sentinels.length,
    };
  } finally {
    fs.rmSync(outDir, {recursive: true, force: true});
  }
}

function syntheticDocument() {
  const acquiredAt = '2026-12-13T06:00:00.000Z';
  return buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt})],
    a9Vehicles: [normalizeA9EvoDocument(shelbyRaw(), {displayName: 'Ford Shelby GT350R', acquiredAt})],
    acquiredAt,
  });
}

async function startApi(schema) {
  const apiPort = await freePort();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-stage-g-api-'));
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, GL_DB_PASSWORD: process.env.GL_DB_PASSWORD,
    GL_DB_PORT: String(DISPOSABLE_DB_PORT), GL_API_PORT: String(apiPort), GL_API_BIND: '127.0.0.1',
    GL_ENV: 'development', GL_PERSONAL_STORE: 'dual', GL_AUTH_MODE: 'local_account',
    GL_BOOTSTRAP_TOKEN: randomBytes(24).toString('hex'), PGOPTIONS: `-c search_path=${schema},public`,
  };
  const started = performance.now();
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'server/local.mjs')], {cwd, env, stdio: 'ignore'});
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const stop = async () => {
    child.kill();
    await exited;
    fs.rmSync(cwd, {recursive: true, force: true});
  };
  const base = `http://127.0.0.1:${apiPort}`;
  for (let i = 0; i < 400 && child.exitCode === null; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return {base, stop, coldStartMs: Math.round(performance.now() - started)};
    } catch { /* not listening yet */ }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await stop();
  throw new Error('API did not start');
}

async function timedGet(url) {
  const started = performance.now();
  const response = await fetch(url);
  const text = await response.text();
  return {status: response.status, ms: performance.now() - started, bytes: Buffer.byteLength(text), body: JSON.parse(text)};
}

function readCohort(file) {
  if (!file) return null;
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {source: path.basename(file), workspace_revision: report.workspace?.revision ?? null, car_ids: report.cohort_ids ?? []};
}

export async function measureApi(plan) {
  const reference = plan.reference === 'synthetic'
    ? {doc: syntheticDocument(), name: 'synthetic-shelby'}
    : {doc: JSON.parse(fs.readFileSync(plan.reference, 'utf8')), name: path.basename(plan.reference)};
  const db = await createIsolatedSchema();
  let api = null;
  try {
    await db.pool.query(fs.readFileSync(path.join(REPO_ROOT, 'db/006_evo_catalog_publication.sql'), 'utf8'));
    const client = await db.pool.connect();
    let published;
    const publishStarted = performance.now();
    try {
      published = await publishEvoReleases(client, buildEvoReleases(reference.doc), {
        publishedBy: 'stage-g-measure', reuseAttestation: true,
      });
    } finally {
      client.release();
    }
    const publishMs = Math.round(performance.now() - publishStarted);
    const pins = Object.fromEntries(published.map((r) => [r.provider === 'asec-evo' ? 'asec' : 'a9garage', r.release_id]));
    const {rows: carRows} = await db.pool.query(
      `SELECT car_id, array_agg(r.provider ORDER BY r.provider) AS providers
       FROM car_versions v JOIN catalog_releases r ON r.id = v.release_id
       WHERE r.kind = 'evo_reference' GROUP BY car_id ORDER BY car_id`,
    );
    const {rows: [footprint]} = await db.pool.query(
      `SELECT pg_total_relation_size('evo_parts') AS evo_parts, pg_total_relation_size('car_versions') AS car_versions`,
    );

    api = await startApi(db.schema);
    const list = await timedGet(`${api.base}/catalog/evo-reference`);
    const perCar = [];
    for (const {car_id: carId, providers} of carRows) {
      const query = new URLSearchParams();
      if (providers.includes('asec-evo')) query.set('asec_release', pins.asec);
      if (providers.includes('a9garage-evo')) query.set('a9garage_release', pins.a9garage);
      const result = await timedGet(`${api.base}/catalog/evo-reference/${carId}?${query}`);
      perCar.push({car_id: carId, status: result.status, ms: Math.round(result.ms * 10) / 10, bytes: result.bytes,
        served: Object.entries(result.body.row?.bundles ?? {}).filter(([, b]) => b).map(([p]) => p)});
    }
    const unpinned = await timedGet(`${api.base}/catalog/evo-reference/${carRows[0]?.car_id ?? 'none'}`);
    const cohort = readCohort(plan.cohort);
    const byCar = new Map(perCar.map((row) => [row.car_id, row]));
    const cohortRows = cohort ? cohort.car_ids.map((id) => byCar.get(id)).filter(Boolean) : [];
    return {
      reference: {name: reference.name, vehicles: carRows.length},
      publish_ms: publishMs,
      published: published.map(({provider, release_id, sha256, vehicles, parts}) => ({provider, release_id, sha256, vehicles, parts})),
      pg_footprint_bytes: {evo_parts: Number(footprint.evo_parts), car_versions: Number(footprint.car_versions)},
      api_cold_start_ms: api.coldStartMs,
      release_list: {status: list.status, bytes: list.bytes, ms: Math.round(list.ms * 10) / 10, activated: list.body.activated},
      per_car: {bytes: stats(perCar.map((r) => r.bytes)), ms: stats(perCar.map((r) => r.ms)), rows: perCar},
      unpinned_no_pointer: {status: unpinned.status, bytes: unpinned.bytes, row: unpinned.body.row ?? null},
      cohort: cohort
        ? {
          source: cohort.source,
          workspace_revision: cohort.workspace_revision,
          cohort_cars: cohort.car_ids.length,
          served_from_release: cohortRows.length,
          requests: cohort.car_ids.length,
          bytes: cohortRows.reduce((n, r) => n + r.bytes, 0),
          sequential_ms: Math.round(cohortRows.reduce((n, r) => n + r.ms, 0)),
          slowest_ms: cohortRows.length ? Math.max(...cohortRows.map((r) => r.ms)) : null,
        }
        : null,
      pointer_activated: false,
      schema_dropped: true,
    };
  } finally {
    await api?.stop();
    await db.drop();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const plan = resolveMeasurePlan(process.argv.slice(2), process.env);
    const result = {schema: 'garageledger-evo-release-measure-1', generated_at: new Date().toISOString()};
    if (plan.build) result.build = await measureBuild(plan.reference);
    if (plan.api) result.api = await measureApi(plan);
    const body = `${JSON.stringify(result, null, 2)}\n`;
    if (plan.out) {
      const resolved = path.resolve(plan.out);
      if (resolved.startsWith(REPO_ROOT + path.sep)) throw new Error('Refusing to write measurements into the repository tree');
      fs.writeFileSync(resolved, body, {mode: 0o600});
    }
    process.stdout.write(body);
  } catch (error) {
    console.error(`evo-release-measure: ${error.message}`);
    process.exitCode = 1;
  }
}
