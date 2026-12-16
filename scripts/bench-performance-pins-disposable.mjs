/**
 * Stage I4c benchmark: legacy embedded vs dual-write vs pins-only.
 *
 * Synthetic 276-car fixture (Venom arithmetic + one Shelby EVO car).
 * Never reads or writes account:fdd44f8b, tw5126, port 5545, or port 5544.
 * Does not enable GL_WORKSPACE_PINS_ONLY or GL_DROP_DURABLE_CATALOG_MIRROR.
 * Pins-only here is a storage shape (no embedded trees), not the I5 flag.
 *
 * In-process phase always runs. The Postgres phase runs only when the caller
 * exports GL_DB_PORT=5556 and GL_DB_PASSWORD (disposable isolated stack).
 * createIsolatedSchema applies 001–005; this script also applies 006, 007, 008.
 *
 *   node --max-old-space-size=8192 scripts/bench-performance-pins-disposable.mjs [--out=path.json]
 *
 * Measures stay on separate keys:
 *   serialized workspace UTF-8, durable TOAST, HTTP transfer, server/client heap,
 *   browser-cache vs 2MiB, save/hydrate latency, backup/export size, calculation parity.
 */
import {execFileSync, spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {jsonEqual} from '../src/catalog-mirror.js';
import {expandDurableWorkspaceState} from '../src/expand-durable-workspace.js';
import {empty, ingest} from '../src/model.js';
import {WORKSPACE_BROWSER_CACHE_BUDGET_BYTES, cacheWorkspaceLocally} from '../src/workspace-browser-cache.js';
import {
  annotateWorkspaceRead,
  buildWorkspacePutBody,
  fingerprintWorkspaceReferences,
} from '../src/workspace-reference-fingerprint.js';
import {savePersonalState} from '../server/personal-store.mjs';
import {
  DISPOSABLE_PG_PORT,
  registerPerformanceCatalogRelease,
} from '../server/performance-catalog-store.mjs';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../tests/helpers/local-account-fixture.js';
import {
  REPRESENTATIVE_CAR_COUNT,
  SHELBY_CAR_ID,
  buildPerformanceTrees,
  buildRepresentations,
  fakeLoadFromBundle,
  runCalculationParity,
} from '../tests/fixtures/performance-catalog/representative-276.js';

const FROZEN_ACCOUNT = 'fdd44f8b';
const FROZEN_WORKSPACE = 'tw5126';
const FORBIDDEN_PORTS = new Set(['5544', '5545']);
const DISPOSABLE_OWNER = 'account:i4c00000-0000-4000-8000-000000000276';
const ARMS = ['legacy', 'dual_write', 'pins_only'];
const MIB = 1024 * 1024;
const ITER = {inProcess: 3, ramProbe: 3, pgSave: 2, pgReload: 2, pgExport: 1};
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const selfPath = fileURLToPath(import.meta.url);
const MIGRATIONS = [
  '006_evo_catalog_publication.sql',
  '007_evo_pointer_deactivate.sql',
  '008_performance_catalog_releases.sql',
];

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, ...rest] = arg.replace(/^--/, '').split('=');
  return [key, rest.length ? rest.join('=') : true];
}));

const bytes = (text) => Buffer.byteLength(text);
const mib = (n) => Math.round((n / MIB) * 100) / 100;

function fail(message) {
  console.error(message);
  process.exit(2);
}

