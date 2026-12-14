/**
 * Tier A save benchmark on disposable Postgres 5556.
 *
 * Creates an isolated schema and a new account. Never reads or writes
 * account:fdd44f8b, tw5126, port 5545, or port 5544.
 *
 *   GL_ISOLATED_ENV_FILE=... node scripts/bench-workspace-save-tiera.mjs
 *
 * Prints phase timings and writes tmp/tiera-save-bench.json.
 */
import {existsSync, readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const FROZEN_ACCOUNT = 'fdd44f8b';
const CARS = 300;
const CATALOG_TARGET = 10 * 1024 * 1024;
const VIEWS_TARGET = Math.round(23.8 * 1024 * 1024);
const OMIT_ITERS = 5;
const FULL_ITERS = 3;
const root = dirname(dirname(fileURLToPath(import.meta.url)));

function fail(message) {
  console.error(message);
  process.exit(2);
}

function loadIsolatedEnv() {
  const file = process.env.GL_ISOLATED_ENV_FILE || '/Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env';
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    fail(`Refusing bench: isolated env file is missing (${file}). Will not fall back to port 5545.`);
  }
  const parsed = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) parsed[match[1]] = match[2];
  }
  if (parsed.GL_DB_PORT !== '5556') fail(`Refusing bench: isolated env port is ${parsed.GL_DB_PORT || 'unset'}, not 5556.`);
  if (!parsed.GL_DB_PASSWORD) fail('Refusing bench: isolated env has no GL_DB_PASSWORD.');
  process.env.GL_DB_PORT = '5556';
  process.env.GL_DB_PASSWORD = parsed.GL_DB_PASSWORD;
}

function car(index) {
  const id = `bench-car-${String(index).padStart(3, '0')}`;
  return {
    raw: {carId: id, car: `Bench ${index}`, locked: false, star: 2, upgStar: 1, evo: false, oc: false, noEip: false},
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    parts: {
      top_speed: {stage: 3, common: 1, rare: 0, epic: 0},
      acceleration: {stage: 3, common: 1, rare: 0, epic: 0},
      handling: {stage: 3, common: 1, rare: 0, epic: 0},
      nitro: {stage: 3, common: 1, rare: 0, epic: 0},
    },
    evoParts: {},
    active: true,
  };
}

function buildState() {
  const cars = Array.from({length: CARS}, (_, i) => car(i));
  const catalog = {};
  const each = Math.max(32, Math.floor(CATALOG_TARGET / CARS));
  const blob = 'y'.repeat(each);
  for (const entry of cars) catalog[entry.raw.carId] = {name: entry.raw.car, rank: 2000, blob};
  const viewEach = Math.max(32, Math.floor(VIEWS_TARGET / 2 / CARS));
  const viewBlob = 'z'.repeat(viewEach);
  const catalogViews = {asec: {}, a9: {}};
  for (const entry of cars) {
    catalogViews.asec[entry.raw.carId] = {rank: 2100, blob: viewBlob};
    catalogViews.a9[entry.raw.carId] = {rank: 2200, blob: viewBlob};
  }
  return {
    schema: 'garageledger-1',
    cars,
    imports: [{at: '2026-12-14T00:00:00.000Z', source: {kind: 'tiera-bench', rows: CARS}}],
    catalog,
    catalogViews,
    meta: {policy: 'merged_strict', bench: true},
  };
}

function pct(sorted, p) {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function summarize(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return {n: sorted.length, p50: pct(sorted, 50), p95: pct(sorted, 95), min: sorted[0], max: sorted.at(-1)};
}

function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/).map((entry) => entry.split(';')[0].trim()).filter(Boolean).join('; ');
}

loadIsolatedEnv();

const {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} = await import('../tests/helpers/local-account-fixture.js');
const {buildWorkspacePutBody} = await import('../src/workspace-reference-fingerprint.js');

const db = await createIsolatedSchema();
if (!db.schema.startsWith('gl_account_test_') || db.schema.includes(FROZEN_ACCOUNT)) {
  await db.drop();
  fail(`Refusing bench schema ${db.schema}`);
}
const api = await startApi(db.schema, {GL_PERSONAL_STORE: 'jsonb'});
const report = {
  port: 5556,
  schema: db.schema,
  store: 'jsonb',
  cars: CARS,
  frozen_account_touched: false,
  scenarios: {},
};

