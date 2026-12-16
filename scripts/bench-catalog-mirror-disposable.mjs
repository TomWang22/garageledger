/**
 * Stage I1 benchmark: GL_DROP_DURABLE_CATALOG_MIRROR off vs on.
 *
 * Synthetic 276-car fixture sized from rev-78 proportions. Never reads or
 * writes account:fdd44f8b, tw5126, port 5545, or port 5544.
 *
 * In-process phase always runs. The Postgres phase runs only when the caller
 * exports GL_DB_PORT=5556 and GL_DB_PASSWORD (disposable isolated stack); it
 * creates fresh gl_account_test_* schemas and drops them afterwards.
 *
 *   node --max-old-space-size=8192 scripts/bench-catalog-mirror-disposable.mjs [--out=path.json]
 *
 * Three measures are kept separate on purpose:
 *   - serialized workspace size: bytes of the durable JSONB row
 *   - expanded runtime memory: V8 heap held by parsed / hydrated state
 *   - HTTP transfer size: GET / PUT bodies on the wire (no Content-Encoding)
 */
import {execFileSync, spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  catalogMirrorCompactionAllowed,
  compactCatalogMirror,
  expandCatalogMirror,
} from '../src/catalog-mirror.js';
import {empty, ingest} from '../src/model.js';
import {WORKSPACE_BROWSER_CACHE_BUDGET_BYTES} from '../src/workspace-browser-cache.js';
import {
  annotateWorkspaceRead,
  buildWorkspacePutBody,
  fingerprintWorkspaceReferences,
} from '../src/workspace-reference-fingerprint.js';
import {savePersonalState} from '../server/personal-store.mjs';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../tests/helpers/local-account-fixture.js';

const FROZEN_ACCOUNT = 'fdd44f8b';
const FROZEN_WORKSPACE = 'tw5126';
const DISPOSABLE_OWNER = 'account:bench0000-0000-4000-8000-000000000276';
const CARS = 276;
const MIB = 1024 * 1024;
// rev-78 footprint proportions (MiB) from the Stage I storage-separation design.
const TARGET = {cars: 0.78, merged: 9.97, provider: (23.79 - 9.97) / 2};
const ITER = {inProcess: 9, pgFull: 5, pgOmit: 9, pgReload: 5, pgExport: 3, ramProbe: 3};
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const selfPath = fileURLToPath(import.meta.url);

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, ...rest] = arg.replace(/^--/, '').split('=');
  return [key, rest.length ? rest.join('=') : true];
}));

// ---------- RAM probe child (spawned with --expose-gc) ----------
if (args['ram-probe']) {
  const heap = () => {
    global.gc();
    global.gc();
    return process.memoryUsage().heapUsed;
  };
  const before = heap();
  let text = readFileSync(args.file, 'utf8');
  let held;
  switch (args['ram-probe']) {
    case 'parse':
      held = JSON.parse(text);
      break;
    case 'parse_expand':
      held = expandCatalogMirror(JSON.parse(text));
      break;
    case 'client_hydrate':
      held = ingest(empty(), JSON.parse(text).state);
      break;
    default:
      throw new Error(`Unknown probe ${args['ram-probe']}`);
  }
  text = null;
  // Let V8 release intermediate JSON buffers before the final full GC.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const after = heap();
  process.stdout.write(JSON.stringify({heap_delta_bytes: after - before, keys: Object.keys(held).length}));
  process.exit(0);
}

// ---------- helpers ----------
function fail(message) {
  console.error(message);
  process.exit(2);
}

const bytes = (text) => Buffer.byteLength(text);
const mib = (n) => Math.round((n / MIB) * 100) / 100;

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

/**
 * Warm both arms, then alternate which runs first each iteration so JIT warm-up
 * and heap growth do not bias flag off vs on. Warm-up calls receive i = -1.
 */