function pct(sorted, p) {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function summarize(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const r = (v) => Math.round(v * 10) / 10;
  return {n: sorted.length, p50: r(pct(sorted, 50)), p95: r(pct(sorted, 95)), min: r(sorted[0]), max: r(sorted.at(-1))};
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

function sliceBytes(state) {
  const text = (value) => bytes(JSON.stringify(value ?? null));
  return {
    cars: text(state?.cars),
    catalog: text(state?.catalog),
    catalogViews: text(state?.catalogViews),
    reference_pins: text(state?.reference_pins),
    performance_release_trees: text(state?.performance_release_trees),
  };
}

function releaseRecord(bundle, provider) {
  const pin = provider === 'asec' ? bundle.pins.asec : bundle.pins.a9;
  return {
    id: String(pin.release_id),
    provider,
    version: provider === 'asec' ? bundle.asecVersion : bundle.a9Version,
    sha256: pin.sha256,
    kind: 'performance',
    provenance: {kind: 'performance', storage_registration_only: true},
    body: provider === 'asec' ? bundle.asecBody : bundle.a9Body,
    content_sha256: pin.sha256,
    has_payload: true,
  };
}

function fakePool(bundle) {
  const captured = {};
  const client = {
    async query(sql, params = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: []};
      if (sql.includes('set_config')) return {rows: []};
      if (sql.includes('INSERT INTO workspaces')) {
        captured.workspace_row_bytes = bytes(params[1]);
        return {rows: [{revision: '1'}]};
      }
      if (sql.includes('FROM catalog_releases') && sql.includes('sha256 = $2')) {
        const provider = params[2];
        const sha = params[1];
        const hit = releaseRecord(bundle, provider);
        if (!hit || hit.sha256 !== sha) return {rows: []};
        return {rows: [hit]};
      }
      if (sql.includes('FROM catalog_releases') && sql.includes('r.id = $1')) {
        const id = String(params[0]);
        const provider = params[1];
        const hit = releaseRecord(bundle, provider);
        if (!hit || hit.id !== id) return {rows: []};
        return {rows: [hit]};
      }
      if (sql.includes('FROM catalog_releases') && sql.includes('WHERE id = $1')) {
        const id = String(params[0]);
        const hit = [releaseRecord(bundle, 'asec'), releaseRecord(bundle, 'a9garage')].find((row) => row.id === id);
        return {rows: hit ? [{id: hit.id, provider: hit.provider, kind: hit.kind}] : []};
      }
      if (sql.includes('FOR UPDATE')) return {rows: []};
      throw new Error(`Unexpected SQL in pins bench fake pool: ${sql.slice(0, 220)}`);
    },
    release() {},
  };
  return {pool: {connect: async () => client}, captured};
}

function ramProbe(kind, file, releases) {
  const probeArgs = ['--expose-gc', selfPath, `--ram-probe=${kind}`, `--file=${file}`];
  if (releases) probeArgs.push(`--releases=${releases}`);
  const deltas = [];
  for (let i = 0; i < ITER.ramProbe; i += 1) {
    const out = spawnSync(process.execPath, probeArgs, {encoding: 'utf8'});
    if (out.status !== 0) throw new Error(`RAM probe ${kind} failed: ${out.stderr || out.stdout}`);
    deltas.push(JSON.parse(out.stdout).heap_delta_bytes);
  }
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return {heap_bytes_median: median, heap_mib: mib(median), samples: deltas.length};
}

/**
 * Warm every arm, then rotate which arm runs first so JIT and heap growth
 * do not favor legacy over pins-only.
 */
async function timeArms(iterations, arms, warmup = 1) {
  for (let i = 0; i < warmup; i += 1) {
    for (const arm of arms) await arm.fn(-1);
  }
  const buckets = Object.fromEntries(arms.map((arm) => [arm.key, []]));
  for (let i = 0; i < iterations; i += 1) {
    const shift = i % arms.length;
    const order = arms.slice(shift).concat(arms.slice(0, shift));
    for (const arm of order) {
      const started = performance.now();
      await arm.fn(i);
      buckets[arm.key].push(performance.now() - started);
    }
  }
  return Object.fromEntries(Object.entries(buckets).map(([key, values]) => [key, summarize(values)]));
}

function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/).map((entry) => entry.split(';')[0].trim()).filter(Boolean).join('; ');
}

function assertNotFrozen(ownerKey) {
  if (!ownerKey || ownerKey.includes(FROZEN_ACCOUNT) || ownerKey.includes(FROZEN_WORKSPACE)) {
    throw new Error(`Refusing frozen or missing owner ${ownerKey}`);
  }
}

