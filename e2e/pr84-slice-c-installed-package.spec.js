/**
 * PR #84 Slice C — Installed upgrade package UI (disposable).
 * Stock · owned-star packages · Custom; confirm fill; no silent migration.
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {join} from 'node:path';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('../tests/fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));
const KIMERA = FIXTURE.catalog_reference.car_id || 'kimera-evo37';
const SCREENSHOTS = process.env.GL_PR84_SCREENSHOTS || '';

function seedGarage() {
  const ref = structuredClone(FIXTURE.catalog_reference);
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: KIMERA,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 4,
      evo: false,
      oc: false,
      manualRank: 3064,
      performance_source: 'calculated',
    }],
  });
  state.catalog = {[KIMERA]: ref};
  for (const car of state.cars) {
    car.maxStars = state.catalog[car.raw.carId]?.max_stars ?? null;
  }
  return state;
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Installed upgrade package Stock / N★ / Custom', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr84-slice-c',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `c84_${randomBytes(4).toString('hex')}`;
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
    await expect(card(page, KIMERA)).toBeVisible();

    await card(page, KIMERA).getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const packageSection = dialog.getByRole('region', {name: 'Installed upgrade package'});
    await expect(packageSection).toBeVisible();
    await expect(packageSection.getByRole('button', {name: 'Stock', exact: true})).toBeVisible();
    await expect(packageSection.getByRole('button', {name: '4★ package', exact: true})).toBeVisible();
    await expect(packageSection.getByRole('button', {name: '5★ package', exact: true})).toBeVisible();
    await expect(packageSection.getByRole('button', {name: 'Custom', exact: true})).toBeVisible();
    await expect(packageSection.getByRole('button', {name: '6★ package'})).toHaveCount(0);

    await capture(packageSection, '01-installed-package-section');

    await packageSection.getByRole('button', {name: '4★ package', exact: true}).click();
    const fill = dialog.getByRole('group', {name: 'Confirm package fill'});
    await expect(fill).toBeVisible();
    await expect(fill).toContainText('Fill draft part counts from the compatible 4★ package');
    await capture(dialog, '02-package-fill-confirm');

    await fill.getByRole('button', {name: 'Keep current draft parts'}).click();
    await expect(fill).toHaveCount(0);

    await packageSection.getByRole('button', {name: 'Custom', exact: true}).click();
    await expect(packageSection.getByRole('button', {name: 'Custom', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('footer').getByRole('button', {name: 'Save changes', exact: true})).toBeEnabled();

    await packageSection.getByRole('button', {name: 'Stock', exact: true}).click();
    await expect(dialog.getByRole('group', {name: 'Confirm package fill'})).toBeVisible();
    await dialog.getByRole('button', {name: 'Fill compatible counts'}).click();
    await expect(packageSection.getByRole('button', {name: 'Stock', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await capture(packageSection, '03-stock-selected');

    await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
