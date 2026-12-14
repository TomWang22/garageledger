/**
 * Assisted reconstruction: suggestions only; apply fills draft equipment;
 * Manual performance source stays Manual. Disposable + activated 42/43.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setReferenceSelection,
  setUnlock,
} from '../src/evo-configuration.js';

const CAR = 'ford-shelby-gt350r';
const DISPLAY = 'Ford Shelby GT350R';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const SCREENSHOTS = process.env.GL_PR76_SCREENSHOTS || '';

async function capture(page, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await page.screenshot({
    path: join(SCREENSHOTS, `${name}.png`),
    fullPage: true,
    animations: 'disabled',
  });
}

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

function garage() {
  let evo = createEvoConfiguration({carId: CAR, catalogCapability: true, historicalRawEvo: true});
  evo = setUnlock(evo, 'unlocked');
  evo = setActiveMode(evo, 'evo');
  evo = setReferenceSelection(evo, {
    provider: 'asec', mode: 'asec_only', car_id: CAR, release_id: '42',
  });
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: CAR, car: DISPLAY, locked: false, star: 4, upgStar: 4, evo: true, class: 'B'}],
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
    rank: 3048, top_speed_mph: 186.9, acceleration: 76.56, handling: 65.97, nitro: 63.93,
    configuration_revision: car.revision,
  };
  car.raw.performance_source = 'manual';
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_assist_shadow_${table}`);
  }
}

test('disposable: assisted reconstruction suggests 6 Shelby matches; apply keeps Manual', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);

  const db = await createIsolatedSchema();
  await unshadowPublicCatalog(db.pool);
  let api;
  let vite;
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  try {
    const probeApi = await startApi(db.schema, {GL_ALLOWED_ORIGINS: 'http://127.0.0.1'});
    const listed = await (await fetch(`${probeApi.base}/catalog/evo-reference`)).json();
    const byProvider = Object.fromEntries((listed.pointers || []).map((p) => [p.provider, String(p.release_id)]));
    if (!(listed.activated === true && byProvider['asec-evo'] === '42' && byProvider['a9garage-evo'] === '43')) {
      await probeApi.stop();
      test.skip(true, 'Requires activated public EVO pointers 42/43');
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
      cacheDir: 'node_modules/.vite-assist-recon',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`assist_${randomBytes(4).toString('hex')}`);
    await page.getByLabel('Password', {exact: true}).fill(randomBytes(20).toString('hex'));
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
    }, {apiBase: api.base, state: garage()});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    const card = page.locator(`article.vehicle-card[data-car-id="${CAR}"]`);
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Manual/i}).click();

    const assist = dialog.getByRole('region', {name: 'Assisted EVO reconstruction'});
    await expect(assist).toBeVisible();
    await assist.getByRole('button', {name: /Find matching equipment/i}).click();
    await expect(assist.locator('[data-provider="asec"]')).toContainText(/Multiple matching candidates/i, {timeout: 30_000});
    await expect(assist.locator('[data-provider="a9garage"]')).toContainText(/Multiple matching candidates/i);
    await expect(assist.locator('[data-provider="asec"] .cb-evo-assist-candidates > li')).toHaveCount(6, {timeout: 5_000});
    await expect(assist).toContainText(/Titanium/i);
    await expect(assist).toContainText(/Lightweight DT/i);
    await expect(assist).toContainText(/Heavyweight Reduction/i);

    await expect(assist.locator('[data-provider="asec"]')).toContainText(/exhaustive/i);
    await expect(assist.locator('[data-provider="asec"]')).toContainText(/light/i);
    await capture(page, '01-assist-six-candidates');

    // Stale rejection: switch performance source context invalidates suggestions.
    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Imported/i}).click();
    await expect(assist).toContainText(/stale/i);
    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Manual/i}).click();
    await assist.getByRole('button', {name: /Find matching equipment/i}).click();
    await expect(assist.locator('[data-provider="asec"]')).toContainText(/Multiple matching candidates/i, {timeout: 30_000});

    // Applying A9Garage suggestion while ASEC is selected must not auto-switch provider.
    await assist.locator('[data-provider="a9garage"]').getByRole('button', {name: /Confirm as actual installed equipment/i}).first().click();
    await expect(dialog).toContainText(/Select the A9Garage reference explicitly/i);
    await expect(dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/})).toBeChecked();

    await assist.locator('[data-provider="asec"]').getByRole('button', {name: /Confirm as actual installed equipment/i}).first().click();
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('engine_light');
    await expect(dialog).toContainText(/Owned \(equipped\)/);
    // Manual source remains selected; confirming actual equipment must not switch to Calculated.
    await expect(dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Manual/i})).toBeChecked();
    await expect(dialog.getByRole('region', {name: /Manual performance/i})).toContainText(/3,?048/);
    await expect(dialog).toContainText(/Performance source remains manual/i);
    await capture(page, '02-applied-manual-preserved');

    // Save → PostgreSQL → reload preserves accepted equipment; Manual source preserved.
    await dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}).click();
    await expect(dialog.getByRole('group', {name: 'Confirm save'})).toBeVisible();
    await dialog.getByRole('button', {name: 'Confirm apply', exact: true}).click();
    await expect(dialog).toBeHidden();

    await page.goto(`${url}/app/settings`, {waitUntil: 'domcontentloaded'});
    await page.getByRole('button', {name: 'Connect / inspect'}).click();
    const savePg = page.getByRole('button', {name: 'Save to PostgreSQL'});
    await expect(savePg).toBeEnabled({timeout: 15_000});
    page.once('dialog', (d) => d.accept());
    await savePg.click();
    await expect(page.locator('.save-chip')).toHaveText('Saved', {timeout: 30_000});

    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const again = page.getByRole('dialog');
    await expect(again.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Manual/i})).toBeChecked();
    await expect(again.getByLabel('Engine equipped')).toHaveValue('engine_light');
    await expect(again.getByRole('region', {name: /Manual performance/i})).toContainText(/3,?048/);
    await capture(page, '03-reload-equipment-manual');
    await again.getByRole('button', {name: 'Cancel', exact: true}).click();

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.cleanup?.().catch(() => {});
  }
});
