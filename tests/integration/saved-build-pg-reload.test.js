/**
 * Disposable PG 5556: Calculated save → PUT workspace → GET reload → Collection/Compare.
 * Never touches tw5126 / 5545 / 5544.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../../src/model.js';
import {confirmCustomBuildWithPerformance} from '../../src/performance-source.js';
import {resolveCollectionStats} from '../../src/collection-display.js';
import {resolveGarageRank} from '../../src/collection-rank.js';
import {resolveCompareSide} from '../../src/compare-modes.js';
import {draftRemainingCost} from '../../src/custom-build-view.js';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('../fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const REGULAR = {stage: 12, common: 8, rare: 4};
const EPICS_2021 = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};

function parts(epics) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: REGULAR.stage,
    common: REGULAR.common,
    rare: REGULAR.rare,
    epic: epics[attribute],
  }]));
}

function buildWorkspace(epics) {
  const ref = structuredClone(FIXTURE.catalog_reference);
  const carId = ref.car_id || 'kimera-evo37';
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 4,
      evo: false,
      oc: false,
      manualRank: 3064,
    }],
  });
  state = confirmCustomBuildWithPerformance({
    state,
    carId,
    partsDraft: {parts: parts(epics), profile: 5, ownedStars: 5},
    observationDraft: {freshnessConfirmed: false},
    performanceMode: 'calculated',
    recordInGameConfirmation: false,
  });
  state.catalog = {[carId]: ref};
  return {state, carId, catalog: state.catalog};
}

function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '')
    .split(/,(?=[^;]+?=)/)
    .map((c) => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function createOwner(base) {
  const username = `sb_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  assert.equal(bootstrap.status, 201, await bootstrap.text());
  const cookie = cookieFromResponse(bootstrap);
  assert.ok(cookie.includes('gl_session='));
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  return {cookie, csrf: me.csrfToken, username};
}

test('integration: Kimera saved-build survives PostgreSQL PUT/GET and resolves Collection', async (t) => {
  if (!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const {cookie, csrf} = await createOwner(api.base);
    const first = buildWorkspace(EPICS_2021);
    const put = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        cookie,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({revision: 0, state: first.state}),
    });
    assert.equal(put.status, 200, await put.text());

    const get = await fetch(`${api.base}/workspace`, {headers: {cookie}});
    assert.equal(get.status, 200);
    const payload = await get.json();
    const car = payload.state.cars.find((item) => item.raw.carId === first.carId);
    assert.ok(car);
    assert.equal(car.raw.manualRank, 3064);
    assert.equal(car.raw.performance_source, 'calculated');
    assert.equal(car.parts.top_speed.epic, 2);
    assert.equal(car.parts.acceleration.epic, 0);

    const catalog = first.catalog;
    const resolution = resolveCollectionStats(car, {mode: 'Auto', catalog, estimateEnabled: true});
    assert.equal(resolution.stats.rank, 3064);
    assert.equal(Number(resolution.stats.top_speed_mph.toFixed(1)), 185);
    assert.equal(resolution.stats.acceleration, 80.18);
    assert.equal(resolution.stats.handling, 78.18);
    assert.equal(resolution.stats.nitro, 56.41);
    const garageRank = resolveGarageRank(car, {
      catalog,
      displayMode: 'Auto',
      estimateEnabled: true,
      resolution,
    });
    assert.equal(garageRank.rank, 3064);
    assert.notEqual(garageRank.source, 'imported_manual_rank');
    const compare = resolveCompareSide(car, catalog, 'subject', 'calculated_vs_calculated', {estimateEnabled: true});
    assert.equal(compare.stats.rank, 3064);
    assert.equal(draftRemainingCost(car.parts, catalog[first.carId], 5).credits, 540_000);

    const second = buildWorkspace({...EPICS_2021, acceleration: 1});
    const put2 = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        cookie,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({revision: payload.revision, state: second.state}),
    });
    assert.equal(put2.status, 200, await put2.text());
    const get2 = await (await fetch(`${api.base}/workspace`, {headers: {cookie}})).json();
    const car2 = get2.state.cars.find((item) => item.raw.carId === first.carId);
    const res2 = resolveCollectionStats(car2, {mode: 'Calculated', catalog, estimateEnabled: true});
    assert.equal(res2.stats.rank, 3081);
    assert.equal(Number(res2.stats.acceleration.toFixed(2)), 80.58);
    assert.equal(car2.raw.manualRank, 3064);
    assert.equal(draftRemainingCost(car2.parts, catalog[first.carId], 5).credits, 360_000);
  } finally {
    await api.stop();
    await db.drop();
  }
});

test('integration: source-only preference survives PostgreSQL PUT/GET without staling observation', async (t) => {
  if (!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const {cookie, csrf} = await createOwner(api.base);
    const seeded = buildWorkspace(EPICS_2021);
    const carId = seeded.carId;
    let state = seeded.state;
    const car0 = state.cars.find((item) => item.raw.carId === carId);
    car0.status = 'verified';
    car0.current = {
      rank: 3064,
      top_speed_mph: 185,
      acceleration: 80.18,
      handling: 78.18,
      nitro: 56.41,
    };
    const revisionBefore = car0.revision;
    const parts = car0.parts;
    state = confirmCustomBuildWithPerformance({
      state,
      carId,
      partsDraft: {parts, profile: 5, ownedStars: 5},
      observationDraft: null,
      performanceMode: 'imported',
      persistPerformanceSource: true,
      writeManualPerformanceIfUnchanged: false,
    });
    assert.equal(state.cars.find((item) => item.raw.carId === carId).raw.performance_source, 'imported');
    assert.equal(state.cars.find((item) => item.raw.carId === carId).status, 'verified');
    assert.equal(state.cars.find((item) => item.raw.carId === carId).revision, revisionBefore);

    const put = await fetch(`${api.base}/workspace`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        cookie,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({revision: 0, state}),
    });
    assert.equal(put.status, 200, await put.text());
    const get = await (await fetch(`${api.base}/workspace`, {headers: {cookie}})).json();
    const restored = get.state.cars.find((item) => item.raw.carId === carId);
    assert.equal(restored.raw.performance_source, 'imported');
    assert.equal(restored.status, 'verified');
    assert.equal(restored.raw.manualRank, 3064);
    assert.equal(restored.revision, revisionBefore);
  } finally {
    await api.stop();
    await db.drop();
  }
});
