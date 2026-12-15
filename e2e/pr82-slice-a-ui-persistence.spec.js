/**
 * PR #82 Slice A — disposable UI-path persistence.
 * Cancel discard · Apply to working garage · Save changes (durable) · reload · reopen.
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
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

function seedGarage() {
  const ref = structuredClone(FIXTURE.catalog_reference);
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: KIMERA,
      car: 'Kimera EVO37',
      locked: false,
      star: 5,
      upgStar: 5,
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

async function openEditor(page) {
  await card(page, KIMERA).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

function editor(dialog) {
  return {
    chip: (name) => dialog.getByRole('group', {name: 'Installed package options'}).getByRole('button', {name, exact: true}),
    installedMax: (attribute) => dialog.locator(`li[data-attribute="${attribute}"] .cb-installed-max`),
  };
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Cancel / Apply WC / Save changes durable / reload', async ({page}) => {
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
      cacheDir: 'node_modules/.vite-pr82-slice-a',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `a82_${randomBytes(4).toString('hex')}`;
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

    await test.step('Cancel discards draft EIP edit', async () => {
      const dialog = await openEditor(page);
      const ui = editor(dialog);
      await ui.chip('Maxed with custom EIPs').click();
      await dialog.getByLabel('Nitro EIP count').fill('1');
      await expect(ui.installedMax('nitro')).toHaveText('1/2');
      await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
      await expect(dialog).toHaveCount(0);
      const again = await openEditor(page);
      // Cancel left parts unknown, but historical upgStar still selects a package — calculator stays open.
      await expect(again.locator('[aria-label="Attribute calculator"]')).toBeVisible();
      await editor(again).chip('Maxed with custom EIPs').click();
      await expect(editor(again).installedMax('nitro')).toHaveText('0/2');
      await again.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    });

    await test.step('Apply to working garage only (survives nav)', async () => {
      const dialog = await openEditor(page);
      const ui = editor(dialog);
      await ui.chip('Maxed with custom EIPs').click();
      await dialog.getByLabel('Top speed EIP count').fill('2');
      await dialog.getByLabel('Acceleration EIP count').fill('0');
      await dialog.getByLabel('Handling EIP count').fill('2');
      await dialog.getByLabel('Nitro EIP count').fill('1');
      await dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}).click();
      const confirm = dialog.getByRole('group', {name: 'Confirm save'});
      await expect(confirm).toContainText('working garage only');
      await confirm.getByRole('button', {name: 'Confirm apply', exact: true}).click();
      await expect(dialog).toHaveCount(0);
      await page.getByRole('button', {name: 'Investment', exact: true}).click();
      await page.getByRole('button', {name: 'My Garage', exact: true}).click();
      const again = await openEditor(page);
      const ui2 = editor(again);
      await expect(ui2.installedMax('top_speed')).toHaveText('2/2');
      await expect(ui2.installedMax('nitro')).toHaveText('1/2');
      await again.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    });

    await test.step('Save changes durable → clear LS → reload keeps EIP', async () => {
      const dialog = await openEditor(page);
      const ui = editor(dialog);
      await dialog.getByLabel('Acceleration EIP count').fill('1');
      await expect(ui.installedMax('acceleration')).toHaveText('1/2');
      await dialog.locator('footer').getByRole('button', {name: 'Save changes', exact: true}).click();
      await expect(dialog.getByRole('group', {name: 'Confirm save'})).toContainText('PostgreSQL');
      await dialog.getByRole('button', {name: 'Confirm and save to PostgreSQL', exact: true}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 30_000});
      await expect(page.locator('.save-chip')).toHaveText('Saved', {timeout: 30_000});

      const remote = await page.evaluate(async (apiBase) => (
        await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
      ), api.base);
      const car = remote.state.cars.find((item) => item.raw.carId === KIMERA);
      expect(car.parts.acceleration.epic).toBe(1);
      expect(car.parts.nitro.epic).toBe(1);

      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
      const reopened = await openEditor(page);
      await expect(editor(reopened).installedMax('acceleration')).toHaveText('1/2');
      await expect(editor(reopened).installedMax('nitro')).toHaveText('1/2');
      await reopened.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    });

    await test.step('Manual performance source durable round-trip', async () => {
      const dialog = await openEditor(page);
      await dialog.getByRole('radio', {name: /Manual/i}).check();
      await dialog.getByLabel('Manual rank', {exact: true}).fill('3100');
      await dialog.getByLabel('Manual top_speed_mph', {exact: true}).fill('200');
      await dialog.getByLabel('Manual acceleration', {exact: true}).fill('80');
      await dialog.getByLabel('Manual handling', {exact: true}).fill('70');
      await dialog.getByLabel('Manual nitro', {exact: true}).fill('60');
      await dialog.locator('footer').getByRole('button', {name: 'Save changes', exact: true}).click();
      await dialog.getByRole('button', {name: 'Confirm and save to PostgreSQL', exact: true}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 30_000});
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(card(page, KIMERA).locator('[data-stat="rank"] b')).toHaveText('3,100');
      // Slice D may consolidate shared Manual provenance above the metric rows.
      await expect(card(page, KIMERA)).toContainText(/Manual/i);
    });
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.stop?.().catch(() => {});
  }
});