function stateFor(bundle, arm) {
  if (arm === 'legacy') return bundle.states.legacy;
  if (arm === 'dual_write') return bundle.states.dual;
  if (arm === 'pins_only') return bundle.states.pinsOnly;
  throw new Error(`Unknown arm ${arm}`);
}

if (args['ram-probe']) {
  const heap = () => {
    global.gc();
    global.gc();
    return process.memoryUsage().heapUsed;
  };
  let load = async () => ({status: 'missing', release_id: '', provider: ''});
  if (typeof args.releases === 'string') {
    load = fakeLoadFromBundle(JSON.parse(readFileSync(args.releases, 'utf8')));
  }
  const before = heap();
  let text = readFileSync(args.file, 'utf8');
  let held;
  const kind = args['ram-probe'];
  if (kind === 'parse') held = JSON.parse(text);
  else if (kind === 'parse_expand') held = await expandDurableWorkspaceState(JSON.parse(text), load);
  else if (kind === 'client_hydrate') held = ingest(empty(), JSON.parse(text).state);
  else throw new Error(`Unknown probe ${kind}`);
  text = null;
  await new Promise((resolve) => setTimeout(resolve, 50));
  const after = heap();
  process.stdout.write(JSON.stringify({
    heap_delta_bytes: after - before,
    keys: held && typeof held === 'object' ? Object.keys(held).length : 0,
  }));
  process.exit(0);
}

if (process.env.GL_DROP_DURABLE_CATALOG_MIRROR === 'true' || process.env.GL_WORKSPACE_PINS_ONLY === 'true') {
  fail('Refusing to bench with GL_DROP_DURABLE_CATALOG_MIRROR or GL_WORKSPACE_PINS_ONLY enabled');
}
if (FORBIDDEN_PORTS.has(String(process.env.GL_DB_PORT || ''))) {
  fail(`Refusing frozen port ${process.env.GL_DB_PORT}`);
}