async function timePair(iterations, offFn, onFn, warmup = 2) {
  for (let i = 0; i < warmup; i++) {
    await offFn(-1);
    await onFn(-1);
  }
  const off = [];
  const on = [];
  for (let i = 0; i < iterations; i++) {
    const order = i % 2 === 0 ? [[offFn, off], [onFn, on]] : [[onFn, on], [offFn, off]];
    for (const [fn, bucket] of order) {
      const started = performance.now();
      await fn(i);
      bucket.push(performance.now() - started);
    }
  }
  return {flag_off: summarize(off), flag_on: summarize(on)};
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- synthetic fixture ----------
function referenceRow(rand, carId, provider, stages) {
  const n = (lo, hi, digits = 2) => Number((lo + rand() * (hi - lo)).toFixed(digits));
  const star_profiles = {};
  for (let star = 1; star <= 6; star++) {
    star_profiles[star] = {
      stats: {rank: Math.round(n(1000, 6000, 0)), top_speed_mph: n(180, 320, 1), acceleration: n(60, 95), handling: n(50, 95), nitro: n(30, 90)},
      stages: Array.from({length: stages}, (_, i) => ({
        stage: i + 1,
        cost: Math.round(n(1000, 900000, 0)),
        rank: Math.round(n(1000, 6000, 0)),
        top_speed_mph: n(180, 320, 1),
        acceleration: n(60, 95),
        handling: n(50, 95),
        nitro: n(30, 90),
      })),
      epic: {
        top_speed: Array.from({length: 4}, () => n(0, 3)),
        acceleration: Array.from({length: 4}, () => n(0, 3)),
        handling: Array.from({length: 4}, () => n(0, 3)),
        nitro: Array.from({length: 4}, () => n(0, 3)),
      },
    };
  }
  return {
    car_id: carId,
    name: `Synthetic ${carId}`,
    class: ['D', 'C', 'B', 'A', 'S'][Math.floor(rand() * 5)],
    max_stars: 6,
    provider,
    version: 'bench-2026-12-15',
    release_id: `${provider}:bench-2026-12-15`,
    source_url: `https://example.invalid/${provider}/${carId}`,
    raw: {car_id: carId, provider, star_profiles, conflicts: [], blueprint_schedule: {unlock: {cost: 30}, maxStars: 6}},
  };
}

function sizedRow(seed, carId, provider, targetBytes) {
  let stages = 1;
  let row = referenceRow(mulberry32(seed), carId, provider, stages);
  while (bytes(JSON.stringify(row)) < targetBytes * 0.92) {
    stages++;
    row = referenceRow(mulberry32(seed), carId, provider, stages);
  }
  const short = targetBytes - bytes(JSON.stringify(row));
  if (short > 16) row.raw.notes = 'n'.repeat(short - 12);
  return row;
}

function personalCar(index, targetBytes) {
  const id = `bench-car-${String(index).padStart(3, '0')}`;
  const stats = {rank: 2000 + index, top_speed_mph: 250.5, acceleration: 80.1, handling: 70.2, nitro: 60.3};
  const car = {
    raw: {carId: id, car: `Bench ${index}`, locked: false, star: 3, upgStar: 2, evo: false, oc: false, noEip: false},
    revision: 3,
    current: {...stats, recorded: '2026-12-14T00:00:00.000Z', source: 'manual', mode: 'Normal'},
    status: 'verified',
    history: [],
    class: 'A',
    maxStars: 6,
    build: 'Bench',
    parts: {top_speed: {stage: 4, common: 2, rare: 1, epic: 1}, acceleration: {stage: 4}, handling: {stage: 4}, nitro: {stage: 4}},
    evoParts: {},
    active: true,
  };
  while (bytes(JSON.stringify(car)) < targetBytes) {
    car.history.push({
      data: {...stats, recorded: '2026-12-01T00:00:00.000Z'},
      status: 'stale',
      revision: car.history.length + 1,
      configuration: {raw: {...car.raw, star: 2}, parts: car.parts, evoParts: {}, build: 'Bench'},
    });
  }
  return car;
}

function buildFixture() {
  const cars = Array.from({length: CARS}, (_, i) => personalCar(i, (TARGET.cars * MIB) / CARS));
  const merged = {};
  const asec = {};
  const a9 = {};
  cars.forEach((car, i) => {
    const id = car.raw.carId;
    merged[id] = sizedRow(1000 + i, id, 'merged', (TARGET.merged * MIB) / CARS);
    asec[id] = sizedRow(2000 + i, id, 'asec', (TARGET.provider * MIB) / CARS);
    a9[id] = sizedRow(3000 + i, id, 'a9garage', (TARGET.provider * MIB) / CARS);
  });
  return {
    schema: 'garageledger-1',
    cars,
    imports: [{at: '2026-12-15T00:00:00.000Z', source: {kind: 'stage-i1-bench', rows: CARS}}],
    // Distinct deep copy, as a JSONB read would produce.
    catalog: structuredClone(merged),
    catalogViews: {merged, asec, a9},
    meta: {policy: 'merged_strict', bench: true},
  };
}

// ---------- fake pool: runs the real savePersonalState without Postgres ----------
function fakePool(storedState) {
  const captured = {};
  const generic = {id: 'bench', revision: '1', created_at: null, idempotency_key: 'bench'};
  const client = {
    async query(sql, params = []) {
      if (/FOR UPDATE/.test(sql)) return {rows: storedState ? [{revision: '1', state: storedState}] : []};
      if (/INSERT INTO workspaces/.test(sql)) {
        captured.workspace_row_bytes = bytes(params[1]);
        return {rows: [{revision: '2'}]};
      }
      if (/INSERT INTO personal_garages/.test(sql)) {
        captured.garage_catalog_cache_bytes = bytes(params[3]);
        captured.garage_legacy_payload_bytes = bytes(params[4]);
        return {rows: [generic]};
      }
      if (/FROM owned_vehicles WHERE garage_id/.test(sql)) return {rows: []};
      return {rows: [generic]};
    },
    release() {},
  };
  return {pool: {connect: async () => client}, captured};
}

function ramProbe(kind, file) {
  const deltas = [];
  for (let i = 0; i < ITER.ramProbe; i++) {
    const out = spawnSync(process.execPath, ['--expose-gc', selfPath, `--ram-probe=${kind}`, `--file=${file}`], {encoding: 'utf8'});
    if (out.status !== 0) throw new Error(`RAM probe ${kind} failed: ${out.stderr}`);
    deltas.push(JSON.parse(out.stdout).heap_delta_bytes);
  }
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return {heap_bytes_median: median, heap_mib: mib(median), samples: deltas.length};
}

// ---------- in-process phase ----------
async function inProcessPhase(report, fixture, scratch) {
  const fullRow = JSON.stringify(fixture);
  const compact = compactCatalogMirror(fixture);
  if (compact.outcome !== 'omitted') throw new Error(`Fixture did not compact: ${compact.outcome}`);
  const compactRow = JSON.stringify(compact.state);
  const fp = await fingerprintWorkspaceReferences(fixture);

  report.fixture.slices_bytes = {
    cars: bytes(JSON.stringify(fixture.cars)),
    catalog: bytes(JSON.stringify(fixture.catalog)),
    catalogViews_merged: bytes(JSON.stringify(fixture.catalogViews.merged)),
    catalogViews_asec: bytes(JSON.stringify(fixture.catalogViews.asec)),
    catalogViews_a9: bytes(JSON.stringify(fixture.catalogViews.a9)),
  };

  report.serialized_workspace = {
    definition: 'UTF-8 bytes of the durable workspaces.state JSON (pre-TOAST)',
    flag_off_bytes: bytes(fullRow),
    flag_on_bytes: bytes(compactRow),
    saved_bytes: bytes(fullRow) - bytes(compactRow),
    flag_off_mib: mib(bytes(fullRow)),
    flag_on_mib: mib(bytes(compactRow)),
    saved_pct: Math.round(((bytes(fullRow) - bytes(compactRow)) / bytes(fullRow)) * 1000) / 10,
  };

  const getFull = JSON.stringify(await annotateWorkspaceRead({revision: '2', state: JSON.parse(fullRow), store: 'jsonb'}));
  const getCompact = JSON.stringify(await annotateWorkspaceRead({revision: '2', state: JSON.parse(compactRow), store: 'jsonb'}));
  const putFullBytes = bytes(JSON.stringify(await buildWorkspacePutBody({state: fixture, revision: 1, forceFullSave: true})));
  const putOmitBytes = bytes(JSON.stringify(await buildWorkspacePutBody({state: fixture, revision: 1, acknowledgedReferenceFingerprint: fp})));
  report.http_transfer = {
    definition: 'Request/response body bytes; server replies without Content-Encoding',
    get_workspace_response_bytes: {flag_off: bytes(getFull), flag_on: bytes(getCompact)},
    put_full_request_bytes: {flag_off: putFullBytes, flag_on: putFullBytes},
    put_omit_request_bytes: {flag_off: putOmitBytes, flag_on: putOmitBytes},
    note: 'Flag is server-side only: GET/export re-expand, PUT bodies come from the unchanged client.',
  };

  const clientState = JSON.parse(getCompact).state;
  const cacheBytes = bytes(JSON.stringify(ingest(empty(), clientState)));
  report.encoded_browser_cache = {
    definition: 'UTF-8 bytes cacheWorkspaceLocally would write (client caches the expanded working copy)',
    budget_bytes: WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
    flag_off_bytes: cacheBytes,
    flag_on_bytes: cacheBytes,
    hypothetical_compact_cache_bytes: bytes(compactRow),
    fits_budget: {flag_off: cacheBytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES, flag_on: cacheBytes <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES, hypothetical_compact: bytes(compactRow) <= WORKSPACE_BROWSER_CACHE_BUDGET_BYTES},
  };

  report.fingerprint = {
    full_row: fp,
    compact_row: await fingerprintWorkspaceReferences(JSON.parse(compactRow)),
    get_flag_off: JSON.parse(getFull).reference_fingerprint,
    get_flag_on: JSON.parse(getCompact).reference_fingerprint,
  };
  report.fingerprint.parity = new Set(Object.values(report.fingerprint)).size === 1;
  report.fingerprint.compute_ms = await timePair(
    ITER.inProcess,
    () => fingerprintWorkspaceReferences(fixture),
    () => fingerprintWorkspaceReferences(compact.state),
  );

  // Real savePersonalState over a fake pool: expand + fingerprint + compaction + row JSON.
  const storedRows = {off: JSON.parse(fullRow), on: JSON.parse(compactRow)};
  const {catalog: _catalog, catalogViews: _views, ...slim} = fixture;
  const saveLatency = {};
  for (const mode of ['jsonb', 'dual']) {
    const profiles = {off: [], on: []};
    const fullSave = (arm) => async (i) => {
      const {pool, captured} = fakePool(null);
      const saved = await savePersonalState(pool, DISPOSABLE_OWNER, 0, fixture, mode, {
        dropDurableCatalogMirror: arm === 'on',
        profile: true,
      });
      if (i >= 0) profiles[arm].push({...saved.profile, ...captured});
    };
    const omitSave = (arm) => async () => {
      const {pool} = fakePool(storedRows[arm]);
      await savePersonalState(pool, DISPOSABLE_OWNER, 1, slim, mode, {
        dropDurableCatalogMirror: arm === 'on',
        omitUnchangedReferences: true,
        referenceFingerprint: fp,
      });
    };
    const field = (key) => ({
      flag_off: summarize(profiles.off.map((p) => p[key])),
      flag_on: summarize(profiles.on.map((p) => p[key])),
    });
    const first = (key) => ({flag_off: profiles.off[0][key], flag_on: profiles.on[0][key]});
    const fullMs = await timePair(ITER.inProcess, fullSave('off'), fullSave('on'));
    const omitMs = await timePair(ITER.inProcess, omitSave('off'), omitSave('on'));
    saveLatency[mode] = {
      full_save_ms: fullMs,
      omit_save_ms: omitMs,
      catalog_mirror_ms: field('catalog_mirror_ms'),
      fingerprint_ms: field('fingerprint_ms'),
      outcome: first('catalog_mirror'),
      workspace_row_bytes: first('workspace_row_bytes'),
      ...(mode === 'dual' && {
        garage_catalog_cache_bytes: first('garage_catalog_cache_bytes'),
        garage_legacy_payload_bytes: first('garage_legacy_payload_bytes'),
      }),
    };
  }
  report.save_latency_in_process = {
    definition: 'savePersonalState CPU with a no-op pool (no network/disk). full = full snapshot incl. flag-gated deep-equal compaction; omit = merge from the stored row',
    ...saveLatency,
  };

  const coldServer = (rowText) => async () => {
    const state = expandCatalogMirror(JSON.parse(rowText));
    return JSON.stringify(await annotateWorkspaceRead({revision: '2', state, store: 'jsonb'}));
  };
  const clientHydrate = (body) => () => ingest(empty(), JSON.parse(body).state);
  report.cold_hydration_in_process = {
    definition: 'server: JSON.parse(row) + expand + annotate + reply JSON; client: JSON.parse(GET body) + ingest',
    server_read_ms: await timePair(ITER.inProcess, coldServer(fullRow), coldServer(compactRow)),
    client_hydrate_ms: await timePair(ITER.inProcess, clientHydrate(getFull), clientHydrate(getCompact)),
  };

  const files = {
    fullRow: join(scratch, 'full-row.json'),
    compactRow: join(scratch, 'compact-row.json'),
    getFull: join(scratch, 'get-flag-off.json'),
    getCompact: join(scratch, 'get-flag-on.json'),
  };
  writeFileSync(files.fullRow, fullRow);
  writeFileSync(files.compactRow, compactRow);
  writeFileSync(files.getFull, getFull);
  writeFileSync(files.getCompact, getCompact);
  report.expanded_runtime_memory = {
    definition: 'Median V8 heapUsed delta (gc before/after) holding the parsed object; separate child per sample',
    server_parsed_row: {flag_off: ramProbe('parse', files.fullRow), flag_on: ramProbe('parse', files.compactRow)},
    server_row_after_expand: {flag_off: ramProbe('parse_expand', files.fullRow), flag_on: ramProbe('parse_expand', files.compactRow)},
    client_hydrated_state: {flag_off: ramProbe('client_hydrate', files.getFull), flag_on: ramProbe('client_hydrate', files.getCompact)},
    note: 'Server-side expand aliases catalog to catalogViews.merged, so a compacted row stays one copy in memory. The browser parses an expanded GET body, so client RAM is unchanged.',
  };
}

// ---------- Postgres phase (disposable 5556 only) ----------
function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/).map((e) => e.split(';')[0].trim()).filter(Boolean).join('; ');
}

