/**
 * Manual EVO gold-max deltas without complete equipped components.
 * Disposable account only. Uses activated public pointers 42/43. Never touches tw5126.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setReferenceSelection,
} from '../src/evo-configuration.js';

const CAR = 'ford-shelby-gt350r';
const DISPLAY = 'Ford Shelby GT350R';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function shelbyFourStarReference() {
  return {
    car_id: CAR,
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
          common: {top_speed: 4, acceleration: 4, handling: 4, nitro: 4},
          rare: {top_speed: 4, acceleration: 4, handling: 4, nitro: 4},
          epic: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
          stats: {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

function incompleteManualGarage() {
  let evo = createEvoConfiguration({carId: CAR, catalogCapability: true, historicalRawEvo: true, unlock: 'unlocked'});
  evo = setActiveMode(evo, 'evo');
  evo = setReferenceSelection(evo, {
    provider: 'asec',
    mode: 'asec_only',
    car_id: CAR,
    version: null,
    release_id: '42',
  });
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: CAR,
      car: DISPLAY,
      locked: false,
      star: 4,
      upgStar: 4,
      evo: true,
      class: 'B',
    }],
  });
  state.catalog = {[CAR]: shelbyFourStarReference()};
  const car = state.cars.find((row) => row.raw.carId === CAR);
  car.class = 'B';
  car.maxStars = 4;
  car.parts = {
    top_speed: {stage: 4, common: 4, rare: 4, epic: 1},
    acceleration: {stage: 4, common: 4, rare: 4, epic: 1},
    handling: {stage: 4, common: 4, rare: 4, epic: 1},
    nitro: {stage: 4, common: 4, rare: 4, epic: 1},
  };
  car.evo_configuration = evo;
  car.raw.manual_performance = {
    rank: 3048,
    top_speed_mph: 186.9,
    acceleration: 76.56,
    handling: 65.97,
    nitro: 63.93,
    configuration_revision: car.revision,
  };
  car.raw.performance_source = 'manual';
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_manual_delta_shadow_${table}`);
  }
}

function nav(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name, exact: true}).click();
}

test('disposable: Manual incomplete EVO shows gold-max deltas on Collection/Compare/Custom Build', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(180_000);

  const db = await createIsolatedSchema();
  await unshadowPublicCatalog(db.pool);

  let api;
  let vite;
  const pageErrors = [];
  const routeErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('response', (response) => {
    if (response.status() >= 500) routeErrors.push(`${response.status()} ${response.url()}`);
  });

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
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-manual-delta',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `mdelta_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const garage = incompleteManualGarage();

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
    }, {apiBase: api.base, state: garage});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();

    const card = page.locator(`article.vehicle-card[data-car-id="${CAR}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator('[data-stat="rank"]')).toContainText(/3,?048/);
    await expect(card.locator('[data-stat="rank"] [data-delta-vs="gold-max"]')).toContainText('+500');
    await expect(card.locator('[data-stat="top_speed_mph"] [data-delta-vs="gold-max"]')).toContainText('+0.6');
    await expect(card.locator('[data-stat="acceleration"] [data-delta-vs="gold-max"]')).toContainText('+1.50');
    await expect(card.locator('[data-stat="handling"] [data-delta-vs="gold-max"]')).toContainText('+7.00');
    await expect(card.locator('[data-stat="nitro"] [data-delta-vs="gold-max"]')).toContainText('+11.00');
    await expect(card).toContainText(/Manual/i);
    await expect(card).toContainText(/component configuration not recorded/i);
    await expect(card).toContainText(/not EVO calculated/i);
    await expect(card).not.toContainText('Cast Iron');

    await card.getByRole('button', {name: 'Compare', exact: true}).click();
    await nav(page, 'Compare');
    const compare = page.locator(`[data-car-id="${CAR}"]`).first();
    await expect(compare).toContainText(/Manual performance vs original gold-max|Manual/i);
    await expect(page.locator('[data-evo-compare]')).toContainText(/\+500/);

    await nav(page, 'My Garage');
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Manual/i}).click();
    await expect(dialog.locator('[data-delta-vs="gold-max"]').filter({hasText: '+500'})).toBeVisible();
    await expect(dialog).toContainText(/not EVO calculated/i);
    await expect(dialog.locator('[data-evo-delta-note="gold-max"]')).toContainText(/component configuration not recorded/i);
    // Catalog option lists may mention Cast Iron; equipped selection must stay "not recorded".
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('');
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();

    await nav(page, 'Home');
    await nav(page, 'Analytics');
    await nav(page, 'Investment');
    await nav(page, 'My Garage');

    expect(pageErrors, `pageerrors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(routeErrors, `route-errors: ${routeErrors.join('; ')}`).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.cleanup?.().catch(() => {});
  }
});