async function inProcessPhase(report, bundle, scratch) {
  const load = fakeLoadFromBundle(bundle);
  const durable = {
    legacy: JSON.stringify(bundle.states.legacy),
    dual_write: JSON.stringify(bundle.states.dual),
    pins_only: JSON.stringify(bundle.states.pinsOnly),
  };
  report.fixture.slices_bytes = {
    legacy: sliceBytes(bundle.states.legacy),
    dual_write: sliceBytes(bundle.states.dual),
    pins_only: sliceBytes(bundle.states.pinsOnly),
    asec_tree: bytes(JSON.stringify(bundle.asecBody)),
    a9_tree: bytes(JSON.stringify(bundle.a9Body)),
  };
  report.serialized_workspace = {
    definition: 'UTF-8 bytes of the durable workspaces.state JSON before TOAST compression. Separate from HTTP and heap.',
    legacy_bytes: bytes(durable.legacy),
    dual_write_bytes: bytes(durable.dual_write),
    pins_only_bytes: bytes(durable.pins_only),
    legacy_mib: mib(bytes(durable.legacy)),
    dual_write_mib: mib(bytes(durable.dual_write)),
    pins_only_mib: mib(bytes(durable.pins_only)),
  };

  const expanded = {};
  const annotated = {};
  for (const arm of ARMS) {
    const state = await expandDurableWorkspaceState(JSON.parse(durable[arm]), load);
    expanded[arm] = state;
    annotated[arm] = await annotateWorkspaceRead({revision: '1', state, store: 'jsonb'});
  }
  const getBody = Object.fromEntries(ARMS.map((arm) => [arm, JSON.stringify(annotated[arm])]));
  const putFull = {};
  const putOmit = {};
  for (const arm of ARMS) {
    const state = stateFor(bundle, arm);
    putFull[arm] = bytes(JSON.stringify(await buildWorkspacePutBody({state, revision: 0, forceFullSave: true})));
    const fingerprint = await fingerprintWorkspaceReferences(state);
    putOmit[arm] = bytes(JSON.stringify(await buildWorkspacePutBody({
      state,
      revision: 1,
      acknowledgedReferenceFingerprint: fingerprint,
    })));
  }
  report.http_transfer = {
    definition: 'Request/response body bytes with no Content-Encoding. GET is the expanded read (expandPinsV1 + annotate), not the durable row.',
    get_workspace_response_bytes: Object.fromEntries(ARMS.map((arm) => [arm, bytes(getBody[arm])])),
    put_full_request_bytes: putFull,
    put_omit_request_bytes: putOmit,
    get_response_slices_bytes: Object.fromEntries(ARMS.map((arm) => [arm, sliceBytes(annotated[arm].state)])),
    note: 'Document GET stays expanded for every representation, including pins-only. Expand also attaches performance_release_trees, so a pins GET can exceed the legacy GET. Pins-only PUT is not an enabled client path while GL_WORKSPACE_PINS_ONLY stays off; ingest still requires catalog. put_* bytes are the bodies a client would send, measured in-process.',
  };

  const cache = {};
  for (const arm of ARMS) {
    const expandedState = ingest(empty(), annotated[arm].state);
    const session = cacheWorkspaceLocally(`i4c-${arm}`, expandedState, {storage: memoryStorage()});
    const durableRow = JSON.parse(durable[arm]);
    const stub = cacheWorkspaceLocally(`i4c-${arm}-durable`, durableRow, {storage: memoryStorage()});
    cache[arm] = {
      expanded_session_bytes: session.bytes,
      expanded_session_reason: session.reason,
      expanded_session_fits_budget: session.bytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
      durable_row_bytes: stub.bytes,
      durable_row_reason: stub.reason,
      durable_row_fits_budget: stub.bytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
    };
  }
  report.encoded_browser_cache = {
    definition: 'UTF-8 bytes cacheWorkspaceLocally would write. expanded_session is the hydrated GET working copy (what the client caches today). durable_row is the slim JSON only — a hypothetical stub, not the current cache.',
    budget_bytes: WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
    arms: cache,
  };

  report.backup_export_size = {
    definition: 'UTF-8 bytes of annotateWorkspaceRead export JSON. Export stays expanded (same wire shape as GET, plus exportedAt).',
    bytes: {},
  };
  for (const arm of ARMS) {
    const exported = await annotateWorkspaceRead(annotated[arm], {exportedAt: '2026-12-16T00:00:00.000Z'});
    report.backup_export_size.bytes[arm] = bytes(JSON.stringify(exported));
  }

  const parity = await runCalculationParity(bundle, load);
  report.calculation_parity = {
    ok: parity.ok,
    matched: parity.matched,
    total: parity.total,
    unlocked: parity.unlocked,
    calculated_merged_ranks: parity.calculated_merged_ranks,
    catalog_equal: parity.catalog_equal,
    dual_write_catalog_equal: parity.dual_write_catalog_equal,
    dual_write_error: parity.dual_write_error,
    shelby_evo_calculated: parity.shelby_evo_calculated,
    shelby_evo: parity.shelby_evo,
    sort_equal: parity.sort_equal,
    failures: parity.failures,
  };

  const profiles = {legacy: [], dual_write: [], pins_only: []};
  const saveMs = await timeArms(ITER.inProcess, ARMS.map((arm) => ({
    key: arm,
    fn: async (i) => {
      const {pool, captured} = fakePool(bundle);
      const saved = await savePersonalState(pool, DISPOSABLE_OWNER, 0, stateFor(bundle, arm), 'jsonb', {
        profile: true,
        dropDurableCatalogMirror: false,
      });
      if (i >= 0) profiles[arm].push({...saved.profile, workspace_row_bytes: captured.workspace_row_bytes});
    },
  })));
  const field = (key) => Object.fromEntries(ARMS.map((arm) => [arm, summarize(profiles[arm].map((profile) => profile[key]))]));
  report.save_latency_in_process = {
    definition: 'savePersonalState wall time on a fake pool (no network or disk). Pins arms include release sha verify. Flag compaction is off.',
    full_save_ms: saveMs,
    resolve_ms: field('resolve_ms'),
    fingerprint_ms: field('fingerprint_ms'),
    catalog_mirror_ms: field('catalog_mirror_ms'),
    workspace_row_bytes: Object.fromEntries(ARMS.map((arm) => [arm, profiles[arm][0]?.workspace_row_bytes ?? null])),
    catalog_mirror_outcome: Object.fromEntries(ARMS.map((arm) => [arm, profiles[arm][0]?.catalog_mirror ?? null])),
  };

  const hydrateMs = await timeArms(ITER.inProcess, ARMS.map((arm) => ({
    key: arm,
    fn: async () => {
      const state = await expandDurableWorkspaceState(JSON.parse(durable[arm]), load);
      await annotateWorkspaceRead({revision: '1', state, store: 'jsonb'});
    },
  })));
  const clientMs = await timeArms(ITER.inProcess, ARMS.map((arm) => ({
    key: arm,
    fn: () => ingest(empty(), JSON.parse(getBody[arm]).state),
  })));
  report.hydration_latency_in_process = {
    definition: 'server: JSON.parse(durable row) + expandDurableWorkspaceState + annotate. client: JSON.parse(GET body) + ingest. GET stays expanded, so client time tracks the expanded body.',
    server_expand_ms: hydrateMs,
    client_hydrate_ms: clientMs,
  };

  const files = {};
  for (const arm of ARMS) {
    files[arm] = join(scratch, `${arm}-row.json`);
    writeFileSync(files[arm], durable[arm]);
    writeFileSync(join(scratch, `${arm}-get.json`), getBody[arm]);
  }
  const releasesPath = join(scratch, 'releases.json');
  writeFileSync(releasesPath, JSON.stringify({
    pins: bundle.pins,
    asecVersion: bundle.asecVersion,
    a9Version: bundle.a9Version,
    asecSha256: bundle.asecSha256,
    a9Sha256: bundle.a9Sha256,
    asecBody: bundle.asecBody,
    a9Body: bundle.a9Body,
  }));
  report.heap_deltas = {
    definition: 'Median V8 heapUsed delta (gc before/after) in a fresh child. server_parsed_row is the durable JSON only. server_after_expand is that parse plus expandPinsV1. client_hydrated_state parses the expanded GET body. These are not the same number.',
    server_parsed_row: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('parse', files[arm])])),
    server_after_expand: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('parse_expand', files[arm], releasesPath)])),
    client_hydrated_state: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('client_hydrate', join(scratch, `${arm}-get.json`))])),
  };
  return {expanded, annotated};
}

