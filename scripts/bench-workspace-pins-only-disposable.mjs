/**
 * Stage I5 benchmark: flags-off dual-write vs flags-on pins-only.
 *
 * Synthetic 276-car fixture. Never reads or writes account:fdd44f8b, tw5126,
 * port 5545, or port 5544. Does not enable GL_DROP_DURABLE_CATALOG_MIRROR.
 * GL_WORKSPACE_PINS_ONLY is set only on the disposable API child for the
 * pins-only arm, and as an explicit savePersonalState option in-process.
 *
 *   node --max-old-space-size=8192 scripts/bench-workspace-pins-only-disposable.mjs [--out=path.json]
 *
 * In-process phase always runs. Postgres runs when GL_DB_PORT=5556 and
 * GL_DB_PASSWORD are set (isolated stack). Store mode on that API is jsonb so
 * the measured row is workspaces.state. Dual-mode catalog_cache emptying is
 * covered by tests/integration/workspace-pins-only-flag.test.js.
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
import {performanceCatalogContentSha256} from '../src/performance-catalog-release.js';
import {WORKSPACE_BROWSER_CACHE_BUDGET_BYTES, cacheWorkspaceLocally} from '../src/workspace-browser-cache.js';
import {
  annotateWorkspaceRead,
  buildWorkspacePutBody,
  fingerprintWorkspaceReferences,
} from '../src/workspace-reference-fingerprint.js';
import {projectPinsOnlyDurableState, workspacePinsOnlyPersistenceAllowed} from '../src/workspace-pins-only.js';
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
const DISPOSABLE_OWNER = 'account:i5000000-0000-4000-8000-000000000276';
const ARMS = ['dual_write_flag_off', 'pins_only_flag_on'];
const MIB = 1024 * 1024;
const ITER = {inProcess: 2, ramProbe: 2, pgSave: 2, pgReload: 2};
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
    catalog_overlays: text(state?.catalog_overlays),
    performance_release_trees: text(state?.performance_release_trees),
  };
}

function releaseRecord(id, provider, version, sha256, body) {
  return {
    id: String(id),
    provider,
    version,
    sha256,
    kind: 'performance',
    provenance: {kind: 'performance', storage_registration_only: true},
    body,
    content_sha256: sha256,
    has_payload: true,
  };
}

function releasesFor(bundle) {
  return [
    releaseRecord(bundle.pins.asec.release_id, 'asec', bundle.asecVersion, bundle.pins.asec.sha256, bundle.asecBody),
    releaseRecord(bundle.pins.a9.release_id, 'a9garage', bundle.a9Version, bundle.pins.a9.sha256, bundle.a9Body),
  ];
}

function fakePool(bundle) {
  const releases = releasesFor(bundle);
  const captured = {};
  const client = {
    async query(sql, params = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: []};
      if (sql.includes('set_config')) return {rows: []};
      if (sql.includes('INSERT INTO workspaces')) {
        captured.workspace_row_bytes = bytes(params[1]);
        captured.durable = JSON.parse(params[1]);
        return {rows: [{revision: '1'}]};
      }
      if (sql.includes('sha256 = $2')) {
        const hit = releases.find((row) => row.sha256 === params[1] && row.provider === params[2]);
        return {rows: hit ? [hit] : []};
      }
      if (sql.includes('r.id = $1')) {
        const hit = releases.find((row) => row.id === String(params[0]) && row.provider === params[1]);
        return {rows: hit ? [hit] : []};
      }
      if (sql.includes('WHERE id = $1')) {
        const hit = releases.find((row) => row.id === String(params[0]));
        return {rows: hit ? [{id: hit.id, provider: hit.provider, kind: hit.kind}] : []};
      }
      if (sql.includes('FOR UPDATE')) return {rows: []};
      throw new Error(`Unexpected SQL in I5 bench fake pool: ${sql.slice(0, 220)}`);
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
    const out = spawnSync(process.execPath, probeArgs, {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 120_000,
    });
    if (out.status !== 0) throw new Error(`RAM probe ${kind} failed: ${out.stderr || out.stdout}`);
    deltas.push(JSON.parse(out.stdout).heap_delta_bytes);
  }
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return {heap_bytes_median: median, heap_mib: mib(median), samples: deltas.length};
}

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

function durableFor(bundle, arm) {
  if (arm === 'dual_write_flag_off') return bundle.states.dual;
  if (arm === 'pins_only_flag_on') return projectPinsOnlyDurableState(bundle.states.dual).state;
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
    const packed = JSON.parse(readFileSync(args.releases, 'utf8'));
    load = fakeLoadFromBundle(packed);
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

if (process.env.GL_DROP_DURABLE_CATALOG_MIRROR === 'true') {
  fail('Refusing to bench with GL_DROP_DURABLE_CATALOG_MIRROR enabled');
}
if (process.env.GL_WORKSPACE_PINS_ONLY === 'true') {
  fail('Refusing to bench with GL_WORKSPACE_PINS_ONLY set on the parent. The pins-only arm enables it only on the disposable API child.');
}
if (FORBIDDEN_PORTS.has(String(process.env.GL_DB_PORT || ''))) {
  fail(`Refusing frozen port ${process.env.GL_DB_PORT}`);
}
if (performanceCatalogContentSha256({ok: true}).length !== 64) fail('sha helper unavailable');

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
      sourceUrl: 'fixture://asec/i5-rep-276',
      body: bundle.asecBody,
      expectedSha256: bundle.asecSha256,
    }, disposableTarget(schema));
    const a9 = await registerPerformanceCatalogRelease(client, {
      provider: 'a9garage',
      version: bundle.a9Version,
      sourceUrl: 'fixture://a9garage/i5-rep-276',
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

async function inProcessPhase(report, bundle, scratch) {
  const load = fakeLoadFromBundle(bundle);
  const projected = projectPinsOnlyDurableState(bundle.states.dual);
  if (projected.outcome !== 'pins_only') fail(`projection outcome ${projected.outcome}`);
  const durable = {
    dual_write_flag_off: bundle.states.dual,
    pins_only_flag_on: projected.state,
  };
  const durableText = {
    dual_write_flag_off: JSON.stringify(durable.dual_write_flag_off),
    pins_only_flag_on: JSON.stringify(durable.pins_only_flag_on),
  };
  report.serialized_workspace = {
    definition: 'UTF-8 bytes of the durable workspaces.state JSON the flag would write. Separate from HTTP and heap. Flag-off is the dual-write input. Flag-on is projectPinsOnlyDurableState of that same input.',
    dual_write_flag_off_bytes: bytes(durableText.dual_write_flag_off),
    pins_only_flag_on_bytes: bytes(durableText.pins_only_flag_on),
    dual_write_flag_off_mib: mib(bytes(durableText.dual_write_flag_off)),
    pins_only_flag_on_mib: mib(bytes(durableText.pins_only_flag_on)),
    slices_bytes: {
      dual_write_flag_off: sliceBytes(durable.dual_write_flag_off),
      pins_only_flag_on: sliceBytes(durable.pins_only_flag_on),
    },
  };

  const expanded = {};
  const annotated = {};
  for (const arm of ARMS) {
    expanded[arm] = await expandDurableWorkspaceState(JSON.parse(durableText[arm]), load);
    annotated[arm] = await annotateWorkspaceRead({revision: '1', state: expanded[arm], store: 'jsonb'});
  }
  report.expand_catalogs_equal = jsonEqual(expanded.dual_write_flag_off.catalog, bundle.states.legacy.catalog)
    && jsonEqual(expanded.pins_only_flag_on.catalog, bundle.states.legacy.catalog)
    && jsonEqual(expanded.dual_write_flag_off.catalogViews, bundle.states.legacy.catalogViews)
    && jsonEqual(expanded.pins_only_flag_on.catalogViews, bundle.states.legacy.catalogViews);

  const parity = await runCalculationParity({
    ...bundle,
    states: {...bundle.states, pinsOnly: projected.state},
  }, load);
  report.calculation_parity = {
    ok: parity.ok,
    matched: parity.matched,
    total: parity.total,
    catalog_equal: parity.catalog_equal,
    dual_write_catalog_equal: parity.dual_write_catalog_equal,
    shelby_evo_calculated: parity.shelby_evo_calculated,
    shelby_evo: parity.shelby_evo,
    sort_equal: parity.sort_equal,
    failures: parity.failures,
  };

  const getBody = {};
  const putFull = {};
  const putOmit = {};
  for (const arm of ARMS) {
    getBody[arm] = JSON.stringify(annotated[arm]);
    const state = arm === 'pins_only_flag_on' ? durable.pins_only_flag_on : bundle.states.dual;
    putFull[arm] = bytes(JSON.stringify(await buildWorkspacePutBody({state, revision: 0, forceFullSave: true})));
    const fingerprint = await fingerprintWorkspaceReferences(state);
    putOmit[arm] = bytes(JSON.stringify(await buildWorkspacePutBody({
      state,
      revision: 1,
      acknowledgedReferenceFingerprint: fingerprint,
    })));
  }
  report.http_transfer = {
    definition: 'Request/response body bytes with no Content-Encoding. GET is the expanded read. Flag-on full PUT bytes are the pins-only body a client can send once the flag is on. Flag-off full PUT is the dual-write body. The server also accepts that dual-write body and strips trees when the flag is on; that request is the same size as flag-off.',
    get_workspace_response_bytes: Object.fromEntries(ARMS.map((arm) => [arm, bytes(getBody[arm])])),
    put_full_request_bytes: putFull,
    put_omit_request_bytes: putOmit,
    dual_write_body_accepted_by_flag_on_bytes: putFull.dual_write_flag_off,
    get_response_slices_bytes: Object.fromEntries(ARMS.map((arm) => [arm, sliceBytes(annotated[arm].state)])),
  };

  const cache = {};
  for (const arm of ARMS) {
    const session = cacheWorkspaceLocally(`i5-${arm}`, ingest(empty(), annotated[arm].state), {storage: memoryStorage()});
    const stub = cacheWorkspaceLocally(`i5-${arm}-durable`, durable[arm], {storage: memoryStorage()});
    cache[arm] = {
      expanded_session_bytes: session.bytes,
      expanded_session_reason: session.reason,
      expanded_session_fits_budget: session.bytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
      durable_row_bytes: stub.bytes,
      durable_row_reason: stub.reason,
      durable_row_fits_budget: stub.bytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES && stub.reason === 'cached',
    };
  }
  report.encoded_browser_cache = {
    definition: 'UTF-8 bytes cacheWorkspaceLocally would write. expanded_session is the hydrated GET. durable_row is the stored JSON. Budget is 2 MiB.',
    budget_bytes: WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
    arms: cache,
  };

  report.backup_export_size = {
    definition: 'UTF-8 bytes of annotateWorkspaceRead export JSON. Export stays expanded.',
    bytes: {},
  };
  for (const arm of ARMS) {
    const exported = await annotateWorkspaceRead(annotated[arm], {exportedAt: '2026-12-16T00:00:00.000Z'});
    report.backup_export_size.bytes[arm] = bytes(JSON.stringify(exported));
  }

  const profiles = {dual_write_flag_off: [], pins_only_flag_on: []};
  const saveMs = await timeArms(ITER.inProcess, [
    {
      key: 'dual_write_flag_off',
      fn: async (i) => {
        const {pool, captured} = fakePool(bundle);
        const saved = await savePersonalState(pool, DISPOSABLE_OWNER, 0, bundle.states.dual, 'jsonb', {
          profile: true,
          workspacePinsOnly: false,
          dropDurableCatalogMirror: false,
        });
        if (i >= 0) profiles.dual_write_flag_off.push({...saved.profile, workspace_row_bytes: captured.workspace_row_bytes, outcome: saved.workspacePinsOnly});
      },
    },
    {
      key: 'pins_only_flag_on',
      fn: async (i) => {
        const {pool, captured} = fakePool(bundle);
        const saved = await savePersonalState(pool, DISPOSABLE_OWNER, 0, bundle.states.dual, 'jsonb', {
          profile: true,
          workspacePinsOnly: true,
          dropDurableCatalogMirror: false,
        });
        if (i >= 0) profiles.pins_only_flag_on.push({...saved.profile, workspace_row_bytes: captured.workspace_row_bytes, outcome: saved.workspacePinsOnly, has_catalog: Object.hasOwn(captured.durable, 'catalog')});
      },
    },
  ]);
  report.save_latency_in_process = {
    definition: 'savePersonalState wall time on a fake pool. Both arms send the dual-write snapshot. Flag-on projects it to pins-only after pin verify. Flag-off stores the embedded trees.',
    full_save_ms: saveMs,
    resolve_ms: Object.fromEntries(ARMS.map((arm) => [arm, summarize(profiles[arm].map((profile) => profile.resolve_ms))])),
    workspace_row_bytes: Object.fromEntries(ARMS.map((arm) => [arm, profiles[arm][0]?.workspace_row_bytes ?? null])),
    workspace_pins_only: Object.fromEntries(ARMS.map((arm) => [arm, profiles[arm][0]?.outcome ?? null])),
    flag_on_durable_has_catalog: profiles.pins_only_flag_on[0]?.has_catalog ?? null,
    catalog_mirror: Object.fromEntries(ARMS.map((arm) => [arm, profiles[arm][0]?.catalog_mirror ?? null])),
  };

  const hydrateMs = await timeArms(ITER.inProcess, ARMS.map((arm) => ({
    key: arm,
    fn: async () => {
      const state = await expandDurableWorkspaceState(JSON.parse(durableText[arm]), load);
      await annotateWorkspaceRead({revision: '1', state, store: 'jsonb'});
    },
  })));
  const clientMs = await timeArms(ITER.inProcess, ARMS.map((arm) => ({
    key: arm,
    fn: () => ingest(empty(), JSON.parse(getBody[arm]).state),
  })));
  report.hydration_latency_in_process = {
    definition: 'server: parse durable row + expand + annotate. client: parse expanded GET + ingest. GET stays expanded.',
    server_expand_ms: hydrateMs,
    client_hydrate_ms: clientMs,
  };

  const files = {};
  for (const arm of ARMS) {
    files[arm] = join(scratch, `${arm}-row.json`);
    writeFileSync(files[arm], durableText[arm]);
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
    definition: 'Median V8 heapUsed delta in a fresh child. server_parsed_row is the durable JSON. server_after_expand parses and expands it. client_hydrated_state parses the expanded GET. These are not the same number.',
    server_parsed_row: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('parse', files[arm])])),
    server_after_expand: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('parse_expand', files[arm], releasesPath)])),
    client_hydrated_state: Object.fromEntries(ARMS.map((arm) => [arm, ramProbe('client_hydrate', join(scratch, `${arm}-get.json`))])),
  };
}

async function measureHttpArm(api, db, owner, state, {pinsOnlyBody = null} = {}) {
  let revision = 0;
  const samples = [];
  for (let i = 0; i < ITER.pgSave; i += 1) {
    const payload = await buildWorkspacePutBody({state, revision, forceFullSave: true});
    payload.profile = true;
    const body = JSON.stringify(payload);
    const started = performance.now();
    const response = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', cookie: owner.cookie, 'X-CSRF-Token': owner.csrf},
      body,
    });
    const raw = await response.text();
    const e2e = performance.now() - started;
    if (response.status !== 200) throw new Error(`PUT ${response.status}: ${raw.slice(0, 240)}`);
    const parsed = JSON.parse(raw);
    revision = Number(parsed.revision);
    samples.push({e2e, request_bytes: bytes(body), profile: parsed.profile});
  }
  const armOut = {
    save: {
      path: 'HTTP PUT /workspace full snapshot',
      request_bytes: samples[0].request_bytes,
      e2e_ms: summarize(samples.map((sample) => sample.e2e)),
      api_total_ms: summarize(samples.map((sample) => sample.profile?.total_ms)),
      db_ms: summarize(samples.map((sample) => sample.profile?.db_ms)),
      resolve_ms: summarize(samples.map((sample) => sample.profile?.resolve_ms)),
      workspace_pins_only: samples[0].profile?.workspace_pins_only ?? null,
      catalog_mirror: samples[0].profile?.catalog_mirror ?? null,
    },
  };
  if (pinsOnlyBody) {
    const payload = await buildWorkspacePutBody({state: pinsOnlyBody, revision, forceFullSave: true});
    payload.profile = true;
    const body = JSON.stringify(payload);
    const started = performance.now();
    const response = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', cookie: owner.cookie, 'X-CSRF-Token': owner.csrf},
      body,
    });
    const raw = await response.text();
    if (response.status !== 200) throw new Error(`pins-only PUT ${response.status}: ${raw.slice(0, 240)}`);
    const parsed = JSON.parse(raw);
    revision = Number(parsed.revision);
    armOut.pins_only_body_put = {
      path: 'HTTP PUT of a pins-only body with no embedded catalog',
      request_bytes: bytes(body),
      e2e_ms: Math.round(performance.now() - started),
      workspace_pins_only: parsed.profile?.workspace_pins_only ?? null,
    };
  }
  const reloads = [];
  for (let i = 0; i < ITER.pgReload; i += 1) {
    const started = performance.now();
    const response = await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}});
    const raw = await response.text();
    const e2e = performance.now() - started;
    if (response.status !== 200) throw new Error(`GET ${response.status}: ${raw.slice(0, 240)}`);
    const parseStarted = performance.now();
    const parsed = JSON.parse(raw);
    const hydrated = ingest(empty(), parsed.state);
    const hydrate = performance.now() - parseStarted;
    if (!hydrated.catalog || Object.keys(hydrated.catalog).length !== REPRESENTATIVE_CAR_COUNT) {
      throw new Error('GET lost catalog cars');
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
  const exportStarted = performance.now();
  const exported = await fetch(`${api.base}/workspace/export`, {headers: {cookie: owner.cookie}});
  const exportRaw = await exported.text();
  if (exported.status !== 200) throw new Error(`export ${exported.status}: ${exportRaw.slice(0, 200)}`);
  const exportParsed = JSON.parse(exportRaw);
  if (!exportParsed.state?.catalog || Object.keys(exportParsed.state.catalog).length !== REPRESENTATIVE_CAR_COUNT) {
    throw new Error('export missing expanded catalog');
  }
  armOut.export = {response_bytes: bytes(exportRaw), e2e_ms: Math.round(performance.now() - exportStarted)};
  const {rows: [ws]} = await db.pool.query(
    `SELECT octet_length(state::text) AS text_bytes, pg_column_size(state) AS stored_bytes,
            (state ? 'catalog') AS has_catalog,
            (state ? 'catalogViews') AS has_views,
            (state ? 'performance_release_trees') AS has_trees,
            (state ? 'reference_pins') AS has_pins,
            state->>'workspace_storage' AS workspace_storage
       FROM workspaces WHERE id = $1`,
    [owner.ownerKey],
  );
  armOut.durable_toast = {
    definition: 'stored_bytes is pg_column_size (TOAST). text_bytes is octet_length(state::text). Neither number is HTTP or heap.',
    text_bytes: Number(ws.text_bytes),
    stored_bytes: Number(ws.stored_bytes),
    text_mib: mib(Number(ws.text_bytes)),
    stored_mib: mib(Number(ws.stored_bytes)),
    has_catalog: ws.has_catalog,
    has_views: ws.has_views,
    has_trees: ws.has_trees,
    has_pins: ws.has_pins,
    workspace_storage: ws.workspace_storage,
  };
  armOut.catalog = reloads[0].state.catalog;
  return armOut;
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
    const username = `i5bench_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(18).toString('hex');
    api = await startApi(db.schema, {
      GL_PERSONAL_STORE: 'jsonb',
      GL_DROP_DURABLE_CATALOG_MIRROR: 'false',
      GL_WORKSPACE_PINS_ONLY: 'false',
    });
    const boot = await fetch(`${api.base}/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
    });
    if (boot.status !== 201) throw new Error(`Bootstrap failed: ${boot.status} ${(await boot.text()).slice(0, 180)}`);
    let cookie = cookieFromResponse(boot);
    let me = await (await fetch(`${api.base}/auth/me`, {headers: {cookie}})).json();
    assertNotFrozen(me.ownerKey);
    let owner = {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username, password};

    const out = {
      schema_prefix: 'gl_account_test_',
      store: 'jsonb',
      migrations_applied: MIGRATIONS,
      flags: {
        dual_write_flag_off: {GL_DROP_DURABLE_CATALOG_MIRROR: false, GL_WORKSPACE_PINS_ONLY: false},
        pins_only_flag_on: {GL_DROP_DURABLE_CATALOG_MIRROR: false, GL_WORKSPACE_PINS_ONLY: true},
      },
      release_ids: {asec: registered.asec.release_id, a9: registered.a9.release_id},
      note: 'Same disposable account. Workspace cleared between arms. Flag changes by restarting the API. Both full PUTs send the dual-write body except pins_only_body_put.',
      arms: {},
    };

    await clearWorkspace(db.pool, owner.ownerKey);
    const off = await measureHttpArm(api, db, owner, bundle.states.dual);
    const offCatalog = off.catalog;
    delete off.catalog;
    out.arms.dual_write_flag_off = off;

    await api.stop();
    api = await startApi(db.schema, {
      GL_PERSONAL_STORE: 'jsonb',
      GL_DROP_DURABLE_CATALOG_MIRROR: 'false',
      GL_WORKSPACE_PINS_ONLY: 'true',
    });
    const login = await fetch(`${api.base}/auth/login`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username, password}),
    });
    if (login.status !== 200) throw new Error(`Login failed: ${login.status}`);
    cookie = cookieFromResponse(login);
    me = await (await fetch(`${api.base}/auth/me`, {headers: {cookie}})).json();
    assertNotFrozen(me.ownerKey);
    owner = {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username, password};
    await clearWorkspace(db.pool, owner.ownerKey);
    const on = await measureHttpArm(api, db, owner, bundle.states.dual, {pinsOnlyBody: bundle.states.pinsOnly});
    const onCatalog = on.catalog;
    delete on.catalog;
    out.arms.pins_only_flag_on = on;
    out.get_catalogs_equal = jsonEqual(offCatalog, onCatalog);
    out.flag_on_dropped_catalog = out.arms.pins_only_flag_on.durable_toast.has_catalog === false
      && out.arms.dual_write_flag_off.durable_toast.has_catalog === true
      && out.arms.pins_only_flag_on.durable_toast.has_pins === true;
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
  stage: 'I5',
  flags: {
    GL_DROP_DURABLE_CATALOG_MIRROR: process.env.GL_DROP_DURABLE_CATALOG_MIRROR ?? null,
    GL_WORKSPACE_PINS_ONLY: process.env.GL_WORKSPACE_PINS_ONLY ?? null,
    parent_enables_pins_only: false,
    drop_mirror_enabled: false,
  },
  protected_owners_refused: {
    tw5126: workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: FROZEN_WORKSPACE}),
    fdd44f8b: workspacePinsOnlyPersistenceAllowed({enabled: true, ownerKey: `account:${FROZEN_ACCOUNT}-123a-4997-b455-e47e9743ed88`}),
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
    comparison: 'flags-off dual-write HTTP/save vs flags-on pins-only projection of the same dual-write body',
  },
};

const scratch = mkdtempSync(join(tmpdir(), 'gl-i5-bench-'));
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
  : join(root, 'docs/superpowers/evidence/stage-i5-pins-only/disposable-bench.json');
mkdirSync(dirname(outPath), {recursive: true});
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

const pg = report.postgres_disposable;
const summary = {
  wrote: outPath,
  calculation_parity: {
    ok: report.calculation_parity?.ok,
    matched: report.calculation_parity?.matched,
    total: report.calculation_parity?.total,
  },
  serialized_mib: {
    dual_write_flag_off: report.serialized_workspace?.dual_write_flag_off_mib,
    pins_only_flag_on: report.serialized_workspace?.pins_only_flag_on_mib,
  },
  pg: pg.skipped ?? {
    get_catalogs_equal: pg.get_catalogs_equal,
    flag_on_dropped_catalog: pg.flag_on_dropped_catalog,
    toast: Object.fromEntries(ARMS.map((arm) => [arm, pg.arms[arm].durable_toast])),
    put_request_bytes: Object.fromEntries(ARMS.map((arm) => [arm, pg.arms[arm].save.request_bytes])),
    get_response_bytes: Object.fromEntries(ARMS.map((arm) => [arm, pg.arms[arm].reload.response_bytes])),
    save_p50_ms: Object.fromEntries(ARMS.map((arm) => [arm, pg.arms[arm].save.e2e_ms])),
  },
};
console.log(JSON.stringify(summary, null, 2));
if (report.calculation_parity?.ok !== true) fail('calculation parity failed');
if (pg && !pg.skipped && pg.flag_on_dropped_catalog !== true) fail('flag-on durable row still has catalog');
if (pg && !pg.skipped && pg.get_catalogs_equal !== true) fail('GET catalogs diverged');
