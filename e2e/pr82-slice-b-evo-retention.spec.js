/**
 * PR #82 Slice B — EVO confirmation footer tone + provider labels + durable retention.
 * Disposable only; uses activated public EVO 42/43 via unshadow. Never touches tw5126.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {createServer} from 'vite';
import {join} from 'node:path';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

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

function fourStarGarage() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: CAR,
      car: DISPLAY,
      locked: false,
      star: 4,
      upgStar: 4,
      evo: false,
      manualRank: 3048,
      class: 'B',
      performance_source: 'calculated',
    }],
  });
  state.catalog = {[CAR]: shelbyFourStarReference()};
  const car = state.cars.find((row) => row.raw.carId === CAR);
  car.class = 'B';
  car.maxStars = 4;
  car.parts = {};
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO ${table}__pr82b_shadow`);
  }
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: EVO confirm success tone, ASEC/A9 labels, reload retains config', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);
  page.setDefaultTimeout(25_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  try {
    await unshadowPublicCatalog(db.pool);
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr82-slice-b',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `b82_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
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
    }, {apiBase: api.base, state: fourStarGarage()});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    const card = page.locator(`article.vehicle-card[data-car-id="${CAR}"]`);
    await expect(card).toBeVisible();
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Calculated/i}).click();
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i}).click();

    const footerOk = dialog.locator('footer [data-footer-tone="success"]');
    await expect(footerOk).toBeVisible();
    await expect(footerOk).toHaveClass(/config-ok/);
    await expect(footerOk).toContainText(/Actual EVO Tuned confirmed/i);
    await expect(dialog.locator('footer .config-error')).toHaveCount(0);

    const pref = dialog.getByRole('radiogroup', {name: 'Workspace catalog preference'});
    await expect(pref.getByText('Prefer ASEC catalog', {exact: true})).toBeVisible();
    await expect(pref.getByText('Prefer A9Garage catalog', {exact: true})).toBeVisible();
    await expect(pref.getByText(/primary catalog/i)).toHaveCount(0);
    await expect(pref.getByText(/secondary catalog/i)).toHaveCount(0);

    await dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/}).click();
    await dialog.getByRole('button', {name: /Set all EVO components to stock/i}).click();
    await dialog.getByLabel('Engine equipped').selectOption('engine_overload');
    await expect(dialog).toContainText(/Owned \(equipped\)/);

    await dialog.locator('footer').getByRole('button', {name: 'Save configuration', exact: true}).click();
    await dialog.getByRole('button', {name: 'Confirm save', exact: true}).click();
    await expect(dialog).toHaveCount(0);

    await page.goto(`${url}/app/settings`, {waitUntil: 'domcontentloaded'});
    await page.getByRole('button', {name: 'Connect / inspect'}).click();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', {name: 'Save to PostgreSQL'}).click();
    await expect(page.locator('.save-chip')).toHaveText('Saved', {timeout: 30_000});

    const remote = await page.evaluate(async (apiBase) => (
      await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
    ), api.base);
    const saved = remote.state.cars.find((row) => row.raw.carId === CAR);
    expect(saved.evo_configuration?.active_mode || saved.evo_configuration?.unlock).toBeTruthy();
    const evo = saved.evo_configuration;
    expect(evo.unlock === 'unlocked' || evo.active_mode === 'evo' || evo?.ownership).toBeTruthy();

    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const again = page.getByRole('dialog');
    await expect(again.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'})).toBeChecked();
    await expect(again.getByLabel('Engine equipped')).toHaveValue(/overload/i);
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.stop?.().catch(() => {});
  }
});