function disposableTarget(schema) {
  return {
    port: DISPOSABLE_PG_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    schema,
    allowDisposableWrite: true,
  };
}

async function applyPerformanceMigrations(pool) {
  for (const name of MIGRATIONS) {
    await pool.query(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
  }
}

async function registerTrees(pool, schema, bundle) {
  const client = await pool.connect();
  try {
    const asec = await registerPerformanceCatalogRelease(client, {
      provider: 'asec',
      version: bundle.asecVersion,
      sourceUrl: 'fixture://asec/rep-276',
      body: bundle.asecBody,
      expectedSha256: bundle.asecSha256,
    }, disposableTarget(schema));
    const a9 = await registerPerformanceCatalogRelease(client, {
      provider: 'a9garage',
      version: bundle.a9Version,
      sourceUrl: 'fixture://a9garage/rep-276',
      body: bundle.a9Body,
      expectedSha256: bundle.a9Sha256,
    }, disposableTarget(schema));
    return {asec, a9};
  } finally {
    client.release();
  }
}

async function clearWorkspace(pool, ownerKey) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
    await client.query(`DELETE FROM personal_garages WHERE owner_key = $1`, [ownerKey]);
    await client.query(`DELETE FROM workspaces WHERE id = $1`, [ownerKey]);
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  } finally {
    client.release();
  }
}

