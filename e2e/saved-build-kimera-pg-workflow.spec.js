/**
 * PR #58 mandatory browser acceptance (disposable only):
 * Save configuration without attestation → Save to PostgreSQL → reload →
 * Collection cards/table → Compare → Investment remaining.
 *
 * Uses the real Kimera catalog fixture. Never touches tw5126 / 5545 / 5544.
 * Skipped without GL_DB_PASSWORD + GL_DB_PORT=5556.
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
const BASELINE = 'accept-baseline';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function seedGarage() {
  const ref = structuredClone(FIXTURE.catalog_reference);
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {
        carId: KIMERA,
        car: 'Kimera EVO37',
        locked: false,
        star: 5,
        upgStar: 5,
        evo: false,
        oc: false,
        manualRank: 3064,
        // Explicit editor preference so Save is not blocked by the first-open chooser.
        performance_source: 'calculated',
      },
      {
        carId: BASELINE,
        car: 'Acceptance Baseline',
        locked: false,
        star: 1,
        upgStar: 1,
        manualRank: 1000,
        performance_source: 'calculated',
      },
    ],
  });
  state.catalog = {
    [KIMERA]: ref,
    [BASELINE]: {
      car_id: BASELINE,
      class: 'D',
      release_id: 'asec:accept',
      max_stars: 1,
      stock_stats: {rank: 900, top_speed_mph: 100, acceleration: 40, handling: 40, nitro: 20},
      no_eip_stats: {rank: 1000, top_speed_mph: 110, acceleration: 45, handling: 45, nitro: 25},
      max_stats: {rank: 1000, top_speed_mph: 110, acceleration: 45, handling: 45, nitro: 25},
      raw: {
        upgrade_costs_complete: true,
        upgrade_costs: METRICS.flatMap((metric) => [
          {metric, kind: 'stage', slot: 1, required_stars: 1, credits: 1000},
        ]),
        star_profiles: {
          1: {
            stats: {rank: 1000, top_speed_mph: 110, acceleration: 45, handling: 45, nitro: 25},
            epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
          },
        },
      },
    },
  };
  for (const car of state.cars) {
    car.maxStars = state.catalog[car.raw.carId]?.max_stars ?? null;
    // Stale tracker so Auto cannot lean on import for current performance.
    if (car.raw.carId === KIMERA) {
      car.displayCapture = {
        revision: 0,
        captured_at: '2026-12-09T11:09:09.234Z',
        parsed: {
          speed_unit: 'mph',
          metrics: {
            top_speed: {stock: 180, displayed: 184.7, additional: 185, ambiguous: false, extras: []},
            acceleration: {stock: 78, displayed: 80.73, additional: 81, ambiguous: false, extras: []},
            handling: {stock: 76, displayed: 77.81, additional: 78, ambiguous: false, extras: []},
            nitro: {stock: 54, displayed: 56.79, additional: 57, ambiguous: false, extras: []},
          },
          field_issues: {},
        },
      };
    }
  }
  return state;
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function openEditor(page, id) {
  await card(page, id).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

function editor(dialog) {
  const eip = (attribute) => dialog.locator(`li[data-attribute="${attribute}"]`);
  return {
    chip: (name) => dialog.getByRole('group', {name: 'Installed package options'}).getByRole('button', {name, exact: true}),
    eip,
    installedMax: (attribute) => eip(attribute).locator('.cb-installed-max'),
    save: dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}),
    cancel: dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}),
    confirm: dialog.getByRole('group', {name: 'Confirm save'}),
  };
}

async function confirmSaveWithoutAttestation(ui) {
  await ui.save.click();
  await expect(ui.confirm).toBeVisible();
  await expect(ui.confirm).toContainText('In-game observation attestation is not part of ordinary save');
  await expect(ui.confirm).toContainText('Save changes for a durable');
  await expect(ui.confirm.getByRole('checkbox', {name: /freshly observed in-game/})).toHaveCount(0);
  await ui.confirm.getByRole('button', {name: 'Confirm apply'}).click();
  await expect(ui.confirm).toHaveCount(0);
}

async function saveToPostgres(page) {
  await page.goto(page.url().replace(/\/app.*/, '/app/settings'), {waitUntil: 'domcontentloaded'});
  await page.getByRole('button', {name: 'Connect / inspect'}).click();
  const save = page.getByRole('button', {name: 'Save to PostgreSQL'});
  await expect(save).toBeEnabled();
  page.once('dialog', (d) => d.accept());
  await save.click();
  await expect(page.locator('.save-chip')).toHaveText('Saved');
}

