/**
 * PR #74 acceptance: real 4★ Shelby workflow against activated EVO releases 42/43.
 *
 * Disposable authenticated account only. Renames isolated-schema catalog shadows so
 * the API reads public activated pointers (asec-evo=42, a9garage-evo=43). Never
 * writes personal tw5126 state; never mutates pointers.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

const CAR = 'ford-shelby-gt350r';
const DISPLAY = 'Ford Shelby GT350R';
const SCREENSHOTS = process.env.GL_PR74_SCREENSHOTS || '';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

/** 4★ vehicle-correct catalog: gold-max at owned max stars (epic:1), not the 5★/8-EIP math fixture. */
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
      evo: true,
      manualRank: 3048,
      class: 'B',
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
  // Isolated migrations create empty catalog tables that would shadow public 42/43.
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_pr74_shadow_${table}`);
  }
}

async function capture(page, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await page.screenshot({
    path: join(SCREENSHOTS, `${name}.png`),
    fullPage: true,
    animations: 'disabled',
  });
}

function nav(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name, exact: true}).click();
}

test('PR74 disposable: 4★ Shelby Cast Iron vs activated releases 42/43', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);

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
    // Confirm activated pointers before UI work (read-only). CI DBs without 42/43 skip.
    const probeApi = await startApi(db.schema, {GL_ALLOWED_ORIGINS: 'http://127.0.0.1'});
    const listed = await (await fetch(`${probeApi.base}/catalog/evo-reference`)).json();
    const byProvider = Object.fromEntries((listed.pointers || []).map((p) => [p.provider, String(p.release_id)]));
    const activatedOk = listed.activated === true
      && byProvider['asec-evo'] === '42'
      && byProvider['a9garage-evo'] === '43';
    if (!activatedOk) {
      await probeApi.stop();
      test.skip(true, 'Requires activated public EVO pointers asec-evo=42 and a9garage-evo=43');
      return;
    }
    const shelbyRow = await (await fetch(`${probeApi.base}/catalog/evo-reference/${CAR}`)).json();
    expect(shelbyRow.status).toBe('ok');
    expect(shelbyRow.row?.bundles?.asec?.stock?.rank).toBe(2548);
    expect(shelbyRow.row?.releases?.asec?.release_id).toBe('42');
    expect(shelbyRow.row?.releases?.a9garage?.release_id).toBe('43');
    await probeApi.stop();

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr74-activated',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `pr74_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const garage = fourStarGarage();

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
    // Gate 1-ish for Shelby import: Auto shows historical import in canonical Rank (not a separate row).
    await expect(card.locator('[data-stat="rank"]')).toContainText(/3,?048/);
    await expect(card).toContainText(/Imported/i);
    await expect(card).not.toContainText('Imported rank');
    await capture(page, '01-collection-imported-rank');

    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Explicit actual EVO Tuned confirmation (never automatic from historical flag).
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await expect(dialog.getByRole('region', {name: 'Confirm actual EVO Tuned'})).toBeVisible();
    await capture(page, '02-editor-readiness-incomplete');

    // Performance source first.
    await dialog.getByRole('radiogroup', {name: /Performance source/i}).getByRole('radio', {name: /Calculated/i}).click();

    // Confirm actual EVO Tuned → gold-max package + unlock in one action.
    await dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i}).click();
    await expect(dialog.getByRole('region', {name: 'Gold-max complete'})).toBeVisible();

    // Both activated providers available; select ASEC explicitly.
    const providerGroup = dialog.getByRole('radiogroup', {name: 'EVO provider'});
    await expect(providerGroup.getByRole('radio', {name: /ASEC/})).toBeEnabled();
    await expect(providerGroup.getByRole('radio', {name: /A9Garage/})).toBeEnabled();
    await providerGroup.getByRole('radio', {name: /ASEC/}).click();

    // Gate 9: all-stock preset, then equip Cast Iron + Heavyweight DT (actual equip ⇒ owned).
    await dialog.getByRole('button', {name: /Set all EVO components to stock/i}).click();
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue(/stock/i);
    await dialog.getByLabel('Engine equipped').selectOption('engine_overload');
    await dialog.getByLabel('Transmission / drivetrain equipped').selectOption('drivetrain_overload1');
    await expect(dialog).toContainText(/Owned \(equipped\)/);

    // Gates 5–7: tuned 2698, Heavy, handling 51.97, +150, −7.00
    const comparison = dialog.getByRole('region', {name: 'Live EVO performance impact'});
    await expect(comparison).toContainText(/2,?698/);
    await expect(comparison).toContainText(/2,?548/);
    await expect(comparison).toContainText(/Heavy/i);
    await expect(comparison).toContainText(/51\.97/);
    await expect(comparison).toContainText(/\+150|150/);
    await expect(comparison).toContainText(/-7\.00|−7\.00|-7/);
    await capture(page, '03-editor-calculable-cast-iron');

    // Gate 11: save configuration → PostgreSQL → reload
    await dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}).click();
    await expect(dialog.getByRole('group', {name: 'Confirm save'})).toBeVisible();
    await expect(dialog.getByRole('group', {name: 'Confirm save'})).toContainText('EVO configuration');
    await dialog.getByRole('button', {name: 'Confirm apply', exact: true}).click();
    await expect(dialog).toBeHidden();

    // In-memory Collection should reflect tuned EVO before PG round-trip.
    const afterSave = page.locator(`article.vehicle-card[data-car-id="${CAR}"]`);
    await expect(afterSave).toContainText(/2,?698/, {timeout: 15_000});
    await expect(afterSave.locator('[data-evo-changes="gold-max"]')).toBeVisible();
    await expect(afterSave).toContainText(/EVO Tuned|Heavy|EVO calculated/i);
    await capture(page, '04-collection-evo-deltas-memory');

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

    const reloaded = page.locator(`article.vehicle-card[data-car-id="${CAR}"]`);
    await expect(reloaded).toContainText(/2,?698/);
    await expect(reloaded).toContainText(/EVO Tuned|Heavy/i);
    await expect(reloaded.locator('[data-evo-changes="gold-max"]')).toBeVisible();
    await expect(reloaded).toContainText(/\+150|150/);
    await expect(reloaded).toContainText(/-7|−7/);
    await expect(reloaded).not.toContainText('Imported rank');
    await capture(page, '05-collection-evo-deltas-reload');

    // Gate 8: Compare agrees
    await reloaded.getByRole('button', {name: 'Compare', exact: true}).click();
    await nav(page, 'Compare');
    await expect(page.locator(`tr[data-car-id="${CAR}"], [data-car-id="${CAR}"]`).first()).toContainText(/2,?698/);
    await capture(page, '06-compare-tuned');

    // Gate 10: reopen editor — confirmed gold-max + live tuned impact retained
    await nav(page, 'My Garage');
    await reloaded.getByRole('button', {name: 'Edit', exact: true}).click();
    const again = page.getByRole('dialog');
    await expect(again.getByRole('region', {name: 'Gold-max complete'})).toBeVisible();
    await expect(again.getByRole('region', {name: 'Live EVO performance impact'})).toContainText(/2,?698/);
    await again.getByRole('button', {name: 'Cancel', exact: true}).click();

    // Gate 12 smoke: Home / Investment / Analytics reachable
    for (const name of ['Home', 'Investment', 'Analytics']) {
      await nav(page, name);
      await expect(page.locator('main, #root').first()).toBeVisible();
    }
    await capture(page, '07-home-smoke');

    // Gate 13
    expect(pageErrors).toEqual([]);
    expect(routeErrors).toEqual([]);
  } finally {
    await vite?.close();
    await api?.stop?.();
    await db.drop?.();
  }
});