async function pgPhase(trees) {
  const db = await createIsolatedSchema();
  if (!db.schema.startsWith('gl_account_test_')) {
    await db.drop();
    fail(`Refusing bench schema ${db.schema}`);
  }
  let api;
  try {
    await applyPerformanceMigrations(db.pool);
    const registered = await registerTrees(db.pool, db.schema, trees);
    const bundle = {
      ...trees,
      ...buildRepresentations(trees, {
        asecReleaseId: registered.asec.release_id,
        a9ReleaseId: registered.a9.release_id,
        asecVersion: trees.asecVersion,
        a9Version: trees.a9Version,
      }),
    };
    if (registered.asec.sha256 !== trees.asecSha256 || registered.a9.sha256 !== trees.a9Sha256) {
      throw new Error('Registered performance sha does not match fixture trees');
    }
    api = await startApi(db.schema, {
      GL_PERSONAL_STORE: 'jsonb',
      GL_DROP_DURABLE_CATALOG_MIRROR: 'false',
    });
    const username = `i4cbench_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(18).toString('hex');
    const boot = await fetch(`${api.base}/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
    });
    if (boot.status !== 201) throw new Error(`Bootstrap failed: ${boot.status} ${(await boot.text()).slice(0, 180)}`);
    const cookie = cookieFromResponse(boot);
    const me = await (await fetch(`${api.base}/auth/me`, {headers: {cookie}})).json();
    assertNotFrozen(me.ownerKey);

    const out = {
      schema_prefix: 'gl_account_test_',
      store: 'jsonb',
      migrations_applied: MIGRATIONS,
      flags: {GL_DROP_DURABLE_CATALOG_MIRROR: false, GL_WORKSPACE_PINS_ONLY: false},
      release_ids: {asec: registered.asec.release_id, a9: registered.a9.release_id},
      note: 'One disposable account, arms measured sequentially. Workspace row cleared between arms. Releases registered once.',
      arms: {},
    };
    const {rows: payloads} = await db.pool.query(
      `SELECT r.provider, octet_length(p.body::text) AS text_bytes, pg_column_size(p.body) AS stored_bytes
         FROM performance_catalog_payloads p
         JOIN catalog_releases r ON r.id = p.release_id
        ORDER BY r.provider`,
    );
    out.durable_release_payloads = {
      definition: 'TOAST size of performance_catalog_payloads.body. Shared by every arm; not part of workspaces.state.',
      rows: payloads.map((row) => ({
        provider: row.provider,
        text_bytes: Number(row.text_bytes),
        stored_bytes: Number(row.stored_bytes),
        text_mib: mib(Number(row.text_bytes)),
        stored_mib: mib(Number(row.stored_bytes)),
      })),
    };

    const catalogs = {};
    for (const arm of ARMS) {
      await clearWorkspace(db.pool, me.ownerKey);
      const state = stateFor(bundle, arm);
      const armOut = {};
      if (arm === 'pins_only') {
        const samples = [];
        let revision = 0;
        for (let i = 0; i < ITER.pgSave; i += 1) {
          const started = performance.now();
          const saved = await savePersonalState(db.pool, me.ownerKey, revision, state, 'jsonb', {
            profile: true,
            dropDurableCatalogMirror: false,
          });
          revision = Number(saved.revision);
          samples.push({e2e: performance.now() - started, profile: saved.profile});
        }
        armOut.save = {
          path: 'savePersonalState jsonb. HTTP PUT is not used: ingest requires catalog, and GL_WORKSPACE_PINS_ONLY stays off.',
          e2e_ms: summarize(samples.map((sample) => sample.e2e)),
          resolve_ms: summarize(samples.map((sample) => sample.profile?.resolve_ms)),
          fingerprint_ms: summarize(samples.map((sample) => sample.profile?.fingerprint_ms)),
          catalog_mirror: samples[0].profile?.catalog_mirror ?? null,
        };
      } else {
        let revision = 0;
        const samples = [];
        for (let i = 0; i < ITER.pgSave; i += 1) {
          const payload = await buildWorkspacePutBody({state, revision, forceFullSave: true});
          payload.profile = true;
          const body = JSON.stringify(payload);
          const started = performance.now();
          const response = await fetch(`${api.base}/workspace`, {
            method: 'PUT',
            headers: {'Content-Type': 'application/json', cookie, 'X-CSRF-Token': me.csrfToken},
            body,
          });
          const raw = await response.text();
          const e2e = performance.now() - started;
          if (response.status !== 200) throw new Error(`PUT ${arm} ${response.status}: ${raw.slice(0, 240)}`);
          const parsed = JSON.parse(raw);
          revision = Number(parsed.revision);
          samples.push({e2e, request_bytes: bytes(body), profile: parsed.profile});
        }
        armOut.save = {
          path: 'HTTP PUT /workspace full snapshot',
          request_bytes: samples[0].request_bytes,
          e2e_ms: summarize(samples.map((sample) => sample.e2e)),
          api_total_ms: summarize(samples.map((sample) => sample.profile?.total_ms)),
          db_ms: summarize(samples.map((sample) => sample.profile?.db_ms)),
          resolve_ms: summarize(samples.map((sample) => sample.profile?.resolve_ms)),
          catalog_mirror: samples[0].profile?.catalog_mirror ?? null,
        };
      }

      const reloads = [];
      for (let i = 0; i < ITER.pgReload; i += 1) {
        const started = performance.now();
        const response = await fetch(`${api.base}/workspace`, {headers: {cookie}});
        const raw = await response.text();
        const e2e = performance.now() - started;
        if (response.status !== 200) throw new Error(`GET ${arm} ${response.status}: ${raw.slice(0, 240)}`);
        const parseStarted = performance.now();
        const parsed = JSON.parse(raw);
        const hydrated = ingest(empty(), parsed.state);
        const hydrate = performance.now() - parseStarted;
        if (!hydrated.catalog || Object.keys(hydrated.catalog).length !== REPRESENTATIVE_CAR_COUNT) {
          throw new Error(`GET ${arm} lost catalog cars`);
        }
        reloads.push({e2e, hydrate, bytes: bytes(raw), state: parsed.state});
      }
      armOut.reload = {
        response_bytes: reloads[0].bytes,
        get_e2e_ms: summarize(reloads.map((row) => row.e2e)),
        client_parse_ingest_ms: summarize(reloads.map((row) => row.hydrate)),
        response_slices_bytes: sliceBytes(reloads[0].state),
        shelby_present: Boolean(reloads[0].state.catalog?.[SHELBY_CAR_ID]),
        response_has_reference_pins: reloads[0].state.reference_pins != null,
        response_has_release_trees: reloads[0].state.performance_release_trees != null,
      };
      catalogs[arm] = reloads[0].state.catalog;

      const exports = [];
      for (let i = 0; i < ITER.pgExport; i += 1) {
        const started = performance.now();
        const response = await fetch(`${api.base}/workspace/export`, {headers: {cookie}});
        const raw = await response.text();
        if (response.status !== 200) throw new Error(`export ${arm} ${response.status}: ${raw.slice(0, 200)}`);
        const parsed = JSON.parse(raw);
        if (!parsed.state?.catalog || Object.keys(parsed.state.catalog).length !== REPRESENTATIVE_CAR_COUNT) {
          throw new Error(`export ${arm} missing expanded catalog`);
        }
        exports.push({ms: performance.now() - started, bytes: bytes(raw)});
      }
      armOut.export = {response_bytes: exports[0].bytes, e2e_ms: summarize(exports.map((row) => row.ms))};

      const {rows: [ws]} = await db.pool.query(
        `SELECT octet_length(state::text) AS text_bytes, pg_column_size(state) AS stored_bytes,
                (state ? 'catalog') AS has_catalog,
                (state ? 'reference_pins') AS has_pins,
                state->>'workspace_storage' AS workspace_storage
           FROM workspaces WHERE id = $1`,
        [me.ownerKey],
      );
      armOut.durable_toast = {
        definition: 'stored_bytes is pg_column_size (TOAST). text_bytes is octet_length(state::text), Postgres jsonb text, which is larger than the client UTF-8 stringify because jsonb emits spaces. Neither number is HTTP or heap.',
        text_bytes: Number(ws.text_bytes),
        stored_bytes: Number(ws.stored_bytes),
        text_mib: mib(Number(ws.text_bytes)),
        stored_mib: mib(Number(ws.stored_bytes)),
        has_catalog: ws.has_catalog,
        has_pins: ws.has_pins,
        workspace_storage: ws.workspace_storage,
      };
      out.arms[arm] = armOut;
    }

    out.get_catalogs_equal = jsonEqual(catalogs.legacy, catalogs.dual_write) && jsonEqual(catalogs.legacy, catalogs.pins_only);
    out.get_keeps_pins = out.arms.pins_only.reload.response_has_reference_pins === true
      && out.arms.pins_only.reload.response_has_release_trees === true
      && out.arms.pins_only.durable_toast.has_catalog === false
      && out.arms.dual_write.durable_toast.has_catalog === true
      && out.arms.legacy.durable_toast.has_pins === false;
    return out;
  } finally {
    if (api) await api.stop();
    await db.drop();
  }
}