async function reloadFromPostgres(page, url) {
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
  await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
  await expect(card(page, KIMERA)).toBeVisible();
}

async function assertCollectionKimera(page, {
  rank,
  speed,
  acceleration,
  handling,
  nitro,
  nitroEstimated = false,
  accelerationEstimated = false,
}) {
  const kimera = card(page, KIMERA);
  // Canonical Rank field only — no redundant "Rank N · Calculated" badge.
  await expect(kimera.locator('[data-stat="rank"] b')).toHaveText(rank.toLocaleString('en-US'));
  await expect(kimera.locator('[data-stat="rank"]')).toContainText(/Calculated/i);
  await expect(kimera.locator('[data-stat="top_speed_mph"] b')).toHaveText(new RegExp(`^${speed}(\\s*mph)?$`));
  await expect(kimera.locator('[data-stat="acceleration"] b')).toHaveText(String(acceleration));
  if (accelerationEstimated) {
    await expect(kimera.locator('[data-stat="acceleration"]')).toContainText('Estimated');
  }
  await expect(kimera.locator('[data-stat="handling"] b')).toHaveText(String(handling));
  await expect(kimera.locator('[data-stat="nitro"] b')).toHaveText(String(nitro));
  if (nitroEstimated) {
    await expect(kimera.locator('[data-stat="nitro"]')).toContainText('Estimated');
  }

  await page.getByRole('button', {name: 'Table', exact: true}).click();
  const row = page.locator('table.collection-table tbody tr').filter({hasText: 'Kimera EVO37'});
  await expect(row).toContainText(String(rank));
  await expect(row).toContainText(String(acceleration));
  await expect(row).toContainText(String(nitro));
  await page.getByRole('button', {name: 'Comfortable cards', exact: true}).click();
}

