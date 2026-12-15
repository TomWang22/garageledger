/**
 * PR #97 — disposable Correct values… acceptance.
 * Free ports + disposable schema on PG 5556. Never touches tw5126 / operator 5191/8791.
 * Screenshots → test-results/pr97-correction.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setOwnership,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {empty, ingest} from '../src/model.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
} from '../tests/helpers/evo-shelby-fixture.js';

const SCREENSHOTS = process.env.GL_PR97_SCREENSHOTS || 'test-results/pr97-correction';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function shelbyRef() {
  return {
    car_id: SHELBY_ID,
    class: 'B',
    max_stars: 4,
    evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93},
    raw: {
      evo_supported: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= 4; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
        return rows;
      }),
      star_profiles: {
        4: {
          stage: 4,
          common: Object.fromEntries(METRICS.map((m) => [m, 4])),
          rare: Object.fromEntries(METRICS.map((m) => [m, 4])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

function seedGarage() {
  const catalog = {[SHELBY_ID]: shelbyRef()};
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: SHELBY_ID,
      car: 'Ford Shelby GT350R',
      locked: false,
      star: 4,
      upgStar: 4,
      evo: true,
      class: 'B',
    }],
  });
  const car = state.cars.find((row) => row.raw.carId === SHELBY_ID);
  car.class = 'B';
  car.maxStars = 4;
  car.parts = maxPartsFromReference(catalog[SHELBY_ID]);
  let evo = createEvoConfiguration({
    carId: SHELBY_ID, catalogCapability: true, historicalRawEvo: true, unlock: 'unlocked',
  });
  evo = setActiveMode(evo, 'evo');
  evo = setReferenceSelection(evo, {
    provider: 'a9garage',
    mode: 'a9_only',
    car_id: SHELBY_ID,
    version: null,
    release_id: '43',
  });
  for (const [category, id] of Object.entries(CAST_IRON_EQUIPPED)) {
    evo = setEquipped(evo, category, id);
    evo = setOwnership(evo, category, id, 'owned');
  }
  car.evo_configuration = evo;
  car.raw.performance_source = 'calculated';
  delete car.raw.manual_performance;
  state.catalog = catalog;
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_pr97_shadow_${table}`);
  }
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

async function openDetails(page, carId) {
  await card(page, carId).getByRole('button', {name: 'Details', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: /Details/i});
  await expect(dialog).toBeVisible();
  return dialog;
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('disposable: Correct values Apply / Cancel / Save / reload / provenance', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(300_000);
  page.setDefaultTimeout(25_000);

  const db = await createIsolatedSchema();
  await unshadowPublicCatalog(db.pool);
  let api;
  let vite;
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  try {
    const probeApi = await startApi(db.schema, {GL_ALLOWED_ORIGINS: 'http://127.0.0.1'});
    const listed = await (await fetch(`${probeApi.base}/catalog/evo-reference`)).json();
    const byProvider = Object.fromEntries((listed.pointers || []).map((p) => [p.provider, String(p.release_id)]));
    if (!(listed.activated === true && byProvider['asec-evo'] === '42' && byProvider['a9garage-evo'] === '43')) {
      await probeApi.stop();
      test.skip(true, 'Requires activated public EVO pointers asec-evo=42 and a9garage-evo=43');
      return;
    }
    await probeApi.stop();

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    api.url = url;
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr97-correction',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${api.url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`pr97_${randomBytes(4).toString('hex')}`);
    await page.getByLabel('Password', {exact: true}).fill(randomBytes(20).toString('hex'));
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${api.url}/app`);

    const garage = seedGarage();
    const putStatus = await page.evaluate(async ({apiBase, state}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: 0, state}),
      });
      return put.status;
    }, {apiBase: api.base, state: garage});
    expect(putStatus).toBe(200);

    await page.goto(`${api.url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await expect(card(page, SHELBY_ID)).toBeVisible({timeout: 30_000});

    let dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog).toContainText(/read-only/i);
    await expect(dialog.getByRole('button', {name: 'Correct values…'})).toBeVisible();
    await capture(dialog, 'details-readonly-desktop');

    // Cancel is effect-free
    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    await expect(dialog.getByRole('heading', {name: 'Correct values'})).toBeVisible();
    await dialog.locator('[data-metric="maximum_air_speed"] input').fill('333.3');
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toContainText(/read-only/i);
    const afterCancel = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      const car = ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r');
      return {revision: ws.revision, corrections: car?.raw?.performance_corrections ?? null};
    }, api.base);
    expect(afterCancel.corrections).toBe(null);

    // Apply to working garage
    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    await dialog.locator('[data-metric="maximum_air_speed"] input').fill('333.3');
    await dialog.getByRole('button', {name: 'Apply to working garage'}).click();
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/333\.3/);
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/Manual entry|Manual/);
    await capture(dialog, 'details-corrected-air-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-corrected-air-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    // Manual performance must stay unset (no whole-car Manual switch)
    const afterApply = await page.evaluate(async (apiBase) => {
      const key = Object.keys(localStorage).find((k) => k.includes('garageledger') || k.includes('workspace'));
      // WC may be in IndexedDB; read via UI: re-open correction panel seed
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return {
        revision: ws.revision,
        durableCorrections: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r')?.raw?.performance_corrections ?? null,
        performanceSource: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r')?.raw?.performance_source,
        storageHint: key || null,
      };
    }, api.base);
    // Apply is WC-only — durable revision unchanged and no durable corrections yet
    expect(afterApply.durableCorrections).toBe(null);
    expect(afterApply.performanceSource).not.toBe('manual');

    // Save changes (Tier A)
    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    await expect(dialog.locator('[data-metric="maximum_air_speed"] input')).toHaveValue('333.3');
    await dialog.getByRole('button', {name: 'Save changes'}).click();
    await expect(dialog).toContainText(/read-only/i, {timeout: 30_000});

    const afterSave = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      const car = ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r');
      return {
        revision: ws.revision,
        corrections: car?.raw?.performance_corrections ?? null,
        performanceSource: car?.raw?.performance_source,
        manual: car?.raw?.manual_performance ?? null,
      };
    }, api.base);
    expect(afterSave.corrections?.schema).toBe('garageledger-perf-corrections-1');
    expect(afterSave.corrections?.entries?.maximum_air_speed?.value).toBe(333.3);
    expect(afterSave.performanceSource).not.toBe('manual');
    expect(afterSave.manual).toBe(null);

    // Reload from PostgreSQL
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/333\.3/);
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/Manual entry|Manual/);
    await capture(dialog, 'details-reloaded-correction-desktop');

    // Reset via panel + Save
    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    await dialog.locator('[data-metric="maximum_air_speed"]').getByRole('button', {name: 'Reset'}).click();
    await dialog.getByRole('button', {name: 'Save changes'}).click();
    await expect(dialog).toContainText(/read-only/i, {timeout: 30_000});
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).not.toContainText(/333\.3/);

    expect(pageErrors, pageErrors.join('\n')).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
