/**
 * PR #89 — EVO gold-max confirm without schedule (disposable).
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

const SCREENSHOTS = process.env.GL_PR89_SCREENSHOTS || 'tmp/pr89-visual';
const LYKAN = 'w-motors-lykan-hypersport';
const C11 = 'mercedes-benz-c11';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function costRows(maxStars, stage, common, rare, epic, credits) {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= stage; slot += 1) rows.push({metric, kind: 'stage', slot, required_stars: maxStars, credits});
    for (let slot = 1; slot <= common; slot += 1) rows.push({metric, kind: 'common', slot, required_stars: maxStars, credits: credits + 1});
    for (let slot = 1; slot <= rare; slot += 1) rows.push({metric, kind: 'rare', slot, required_stars: maxStars, credits: credits + 2});
    for (let slot = 1; slot <= epic; slot += 1) rows.push({metric, kind: 'epic', slot, required_stars: maxStars, credits: credits + 3});
  }
  return rows;
}

function conflictRef(carId, maxStars, stage, common, rare, epic, rank) {
  const profile = {
    stage,
    common: Object.fromEntries(METRICS.map((m) => [m, common])),
    rare: Object.fromEntries(METRICS.map((m) => [m, rare])),
    epic: Object.fromEntries(METRICS.map((m) => [m, epic])),
    stats: {rank, top_speed_mph: 200, acceleration: 70, handling: 60, nitro: 50},
  };
  return {
    car_id: carId,
    max_stars: maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: false,
    star_profiles: {[maxStars]: profile},
    raw: {
      max_stars: maxStars,
      max_stats: profile.stats,
      upgrade_costs: null,
      upgrade_costs_complete: false,
      calculation_blocked: false,
      star_profiles: {[maxStars]: profile},
      conflicts: [{
        path: 'upgrade_costs',
        alternatives: [
          {source: 'asec:live', value: costRows(maxStars, stage, common, rare, epic, 1000)},
          {source: 'a9garage:details', value: costRows(maxStars, stage, common, rare, epic, 2500)},
        ],
      }],
    },
  };
}

function scheduleRef(carId, maxStars, stage, common, rare, epic, rank) {
  const profile = {
    stage,
    common: Object.fromEntries(METRICS.map((m) => [m, common])),
    rare: Object.fromEntries(METRICS.map((m) => [m, rare])),
    epic: Object.fromEntries(METRICS.map((m) => [m, epic])),
    stats: {rank, top_speed_mph: 200, acceleration: 70, handling: 60, nitro: 50},
  };
  const cost = costRows(maxStars, stage, common, rare, epic, 1000);
  return {
    car_id: carId,
    max_stars: maxStars,
    max_stats: profile.stats,
    upgrade_costs_complete: true,
    upgrade_costs: cost,
    star_profiles: {[maxStars]: profile},
    raw: {
      max_stars: maxStars,
      max_stats: profile.stats,
      upgrade_costs: cost,
      upgrade_costs_complete: true,
      star_profiles: {[maxStars]: profile},
      conflicts: [],
    },
  };
}

function seedGarage() {
  const catalog = {
    [LYKAN]: conflictRef(LYKAN, 5, 12, 7, 5, 3, 4083),
    [C11]: scheduleRef(C11, 6, 13, 7, 5, 4, 4506),
  };
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: LYKAN, car: 'W Motors Lykan Hypersport', locked: false, star: 5, upgStar: 5, evo: true, oc: false, performance_source: 'calculated'},
      {carId: C11, car: 'Mercedes-Benz C11', locked: false, star: 6, upgStar: 6, evo: false, oc: false, performance_source: 'calculated'},
    ],
  });
  for (const car of state.cars) {
    car.parts = {};
    car.maxStars = catalog[car.raw.carId].max_stars;
  }
  state.catalog = catalog;
  return state;
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Lykan EVO confirm opens; C11 stays unconfirmed', async ({page}) => {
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
      root: process.cwd(),
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: join(process.cwd(), 'node_modules/.vite-pr89-visual'),
      server: {
        host: '127.0.0.1',
        port,
        strictPort: true,
        hmr: false,
        fs: {strict: false, allow: [process.cwd(), '/Users/tom/garageledger-rc']},
      },
    });
    await vite.listen();

    const username = `d89_${randomBytes(4).toString('hex')}`;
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
    await expect(card(page, LYKAN)).toBeVisible({timeout: 20_000});

    await card(page, LYKAN).getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.locator('dialog.custom-build');
    await expect(dialog).toBeVisible();

    const evoRadio = dialog.locator('input[name="evo-active-mode"][value="evo"]');
    await evoRadio.click();
    await expect(dialog.locator('[aria-label="Confirm actual EVO Tuned"]')).toBeVisible();
    await capture(dialog, '01-desktop-lykan-confirm-gate');

    await dialog.getByRole('button', {name: 'Confirm actual EVO Tuned and apply gold-max'}).click();
    await expect(dialog.locator('[aria-label="Confirm actual EVO Tuned"]')).toHaveCount(0);
    await expect(dialog.locator('[aria-label="EVO components"]')).toBeVisible();
    await capture(dialog, '02-desktop-lykan-after-confirm');

    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, '03-mobile-lykan-after-confirm');
    await page.setViewportSize({width: 1440, height: 1000});

    const cancel = dialog.getByRole('button', {name: 'Cancel', exact: true});
    if (await cancel.count()) {
      await cancel.click();
      await expect(dialog).toBeHidden({timeout: 10_000});
    } else {
      await page.keyboard.press('Escape');
    }

    await card(page, C11).getByRole('button', {name: 'Edit', exact: true}).click();
    const c11Dialog = page.locator('dialog.custom-build');
    await expect(c11Dialog).toBeVisible();
    await expect(c11Dialog.locator('[aria-label="Confirm actual EVO Tuned"]')).toHaveCount(0);
    const evoInputs = c11Dialog.locator('input[name="evo-active-mode"][value="evo"]');
    if (await evoInputs.count()) {
      await expect(evoInputs).not.toBeChecked();
    }
    await capture(c11Dialog, '04-desktop-c11-unconfirmed');

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
