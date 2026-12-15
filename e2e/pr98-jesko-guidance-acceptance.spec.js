/**
 * PR #98 — disposable Standard Jesko Absolut Correct values guidance + save/reload.
 * PG 5556 isolated schema only. Screenshots → test-results/pr98-jesko-guidance.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {empty, ingest} from '../src/model.js';

const SCREENSHOTS = process.env.GL_PR98_SCREENSHOTS || 'test-results/pr98-jesko-guidance';
const JESKO_ID = 'koenigsegg-jesko-absolut';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

const MAX = {
  rank: 5223,
  nitro: 33.34,
  handling: 61.28,
  acceleration: 83.36,
  top_speed_mph: 336.16181500039767,
};
const STOCK = {
  rank: 4000,
  nitro: 25.5,
  handling: 50.1,
  acceleration: 74.8,
  top_speed_mph: 300.7,
};

function upgradeCosts(maxStars) {
  return METRICS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= maxStars; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
      rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
      rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
    }
    rows.push({metric, kind: 'epic', slot: 1, required_stars: maxStars, credits: 5000});
    return rows;
  });
}

function jeskoRef(provider) {
  return {
    car_id: JESKO_ID,
    class: 'S',
    provider,
    max_stars: 6,
    stock_stats: STOCK,
    max_stats: MAX,
    raw: {
      class: 'S',
      max_stars: 6,
      stock_stats: STOCK,
      max_stats: MAX,
      upgrade_costs_complete: true,
      upgrade_costs: upgradeCosts(6),
      star_profiles: {
        6: {
          stage: 6,
          common: Object.fromEntries(METRICS.map((m) => [m, 6])),
          rare: Object.fromEntries(METRICS.map((m) => [m, 6])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: MAX,
        },
      },
    },
  };
}

function seedGarage() {
  const asec = jeskoRef('asec');
  const a9 = jeskoRef('a9');
  const merged = jeskoRef('merged');
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: JESKO_ID,
      car: 'Koenigsegg Jesko Absolut',
      locked: false,
      star: 6,
      upgStar: 6,
      evo: false,
      class: 'S',
    }],
  });
  const car = state.cars.find((row) => row.raw.carId === JESKO_ID);
  car.class = 'S';
  car.maxStars = 6;
  car.parts = maxPartsFromReference(merged);
  car.raw.performance_source = 'calculated';
  state.catalog = {[JESKO_ID]: merged};
  state.catalogViews = {
    asec: {[JESKO_ID]: asec},
    a9: {[JESKO_ID]: a9},
    merged: {[JESKO_ID]: merged},
  };
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_pr98_shadow_${table}`);
  }
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('disposable: Jesko Absolut Standard guidance, Apply A9 suggestion, Save, reload', async ({page}) => {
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
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    api.url = url;
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr98-jesko',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${api.url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`pr98_${randomBytes(4).toString('hex')}`);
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
    await expect(card(page, JESKO_ID)).toBeVisible({timeout: 30_000});

    await card(page, JESKO_ID).getByRole('button', {name: 'Details', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: /Details/i});
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/336\.2 mph|336 mph/);
    await expect(dialog).not.toContainText('336.161815');

    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    const panel = dialog.getByLabel('Correct values');
    await expect(panel.getByRole('heading', {name: 'Koenigsegg Jesko Absolut'})).toBeVisible();
    const ground = panel.locator('[data-metric="ground_top_speed"]');
    await expect(ground.getByRole('button', {name: /Use A9Garage · 336/})).toBeEnabled();
    await expect(ground.getByRole('button', {name: /Use ASEC · 336/})).toBeEnabled();
    await expect(panel.locator('[data-metric="maximum_air_speed"]').getByRole('button', {name: /A9Garage unavailable/})).toBeDisabled();
    await expect(panel.locator('.perf-correction-footer')).toBeVisible();
    await capture(dialog, 'jesko-correct-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'jesko-correct-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    await ground.getByRole('button', {name: /Use A9Garage · 336/}).click();
    await expect(ground.locator('input')).not.toHaveValue('');
    await panel.getByRole('button', {name: 'Save changes'}).click();
    await expect(dialog.getByRole('button', {name: 'Correct values…'})).toBeVisible({timeout: 30_000});

    const afterSave = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      const car = ws.state.cars.find((c) => c.raw.carId === 'koenigsegg-jesko-absolut');
      return {
        revision: ws.revision,
        correction: car?.raw?.performance_corrections?.entries?.ground_top_speed ?? null,
        performanceSource: car?.raw?.performance_source,
      };
    }, api.base);
    expect(afterSave.correction?.value).toBeCloseTo(336.16181500039767, 5);
    expect(afterSave.correction?.source).toBe('provider_guidance');
    expect(afterSave.performanceSource).toBe('calculated');

    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    await card(page, JESKO_ID).getByRole('button', {name: 'Details', exact: true}).click();
    const reloaded = page.getByRole('dialog', {name: /Details/i});
    await expect(reloaded.locator('[data-metric="ground_top_speed"]')).toContainText(/336/);
    await expect(reloaded.locator('[data-metric="ground_top_speed"]')).toContainText(/Provider guidance|Manual/i);
    await capture(reloaded, 'jesko-reloaded-desktop');

    expect(pageErrors, pageErrors.join('\n')).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