const report = {
  generated_at: new Date().toISOString(),
  head: execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
  node: process.version,
  stage: 'I4c',
  flags: {
    GL_DROP_DURABLE_CATALOG_MIRROR: process.env.GL_DROP_DURABLE_CATALOG_MIRROR ?? null,
    GL_WORKSPACE_PINS_ONLY: process.env.GL_WORKSPACE_PINS_ONLY ?? null,
    enabled_by_bench: false,
  },
  guards: {
    personal_account_touched: false,
    frozen_accounts: [FROZEN_ACCOUNT, FROZEN_WORKSPACE],
    forbidden_ports: [5544, 5545],
    ports_touched: [],
    schemas: 'gl_account_test_* only',
  },
  fixture: {
    synthetic: true,
    cars: REPRESENTATIVE_CAR_COUNT,
    shelby_car_id: SHELBY_CAR_ID,
    venom_arithmetic: 'venomProviderRow scaled by car index; ASEC nitro 41.77 vs A9 41.09',
    representations: ARMS,
  },
};

const scratch = mkdtempSync(join(tmpdir(), 'gl-i4c-bench-'));
try {
  const trees = buildPerformanceTrees();
  const bundle = {...trees, ...buildRepresentations(trees)};
  await inProcessPhase(report, bundle, scratch);
  if (process.env.GL_DB_PORT === '5556' && process.env.GL_DB_PASSWORD) {
    report.guards.ports_touched = [5556];
    report.postgres_disposable = await pgPhase(trees);
  } else {
    report.postgres_disposable = {skipped: 'Set GL_DB_PORT=5556 and GL_DB_PASSWORD (isolated stack) to run'};
  }
} finally {
  rmSync(scratch, {recursive: true, force: true});
}

