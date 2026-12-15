/**
 * Standard-extended synthetic fixture e2e — Details published reference section.
 * Disposable schema only. Does not activate recovered private bake.
 * Screenshots → test-results/standard-extended-synthetic + docs evidence copy.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile, copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {empty, ingest} from '../src/model.js';

const SCREENSHOTS = process.env.GL_STD_EXT_SCREENSHOTS || 'test-results/standard-extended-synthetic';
const EVIDENCE = 'docs/superpowers/evidence/standard-extended-synthetic';
const CAR_ID = 'synth-goldmax-agree';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KMH_PER_MPH = 1.609344;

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

function syntheticRef(provider) {
  const maxStars = 5;
  const max = {rank: 4000, top_speed_mph: 400 / KMH_PER_MPH, acceleration: 80, handling: 60, nitro: 30};
  const stock = {rank: 3000, top_speed_mph: 380 / KMH_PER_MPH, acceleration: 70, handling: 50, nitro: 20};
  return {
    car_id: CAR_ID,
    class: 'S',
    provider,
    max_stars: maxStars,
    stock_stats: stock,
    max_stats: max,
    raw: {
      class: 'S',
      max_stars: maxStars,
      stock_stats: stock,
      max_stats: max,
      upgrade_costs_complete: true,
      upgrade_costs: upgradeCosts(maxStars),
      star_profiles: {
        [maxStars]: {
          stage: maxStars,
          common: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          rare: Object.fromEntries(METRICS.map((m) => [m, maxStars])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: max,
        },
      },
    },
  };
}

const CAR_ID_B = 'synth-air-only';

function seedGarage() {
  const ids = [CAR_ID, CAR_ID_B];
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: ids.map((carId, i) => ({
      carId,
      car: carId === CAR_ID ? 'Synthetic Goldmax Agree' : 'Synthetic Air Only',
      locked: false,
      star: 5,
      upgStar: 5,
      evo: false,
      class: 'S',
    })),
  });
  state.catalog = {};
  state.catalogViews = {asec: {}, a9: {}, merged: {}};
  for (const carId of ids) {
    const asec = {...syntheticRef('asec'), car_id: carId};
    const a9 = {...syntheticRef('a9'), car_id: carId};
    const merged = {...syntheticRef('merged'), car_id: carId};
    const car = state.cars.find((row) => row.raw.carId === carId);
    car.class = 'S';
    car.maxStars = 5;
    car.parts = maxPartsFromReference(merged);
    car.raw.performance_source = 'calculated';
    state.catalog[carId] = merged;
    state.catalogViews.asec[carId] = asec;
    state.catalogViews.a9[carId] = a9;
    state.catalogViews.merged[carId] = merged;
  }
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_stdext_shadow_${table}`);
  }
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await mkdir(EVIDENCE, {recursive: true});
  const dest = join(SCREENSHOTS, `${name}.png`);
  await locator.screenshot({path: dest, animations: 'disabled'});
  await copyFile(dest, join(EVIDENCE, `${name}.png`));
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('synthetic Standard-extended: Details shows configured + published reference; Correct guidance', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(300_000);
  page.setDefaultTimeout(25_000);

  const fixture = JSON.parse(
    await readFile(join(process.cwd(), 'tests/fixtures/standard-extended/synthetic-cohort.json'), 'utf8'),
  );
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
      cacheDir: 'node_modules/.vite-stdext-synth',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${api.url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`stdext_${randomBytes(4).toString('hex')}`);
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

    await page.addInitScript((doc) => {
      window.__GL_STANDARD_EXTENDED_DOCUMENT__ = doc;
    }, fixture);

    await page.goto(`${api.url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await expect(card(page, CAR_ID)).toBeVisible({timeout: 30_000});

    await card(page, CAR_ID).getByRole('button', {name: 'Details', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: /Details/i});
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/Reference package/i);
    await expect(dialog.locator('.perf-snapshot-published-ref')).toBeVisible();
    await expect(dialog.locator('.perf-snapshot-published-ref')).toContainText(/Published gold-max reference/i);
    await expect(dialog.locator('[data-metric="published_maximum_air_speed"]')).toBeVisible();
    await capture(dialog, 'synth-details-desktop');

    await dialog.getByRole('button', {name: 'Correct values…'}).click();
    const panel = dialog.getByLabel('Correct values');
    await expect(panel.locator('[data-metric="maximum_air_speed"]').getByRole('button', {name: /Use A9Garage/})).toBeEnabled();
    await expect(panel.locator('[data-metric="maximum_air_speed"]').getByRole('button', {name: /Use ASEC/})).toBeEnabled();
    await capture(dialog, 'synth-correct-desktop');

    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'synth-correct-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    await panel.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog.getByRole('button', {name: 'Correct values…'})).toBeVisible();
    await dialog.locator('footer').getByRole('button', {name: 'Close'}).click();

    // Compare: Configured vs Published gold-max reference basis
    await page.goto(`${api.url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    await card(page, CAR_ID).getByRole('button', {name: 'Compare'}).click();
    await card(page, CAR_ID_B).getByRole('button', {name: 'Compare'}).click();
    await page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name: 'Compare', exact: true}).click();
    await expect(page.getByRole('group', {name: 'Compare view'})).toBeVisible();
    await page.getByRole('button', {name: 'Speed & Nitro', exact: true}).click();
    await expect(page.getByRole('group', {name: 'Comparison basis'})).toBeVisible();
    await page.getByRole('button', {name: 'Published gold-max reference'}).click();
    await expect(page.locator('[data-comparison-basis="published_gold_max_reference"]').first()).toBeVisible();
    await capture(page.locator('.perf-compare-panels'), 'synth-compare-published-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(page.locator('.perf-compare-panels'), 'synth-compare-published-mobile');

    expect(pageErrors, pageErrors.join('\n')).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.stop?.().catch(() => {});
  }
});