async function assertCompareKimera(page, {rank, acceleration, nitro, nitroEstimated = false}) {
  await card(page, KIMERA).getByRole('button', {name: 'Compare', exact: true}).click();
  await card(page, BASELINE).getByRole('button', {name: 'Compare', exact: true}).click();
  await page.getByRole('button', {name: /Compare selected/}).click();
  await expect(page.getByRole('heading', {name: 'Compare', level: 1})).toBeVisible();
  await page.getByLabel('Compare mode').selectOption('calculated_vs_calculated');
  const compareCard = page.locator(`.compare-cards article[data-car-id="${KIMERA}"]`);
  await expect(compareCard).toBeVisible();
  await expect(compareCard.locator('[data-stat="rank"] b')).toHaveText(String(rank).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  await expect(compareCard.locator('[data-stat="acceleration"] b')).toHaveText(String(acceleration));
  await expect(compareCard.locator('[data-stat="nitro"] b')).toHaveText(String(nitro));
  if (nitroEstimated) {
    await expect(compareCard.locator('[data-stat="nitro"]')).toContainText('Estimated');
  }
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
  await expect(card(page, KIMERA)).toBeVisible();
}

async function assertInvestmentRemaining(page, creditsExact) {
  const label = `${creditsExact.toLocaleString('en-US')} credits`;
  await page.getByRole('button', {name: 'Investment', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Investment', level: 1})).toBeVisible();
  await expect(page.getByText('Exact remaining · reference', {exact: false})).toBeVisible();
  await expect(page.locator('.invest-stat').filter({hasText: 'Exact remaining'}).getByLabel(label)).toBeVisible();
  await page.getByRole('button', {name: 'By car', exact: true}).click();
  const row = page.locator('table.invest-table tbody tr').filter({hasText: 'Kimera EVO37'});
  await expect(row.getByLabel(label).last()).toBeVisible();
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
}

async function assertHomeAndAnalyticsShell(page, url, pageErrors) {
  await page.goto(`${url}/app`, {waitUntil: 'domcontentloaded'});
  await expect(page.getByRole('heading', {name: 'Your garage. Your next move.'})).toBeVisible();
  await expect(page.locator('[data-route-error]')).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Open My Garage'})).toBeVisible();
  await page.getByRole('button', {name: 'Analytics', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Analytics', level: 1})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Garage progression'})).toBeVisible();
  await expect(page.locator('[data-route-error]')).toHaveCount(0);
  const diagnostics = page.locator('details.overview-diagnostics');
  if (await diagnostics.count()) {
    await diagnostics.locator('summary').click();
    await expect(page.getByText('Performance data', {exact: false})).toBeVisible();
  }
  expect(pageErrors, `uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Kimera save → PostgreSQL → reload → Collection/Compare/Investment', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error?.message || error)));
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr59-kimera',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `kim_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const fixture = seedGarage();

    await test.step('Create disposable owner and seed Kimera catalog garage', async () => {
      await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
      await page.getByLabel('Username', {exact: true}).fill(username);
      await page.getByLabel('Password', {exact: true}).fill(password);
      await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
      await page.getByRole('button', {name: 'Create owner account'}).click();
      await expect(page).toHaveURL(`${url}/app`);
      const status = await page.evaluate(async ({apiBase, state}) => {
        const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
        const put = await fetch(`${apiBase}/workspace`, {
          method: 'PUT',
          credentials: 'include',
          headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
          body: JSON.stringify({revision: 0, state}),
        });
        return put.status;
      }, {apiBase: api.base, state: fixture});
      expect(status).toBe(200);
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(card(page, KIMERA)).toBeVisible();
    });

    await test.step('Save Kimera 2/0/2/1 without observation attestation', async () => {
      const dialog = await openEditor(page, KIMERA);
      const ui = editor(dialog);
      await ui.chip('Maxed with custom EIPs').click();
      await dialog.getByLabel('Top speed EIP count').fill('2');
      await dialog.getByLabel('Acceleration EIP count').fill('0');
      await dialog.getByLabel('Handling EIP count').fill('2');
      await dialog.getByLabel('Nitro EIP count').fill('1');
      await expect(ui.installedMax('top_speed')).toHaveText('2/2');
      await expect(ui.installedMax('acceleration')).toHaveText('0/2');
      await expect(ui.installedMax('handling')).toHaveText('2/2');
      await expect(ui.installedMax('nitro')).toHaveText('1/2');
      await confirmSaveWithoutAttestation(ui);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('Persist to PostgreSQL and hydrate a clean browser', async () => {
      await saveToPostgres(page);
      const remote = await page.evaluate(async (apiBase) => (
        await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
      ), api.base);
      const car = remote.state.cars.find((item) => item.raw.carId === KIMERA);
      expect(car.raw.manualRank).toBe(3064);
      expect({
        ts: car.parts.top_speed.epic,
        acc: car.parts.acceleration.epic,
        han: car.parts.handling.epic,
        nit: car.parts.nitro.epic,
      }).toEqual({ts: 2, acc: 0, han: 2, nit: 1});
      await reloadFromPostgres(page, url);
    });

    await test.step('Collection cards/table resolve 3064 / 56.41 Estimated', async () => {
      await assertCollectionKimera(page, {
        rank: 3064,
        speed: '185',
        acceleration: '80.18',
        handling: '78.18',
        nitro: '56.41',
        nitroEstimated: true,
      });
    });

    await test.step('Compare calculated side matches Collection', async () => {
      await assertCompareKimera(page, {
        rank: 3064,
        acceleration: '80.18',
        nitro: '56.41',
        nitroEstimated: true,
      });
    });

    await test.step('Investment remaining credits are 540,000', async () => {
      await assertInvestmentRemaining(page, 540_000);
    });

    await test.step('Authenticated Home (/app) and Analytics stay mounted after saved-build reload', async () => {
      await assertHomeAndAnalyticsShell(page, url, pageErrors);
    });

    await test.step('Add one acceleration EIP, persist, reload → 3081 / 80.58 Estimated / 360,000', async () => {
      const dialog = await openEditor(page, KIMERA);
      const ui = editor(dialog);
      await dialog.getByLabel('Acceleration EIP count').fill('1');
      await expect(ui.installedMax('acceleration')).toHaveText('1/2');
      await confirmSaveWithoutAttestation(ui);
      await saveToPostgres(page);
      const remote = await page.evaluate(async (apiBase) => (
        await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
      ), api.base);
      const car = remote.state.cars.find((item) => item.raw.carId === KIMERA);
      expect(car.raw.manualRank).toBe(3064);
      expect(car.parts.acceleration.epic).toBe(1);
      await reloadFromPostgres(page, url);
      await assertCollectionKimera(page, {
        rank: 3081,
        speed: '185',
        acceleration: '80.58',
        handling: '78.18',
        nitro: '56.41',
        nitroEstimated: true,
        accelerationEstimated: true,
      });
      await assertCompareKimera(page, {
        rank: 3081,
        acceleration: '80.58',
        nitro: '56.41',
        nitroEstimated: true,
      });
      await assertInvestmentRemaining(page, 360_000);
      await assertHomeAndAnalyticsShell(page, url, pageErrors);
    });
  } finally {
    await vite?.close();
    await api?.stop();
    await db.drop();
  }
});