async function pgRun(fixture, store, flagOn) {
  const db = await createIsolatedSchema();
  if (!db.schema.startsWith('gl_account_test_')) {
    await db.drop();
    fail(`Refusing bench schema ${db.schema}`);
  }
  const api = await startApi(db.schema, {
    GL_PERSONAL_STORE: store,
    GL_DROP_DURABLE_CATALOG_MIRROR: flagOn ? 'true' : 'false',
  });
  const out = {schema_prefix: 'gl_account_test_', store, flag: flagOn};
  try {
    const username = `i1bench_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(18).toString('hex');
    const boot = await fetch(`${api.base}/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
    });
    if (boot.status !== 201) throw new Error(`Bootstrap failed: ${boot.status}`);
    const cookie = cookieFromResponse(boot);
    const me = await (await fetch(`${api.base}/auth/me`, {headers: {cookie}})).json();
    if (!me.ownerKey || me.ownerKey.includes(FROZEN_ACCOUNT) || me.ownerKey.includes(FROZEN_WORKSPACE)) {
      throw new Error('Refusing frozen or missing owner');
    }
    const state = structuredClone(fixture);
    let revision = 0;
    let acknowledged = null;
    const send = async (payload) => {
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
      if (response.status !== 200) throw new Error(`PUT ${response.status}: ${raw.slice(0, 200)}`);
      const parsed = JSON.parse(raw);
      revision = parsed.revision;
      acknowledged = parsed.reference_fingerprint;
      return {e2e, request_bytes: bytes(body), profile: parsed.profile};
    };

    const seed = await send(await buildWorkspacePutBody({state, revision, forceFullSave: true}));
    out.seed = {request_bytes: seed.request_bytes, e2e_ms: Math.round(seed.e2e), outcome: seed.profile?.catalog_mirror};

    const fullSamples = [];
    for (let i = 0; i < ITER.pgFull; i++) {
      state.cars[0].parts.top_speed.epic = (i % 3) + 1;
      fullSamples.push(await send(await buildWorkspacePutBody({state, revision, forceFullSave: true})));
    }
    const omitSamples = [];
    for (let i = 0; i < ITER.pgOmit; i++) {
      state.cars[1].raw.star = 2 + (i % 3);
      omitSamples.push(await send(await buildWorkspacePutBody({state, revision, acknowledgedReferenceFingerprint: acknowledged})));
    }
    const shape = (samples) => ({
      request_bytes: samples[0].request_bytes,
      e2e_ms: summarize(samples.map((s) => s.e2e)),
      api_total_ms: summarize(samples.map((s) => s.profile?.total_ms)),
      db_ms: summarize(samples.map((s) => s.profile?.db_ms)),
      catalog_mirror_ms: summarize(samples.map((s) => s.profile?.catalog_mirror_ms)),
      outcome: samples[0].profile?.catalog_mirror,
    });
    out.full_save = shape(fullSamples);
    out.omit_save = shape(omitSamples);

    const reload = [];
    for (let i = 0; i < ITER.pgReload; i++) {
      const started = performance.now();
      const response = await fetch(`${api.base}/workspace`, {headers: {cookie}});
      const raw = await response.text();
      const e2e = performance.now() - started;
      const parseStarted = performance.now();
      const parsed = JSON.parse(raw);
      const hydrated = ingest(empty(), parsed.state);
      const hydrate = performance.now() - parseStarted;
      if (!hydrated.catalog || Object.keys(hydrated.catalog).length !== CARS) throw new Error('Reload lost catalog');
      reload.push({e2e, hydrate, bytes: bytes(raw), fp: parsed.reference_fingerprint});
    }
    out.reload = {
      response_bytes: reload[0].bytes,
      get_e2e_ms: summarize(reload.map((r) => r.e2e)),
      client_parse_ingest_ms: summarize(reload.map((r) => r.hydrate)),
      reference_fingerprint: reload[0].fp,
    };

    const exports = [];
    for (let i = 0; i < ITER.pgExport; i++) {
      const started = performance.now();
      const raw = await (await fetch(`${api.base}/workspace/export`, {headers: {cookie}})).text();
      const parsed = JSON.parse(raw);
      if (!parsed.state?.catalog || !parsed.state?.catalogViews) throw new Error('Export missing catalog recovery data');
      exports.push({ms: performance.now() - started, bytes: bytes(raw)});
    }
    out.export = {response_bytes: exports[0].bytes, e2e_ms: summarize(exports.map((e) => e.ms))};

    const {rows: [ws]} = await db.pool.query(
      `SELECT octet_length(state::text) AS text_bytes, pg_column_size(state) AS stored_bytes,
              state ? 'catalog' AS has_catalog FROM workspaces WHERE id = $1`,
      [me.ownerKey],
    );
    const {rows: [garage]} = await db.pool.query(
      `SELECT octet_length(catalog_cache::text) + octet_length(legacy_payload::text) AS text_bytes,
              pg_column_size(catalog_cache) + pg_column_size(legacy_payload) AS stored_bytes
         FROM personal_garages WHERE owner_key = $1`,
      [me.ownerKey],
    );
    out.durable = {
      workspaces_state_text_bytes: Number(ws.text_bytes),
      workspaces_state_stored_bytes: Number(ws.stored_bytes),
      workspaces_state_has_catalog: ws.has_catalog,
      personal_garages_reference_text_bytes: garage ? Number(garage.text_bytes) : null,
      personal_garages_reference_stored_bytes: garage ? Number(garage.stored_bytes) : null,
    };
    out.reference_fingerprint = acknowledged;
  } finally {
    await api.stop();
    await db.drop();
  }
  return out;
}