try {
  const username = `tiera_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${api.base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  if (bootstrap.status !== 201) throw new Error(`Bootstrap failed: ${bootstrap.status} ${await bootstrap.text()}`);
  const cookie = cookieFromResponse(bootstrap);
  const me = await (await fetch(`${api.base}/auth/me`, {headers: {cookie}})).json();
  if (!me.ownerKey || me.ownerKey.includes(FROZEN_ACCOUNT)) throw new Error('Refusing frozen or missing account');
  report.owner_prefix = me.ownerKey.slice(0, 12);

  const state = buildState();
  const catalogBytes = Buffer.byteLength(JSON.stringify(state.catalog));
  const viewBytes = Buffer.byteLength(JSON.stringify(state.catalogViews));
  report.catalog_bytes = catalogBytes;
  report.catalog_views_bytes = viewBytes;
  report.seed_state_bytes = Buffer.byteLength(JSON.stringify(state));

  let revision = 0;
  let acknowledged = null;
  const send = async (payload, {expectStatus = 200} = {}) => {
    const serializeStarted = performance.now();
    const body = JSON.stringify(payload);
    const serializeMs = performance.now() - serializeStarted;
    const started = performance.now();
    const response = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', cookie, 'X-CSRF-Token': me.csrfToken},
      body,
    });
    const raw = await response.text();
    const e2eMs = performance.now() - started;
    const parseStarted = performance.now();
    const parsed = raw ? JSON.parse(raw) : null;
    const cars = parsed?.state?.cars?.length ?? state.cars.length;
    const renderMs = performance.now() - parseStarted;
    if (response.status !== expectStatus) {
      throw new Error(`${expectStatus} expected, got ${response.status}: ${raw.slice(0, 300)}`);
    }
    return {
      status: response.status,
      request_bytes: Buffer.byteLength(body),
      serialize_ms: serializeMs,
      e2e_ms: e2eMs,
      response_ms: renderMs,
      response_bytes: Buffer.byteLength(raw),
      profile: parsed?.profile || null,
      revision: parsed?.revision ?? null,
      reference_fingerprint: parsed?.reference_fingerprint ?? null,
      code: parsed?.code ?? null,
      cars,
    };
  };

  const seedPayload = await buildWorkspacePutBody({state, revision, acknowledgedReferenceFingerprint: null, forceFullSave: true});
  seedPayload.profile = true;
  const seed = await send(seedPayload);
  revision = seed.revision;
  acknowledged = seed.reference_fingerprint;
  report.seed = {request_bytes: seed.request_bytes, e2e_ms: Math.round(seed.e2e_ms), profile: seed.profile};

  async function runScenario(name, iterations, makePayload, {expectStatus = 200, advance = true} = {}) {
    const samples = [];
    for (let i = 0; i < iterations; i++) {
      const prepareStarted = performance.now();
      const payload = await makePayload(i);
      const prepareMs = performance.now() - prepareStarted;
      payload.profile = true;
      const sample = await send(payload, {expectStatus});
      sample.prepare_ms = prepareMs;
      samples.push(sample);
      if (advance && sample.status === 200) {
        revision = sample.revision;
        acknowledged = sample.reference_fingerprint;
      }
    }
    const field = (key) => summarize(samples.map((sample) => sample[key]));
    const profileField = (key) => summarize(samples.map((sample) => sample.profile?.[key]));
    report.scenarios[name] = {
      status: samples[0]?.status ?? null,
      code: samples[0]?.code ?? null,
      request_bytes: samples[0]?.request_bytes ?? null,
      response_bytes: samples[0]?.response_bytes ?? null,
      client_prepare_ms: field('prepare_ms'),
      client_serialize_ms: field('serialize_ms'),
      api_parse_ms: profileField('parse_ms'),
      api_resolve_ms: profileField('resolve_ms'),
      api_fingerprint_ms: profileField('fingerprint_ms'),
      db_commit_ms: profileField('db_ms'),
      api_total_ms: profileField('total_ms'),
      response_render_ms: field('response_ms'),
      e2e_ms: field('e2e_ms'),
    };
  }

  const omitPayload = () => buildWorkspacePutBody({
    state,
    revision,
    acknowledgedReferenceFingerprint: acknowledged,
  });

  await runScenario('before_full_single_eip', FULL_ITERS, async (i) => {
    state.cars[0].parts.top_speed.epic = i + 1;
    return buildWorkspacePutBody({state, revision, forceFullSave: true});
  });
  await runScenario('after_omit_single_eip', OMIT_ITERS, async (i) => {
    state.cars[0].parts.top_speed.epic = 10 + i;
    return omitPayload();
  });
  await runScenario('evo_config', OMIT_ITERS, async (i) => {
    state.cars[1].evo_configuration = {schema: 'bench-evo', rank: 40 + i, provider: 'asec'};
    return omitPayload();
  });
  await runScenario('manual_perf', OMIT_ITERS, async (i) => {
    state.cars[2].status = 'draft';
    state.cars[2].current = {
      rank: 1500 + i, top_speed_mph: 180 + i, acceleration: 70, handling: 60, nitro: 50,
      source: 'manual draft',
    };
    return omitPayload();
  });
  await runScenario('installed_package', OMIT_ITERS, async (i) => {
    state.cars[3].parts = {
      top_speed: {stage: 4, common: 2, rare: 1, epic: i % 3},
      acceleration: {stage: 4, common: 2, rare: 1, epic: 1},
      handling: {stage: 4, common: 2, rare: 1, epic: 1},
      nitro: {stage: 4, common: 2, rare: 1, epic: 2},
    };
    return omitPayload();
  });
  await runScenario('batch', OMIT_ITERS, async (i) => {
    for (let n = 0; n < 40; n++) state.cars[n].raw.star = 2 + ((i + n) % 3);
    return omitPayload();
  });
  await runScenario('unchanged_save', OMIT_ITERS, () => omitPayload());
  await runScenario('reference_change_full_save', FULL_ITERS, async (i) => {
    state.catalog[state.cars[0].raw.carId].rank = 3000 + i;
    acknowledged = null;
    return buildWorkspacePutBody({state, revision, forceFullSave: true});
  });

  const conflictSamples = [];
  for (let i = 0; i < OMIT_ITERS; i++) {
    const payload = await omitPayload();
    payload.revision = '0';
    payload.profile = true;
    conflictSamples.push(await send(payload, {expectStatus: 409}));
  }
  report.scenarios.revision_conflict = {
    status: 409,
    code: conflictSamples[0].code,
    request_bytes: conflictSamples[0].request_bytes,
    e2e_ms: summarize(conflictSamples.map((sample) => sample.e2e_ms)),
    db_commit_ms: summarize(conflictSamples.map((sample) => sample.profile?.db_ms)),
    api_resolve_ms: summarize(conflictSamples.map((sample) => sample.profile?.resolve_ms)),
  };

  const retrySamples = [];
  for (let i = 0; i < FULL_ITERS; i++) {
    state.cars[4].raw.star = 3 + (i % 2);
    const mismatch = await omitPayload();
    mismatch.reference_fingerprint = 'f'.repeat(64);
    mismatch.profile = true;
    const rejected = await send(mismatch, {expectStatus: 409});
    const full = await buildWorkspacePutBody({state, revision, forceFullSave: true});
    full.profile = true;
    const saved = await send(full);
    revision = saved.revision;
    acknowledged = saved.reference_fingerprint;
    retrySamples.push({
      e2e_ms: rejected.e2e_ms + saved.e2e_ms,
      reject_bytes: rejected.request_bytes,
      full_bytes: saved.request_bytes,
      db_commit_ms: (rejected.profile?.db_ms || 0) + (saved.profile?.db_ms || 0),
    });
  }
  report.scenarios.failed_retry = {
    status: '409_then_200',
    reject_request_bytes: retrySamples[0].reject_bytes,
    full_request_bytes: retrySamples[0].full_bytes,
    e2e_ms: summarize(retrySamples.map((sample) => sample.e2e_ms)),
    db_commit_ms: summarize(retrySamples.map((sample) => sample.db_commit_ms)),
  };

  const reloadSamples = [];
  for (let i = 0; i < OMIT_ITERS; i++) {
    const started = performance.now();
    const response = await fetch(`${api.base}/workspace`, {headers: {cookie}});
    const raw = await response.text();
    const e2eMs = performance.now() - started;
    const parseStarted = performance.now();
    const parsed = JSON.parse(raw);
    const renderMs = performance.now() - parseStarted;
    if (!parsed.state?.catalog || !parsed.state?.catalogViews) throw new Error('Reload dropped embedded catalog references');
    reloadSamples.push({e2e_ms: e2eMs, response_ms: renderMs, response_bytes: Buffer.byteLength(raw)});
  }
  report.scenarios.reload = {
    response_bytes: reloadSamples[0].response_bytes,
    response_render_ms: summarize(reloadSamples.map((sample) => sample.response_ms)),
    e2e_ms: summarize(reloadSamples.map((sample) => sample.e2e_ms)),
    catalog_present: true,
  };

  const backupSamples = [];
  for (let i = 0; i < FULL_ITERS; i++) {
    const getStarted = performance.now();
    const exported = await fetch(`${api.base}/workspace/export`, {headers: {cookie}});
    const raw = await exported.text();
    const getMs = performance.now() - getStarted;
    const parsed = JSON.parse(raw);
    if (!parsed.state?.catalog || !parsed.state?.catalogViews || !parsed.exportedAt) {
      throw new Error('Export is missing catalog recovery data');
    }
    const payload = await buildWorkspacePutBody({
      state: parsed.state,
      revision,
      forceFullSave: true,
    });
    payload.profile = true;
    const saved = await send(payload);
    revision = saved.revision;
    acknowledged = saved.reference_fingerprint;
    backupSamples.push({
      export_bytes: Buffer.byteLength(raw),
      export_ms: getMs,
      restore_request_bytes: saved.request_bytes,
      restore_e2e_ms: saved.e2e_ms,
      db_commit_ms: saved.profile?.db_ms,
    });
  }
  report.scenarios.full_backup_restore = {
    export_bytes: backupSamples[0].export_bytes,
    restore_request_bytes: backupSamples[0].restore_request_bytes,
    export_ms: summarize(backupSamples.map((sample) => sample.export_ms)),
    restore_e2e_ms: summarize(backupSamples.map((sample) => sample.restore_e2e_ms)),
    db_commit_ms: summarize(backupSamples.map((sample) => sample.db_commit_ms)),
    catalog_present: true,
  };

  try {
    const {chromium} = await import('@playwright/test');
    const chromePath = process.env.GL_CHROME_PATH
      || join(process.env.HOME || '', 'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
    let browser;
    try {
      browser = await chromium.launch({headless: true});
    } catch (error) {
      if (!existsSync(chromePath)) throw error;
      browser = await chromium.launch({headless: true, executablePath: chromePath});
    }
    const page = await browser.newPage();
    await page.goto('about:blank');
    const measure = (value) => page.evaluate((payload) => {
      const started = performance.now();
      const text = JSON.stringify(payload);
      const parsed = JSON.parse(text);
      return {
        serialize_ms: performance.now() - started,
        bytes: text.length,
        cars: parsed.state?.cars?.length ?? null,
        catalog: parsed.state?.catalog ? Object.keys(parsed.state.catalog).length : 0,
      };
    }, value);
    const fullBody = await buildWorkspacePutBody({state, revision, forceFullSave: true});
    const omitBody = await buildWorkspacePutBody({
      state,
      revision,
      acknowledgedReferenceFingerprint: acknowledged,
    });
    report.browser = {
      full_save: await measure(fullBody),
      omit_save: await measure(omitBody),
    };
    await browser.close();
  } catch (error) {
    report.browser = {unavailable: error.message};
  }

  const finalGet = await (await fetch(`${api.base}/workspace`, {headers: {cookie}})).json();
  report.final = {
    revision: finalGet.revision,
    cars: finalGet.state?.cars?.length ?? 0,
    catalog_keys: finalGet.state?.catalog ? Object.keys(finalGet.state.catalog).length : 0,
    catalog_views: finalGet.state?.catalogViews ? Object.keys(finalGet.state.catalogViews) : [],
  };
  if (report.final.cars !== CARS || report.final.catalog_keys !== CARS) {
    throw new Error(`Bench finished with an incomplete snapshot: ${JSON.stringify(report.final)}`);
  }
} finally {
  await api.stop();
  await db.drop();
}

mkdirSync(join(root, 'tmp'), {recursive: true});
const out = join(root, 'tmp', 'tiera-save-bench.json');
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  schema: report.schema,
  catalog_bytes: report.catalog_bytes,
  catalog_views_bytes: report.catalog_views_bytes,
  seed_state_bytes: report.seed_state_bytes,
  scenarios: report.scenarios,
  browser: report.browser,
  final: report.final,
  wrote: out,
}, null, 2));
