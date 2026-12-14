/**
 * PR #90 — published endpoint ranks on Collection (disposable).
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

const SCREENSHOTS = process.env.GL_PR90_SCREENSHOTS || 'tmp/pr90-visual';
const MOSLER = 'mosler-super-gt';
const FERRARI = 'ferrari-12-cilindri';
const CLK = 'mercedes-benz-clk-gtr';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function zeros() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {
    stage: 0, common: 0, rare: 0, epic: 0,
  }]));
}

function packageParts(stage, common, rare, epic) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {stage, common, rare, epic}]));
}

function moslerRef() {
  const stock = {
    rank: 3944,
    top_speed_mph: 305.09,
    acceleration: 78.4,
    handling: 39.41,
    nitro: 27.64,
  };
  return {
    car_id: MOSLER,
    max_stars: 3,
    stock_stats: stock,
    max_stats: {rank: 5169, top_speed_mph: 360, acceleration: 85, handling: 49.79, nitro: 44.54},
    upgrade_costs_complete: false,
    raw: {
      car_id: MOSLER,
      max_stars: 3,
      stock_stats: stock,
      max_stats: {rank: 5169, top_speed_mph: 360, acceleration: 85, handling: 49.79, nitro: 44.54},
      upgrade_costs: null,
      upgrade_costs_complete: false,
      calculation_blocked: true,
      conflicts: [],
      star_profiles: {},
    },
  };
}

function ferrariRef() {
  const stock = {
    rank: 2265,
    top_speed_mph: 211.27,
    acceleration: 73.9,
    handling: null,
    nitro: null,
  };
  return {
    car_id: FERRARI,
    max_stars: 5,
    stock_stats: {
      rank: 2265,
      top_speed_mph: 211.27,
      acceleration: 73.9,
      handling: 50,
      nitro: 40,
    },
    max_stats: {rank: 4294},
    upgrade_costs_complete: false,
    raw: {
      car_id: FERRARI,
      max_stars: 5,
      stock_stats: {
        rank: 2265,
        top_speed_mph: 211.27,
        acceleration: 73.9,
        handling: 50,
        nitro: 40,
      },
      max_stats: {rank: 4294},
      calculation_blocked: true,
      upgrade_costs_complete: false,
      conflicts: [
        {
          path: 'stock_stats.handling',
          alternatives: [
            {source: 'asec:live', value: 50},
            {source: 'a9garage:details', value: 48},
          ],
        },
        {
          path: 'stock_stats.nitro',
          alternatives: [
            {source: 'asec:live', value: 40},
            {source: 'a9garage:details', value: 38},
          ],
        },
      ],
      star_profiles: {},
    },
  };
}

function clkRef() {
  const gold = {
    rank: 3575,
    top_speed_mph: 206.73,
    acceleration: 78.92,
    handling: 70.49,
    nitro: 57.24,
  };
  const profile = {
    stage: 12,
    common: Object.fromEntries(METRICS.map((m) => [m, 9])),
    rare: Object.fromEntries(METRICS.map((m) => [m, 4])),
    epic: Object.fromEntries(METRICS.map((m) => [m, 2])),
    stats: gold,
  };
  return {
    car_id: CLK,
    max_stars: 5,
    stock_stats: {rank: 2080, top_speed_mph: 180, acceleration: 60, handling: 42.53, nitro: 32.25},
    max_stats: gold,
    upgrade_costs_complete: false,
    star_profiles: {5: profile},
    raw: {
      car_id: CLK,
      max_stars: 5,
      stock_stats: {rank: 2080, top_speed_mph: 180, acceleration: 60, handling: 42.53, nitro: 32.25},
      max_stats: gold,
      star_profiles: {5: profile},
      calculation_blocked: true,
      upgrade_costs_complete: false,
      conflicts: [],
    },
  };
}

function seedGarage() {
  const catalog = {
    [MOSLER]: moslerRef(),
    [FERRARI]: ferrariRef(),
    [CLK]: clkRef(),
  };
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: MOSLER, car: 'Mosler Super GT', locked: false, star: 3, upgStar: 0, evo: false, oc: false, performance_source: 'calculated'},
      {carId: FERRARI, car: 'Ferrari 12 Cilindri', locked: false, star: 1, upgStar: 0, evo: false, oc: false, performance_source: 'calculated'},
      {carId: CLK, car: 'Mercedes-Benz CLK GTR', locked: false, star: 5, upgStar: 5, evo: false, oc: false, performance_source: 'calculated'},
    ],
  });
  const mosler = state.cars.find((c) => c.raw.carId === MOSLER);
  mosler.parts = zeros();
  mosler.maxStars = 3;
  const ferrari = state.cars.find((c) => c.raw.carId === FERRARI);
  ferrari.parts = zeros();
  ferrari.maxStars = 5;
  const clk = state.cars.find((c) => c.raw.carId === CLK);
  clk.parts = packageParts(12, 9, 4, 2);
  clk.maxStars = 5;
  state.catalog = catalog;
  return state;
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Mosler / 12 Cilindri / CLK published endpoint ranks', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr90-visual',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `d90_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const fixture = seedGarage();

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(password);
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);

    const putStatus = await page.evaluate(async ({apiBase, state}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: 0, state}),
      });
      return put.status;
    }, {apiBase: api.base, state: fixture});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(card(page, MOSLER)).toBeVisible({timeout: 20_000});

    await expect(card(page, MOSLER)).toContainText(/3,?944/);
    await capture(card(page, MOSLER), '01-desktop-mosler-stock-3944');

    await expect(card(page, FERRARI)).toContainText(/2,?265/);
    await capture(card(page, FERRARI), '02-desktop-12cilindri-stock-2265');

    await expect(card(page, CLK)).toContainText(/3,?575/);
    await capture(card(page, CLK), '03-desktop-clk-gold-max-3575');

    await page.setViewportSize({width: 390, height: 844});
    await capture(card(page, MOSLER), '04-mobile-mosler-stock-3944');
    await capture(card(page, CLK), '05-mobile-clk-gold-max-3575');

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