// ---------- main ----------
const report = {
  generated_at: new Date().toISOString(),
  head: execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
  node: process.version,
  flag: {name: 'GL_DROP_DURABLE_CATALOG_MIRROR', default: false, enabled_only_on: 'bench fake owner + fresh isolated schemas'},
  guards: {
    personal_account_touched: false,
    frozen_owner_compaction_allowed: catalogMirrorCompactionAllowed({enabled: true, ownerKey: `account:${FROZEN_ACCOUNT}-123a-4997-b455-e47e9743ed88`}),
    tw5126_compaction_allowed: catalogMirrorCompactionAllowed({enabled: true, ownerKey: FROZEN_WORKSPACE}),
    ports_touched: [],
  },
  fixture: {synthetic: true, cars: CARS, target_mib: TARGET},
};
if (report.guards.frozen_owner_compaction_allowed || report.guards.tw5126_compaction_allowed) fail('Protected owner guard is broken');

const scratch = mkdtempSync(join(tmpdir(), 'gl-i1-bench-'));
try {
  const fixture = buildFixture();
  await inProcessPhase(report, fixture, scratch);
  if (process.env.GL_DB_PORT === '5556' && process.env.GL_DB_PASSWORD) {
    report.guards.ports_touched = [5556];
    report.postgres_disposable = {};
    const fingerprints = new Set([report.fingerprint.full_row]);
    for (const store of ['jsonb', 'dual']) {
      const runs = {flag_off: await pgRun(fixture, store, false), flag_on: await pgRun(fixture, store, true)};
      for (const run of Object.values(runs)) {
        fingerprints.add(run.reference_fingerprint);
        fingerprints.add(run.reload.reference_fingerprint);
      }
      report.postgres_disposable[store] = runs;
    }
    report.postgres_disposable.fingerprint_parity = fingerprints.size === 1;
  } else {
    report.postgres_disposable = {skipped: 'Set GL_DB_PORT=5556 and GL_DB_PASSWORD (isolated stack) to run'};
  }
} finally {
  rmSync(scratch, {recursive: true, force: true});
}

const outPath = typeof args.out === 'string'
  ? args.out
  : join(root, 'docs/superpowers/evidence/stage-i1-catalog-mirror/disposable-bench.json');
mkdirSync(dirname(outPath), {recursive: true});
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({
  wrote: outPath,
  serialized_workspace: report.serialized_workspace,
  fingerprint_parity: report.fingerprint.parity,
  pg: report.postgres_disposable.skipped ?? {
    jsonb: {off: report.postgres_disposable.jsonb.flag_off.durable, on: report.postgres_disposable.jsonb.flag_on.durable},
    dual: {off: report.postgres_disposable.dual.flag_off.durable, on: report.postgres_disposable.dual.flag_on.durable},
    parity: report.postgres_disposable.fingerprint_parity,
  },
}, null, 2));