const outPath = typeof args.out === 'string'
  ? args.out
  : join(root, 'docs/superpowers/evidence/stage-i2-performance-pins/disposable-bench.json');
mkdirSync(dirname(outPath), {recursive: true});
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

const parity = report.calculation_parity;
const summary = {
  wrote: outPath,
  calculation_parity: {
    ok: parity?.ok,
    matched: parity?.matched,
    total: parity?.total,
    shelby_evo_calculated: parity?.shelby_evo_calculated,
  },
  serialized_workspace_mib: {
    legacy: report.serialized_workspace?.legacy_mib,
    dual_write: report.serialized_workspace?.dual_write_mib,
    pins_only: report.serialized_workspace?.pins_only_mib,
  },
  pg: report.postgres_disposable.skipped ?? {
    get_catalogs_equal: report.postgres_disposable.get_catalogs_equal,
    toast: Object.fromEntries(ARMS.map((arm) => [arm, report.postgres_disposable.arms[arm].durable_toast])),
  },
};
console.log(JSON.stringify(summary, null, 2));
if (!parity?.ok) process.exit(1);
if (report.postgres_disposable && !report.postgres_disposable.skipped) {
  if (report.postgres_disposable.get_catalogs_equal !== true) process.exit(1);
  if (report.postgres_disposable.get_keeps_pins !== true) process.exit(1);
}
