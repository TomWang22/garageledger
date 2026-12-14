/**
 * Stage C: player-facing EVO editor + disposable authenticated PG workflow.
 *
 * Synthetic fixtures only. The 5★ / 8-EIP package is a disposable gold-max math
 * fixture — not the operator's real 4★ Shelby garage configuration.
 * Do not publish catalogs. Cross-workspace surfaces are covered by evo-stage-d.spec.js.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';
import {normalizeAsecEvoDocument, buildEvoReferenceDocument} from '../src/evo-reference.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {EVO_PRODUCT_GATE} from '../src/evo-product-gate.js';

const CAR = 'ford-shelby-gt350r';
const DISPLAY = 'Synthetic Shelby EVO fixture (5★ gold-max package — not operator 4★)';
const SCREENSHOTS = process.env.GL_EVO_EDITOR_SCREENSHOTS || '';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function nitroMode() {
  return {accelBoost: 390, topSpeedBoost: 13.1, time: 5.56};
}

function shelbyRaw() {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: {
        basic: 52.93,
        nitro: nitroMode(),
        explosive: {accelBoost: 2305, topSpeedBoost: 13.1, time: 2.78},
        perfect: {accelBoost: 1255, topSpeedBoost: 13.1, time: 3.71},
        shock: {accelBoost: 7305, topSpeedBoost: 13.1, time: 2.09},
      },
    },
    archetypes: [
      {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
      {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
      {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload', type: 'overload', name: 'Cast Iron',
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {
          id: 'drivetrain_stock', type: 'stock', name: 'Standard',
          effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]},
        },
        {
          id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT',
          effects: {
            weight: 105, rank: 150, 'accel.ground': 4.5,
            speedCoeff: [0.000270997, 0.0420033, 9.34173],
          },
        },
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {
          id: 'nitroSys_light1', type: 'light', name: 'Nextspeed',
          effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3},
        },
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

function goldParts() {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: 5, common: 5, rare: 5, epic: 2,
  }]));
}

function shelbyReference() {
  return {
    car_id: CAR,
    class: 'B',
    max_stars: 5,
    evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
    raw: {
      evo_supported: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= 5; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
        rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
        return rows;
      }),
      star_profiles: {
        5: {
          stage: 5,
          common: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          rare: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
          stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

function garageState({gold = true} = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: CAR,
      car: DISPLAY,
      manualRank: 2548,
      star: 5,
      upgStar: 5,
      locked: false,
      evo: true,
      performance_source: 'calculated',
    }],
  });
  state.catalog = {[CAR]: shelbyReference()};
  for (const car of state.cars) {
    car.maxStars = 5;
    car.parts = gold ? goldParts() : {};
  }
  return state;
}

function evoIndex() {
  const asec = normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt: 'fixture-t0'});
  const doc = buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [], acquiredAt: 'fixture-t0'});
  return {[CAR]: doc.vehicles[0]};
}

async function mockApi(page, baseURL, state) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (url.pathname === '/auth/me') {
      return route.fulfill({json: {
        authenticated: true,
        account: {id: 'offline', username: 'offline_fixture'},
        ownerKey: 'account:offline',
        csrfToken: 'fixture',
      }});
    }
    if (url.pathname === '/workspace') return route.fulfill({json: {revision: 3, state}});
    return route.fulfill({status: 404, json: {}});
  });
}

async function capture(target, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await target.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

async function captureFullSheet(page, name) {
  if (!SCREENSHOTS) return;
  const viewport = page.viewportSize();
  await page.setViewportSize({width: viewport.width, height: 4200});
  await capture(page.getByRole('dialog'), name);
  await page.setViewportSize(viewport);
}

async function selectTunedCastIron(dialog) {
  await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
  const confirm = dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i});
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.click();
  }
  await expect(dialog.getByRole('region', {name: 'Gold-max complete'})).toBeVisible();
  await dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/}).click();
  await dialog.getByLabel('Engine equipped').selectOption('engine_overload');
  await dialog.getByLabel('Transmission / drivetrain equipped').selectOption('drivetrain_overload1');
  await dialog.getByLabel('Nitro system equipped').selectOption('nitroSys_stock');
  await dialog.getByLabel('Nitro gain system equipped').selectOption('nitroGainSys_stock');
  await dialog.getByLabel('Special pack equipped').selectOption('specialPack_stock');
}

async function expectPerformanceSummary(dialog) {
  const compare = dialog.getByRole('region', {name: 'Live EVO performance impact'});
  await expect(compare).toContainText(/2,?548/);
  await expect(compare).toContainText(/2,?698/);
  await expect(compare).toContainText('51.97');
  await expect(compare).toContainText(/Heavy/i);
  await expect(compare).toContainText('Original gold-max');
  await expect(compare).toContainText('Weight', {ignoreCase: true});
  await expect(compare).not.toContainText(/2,?898/);
  await expect(compare).not.toContainText('topSpeed.ground');
}

test('Stage D activates the cross-workspace EVO gates', () => {
  expect(EVO_PRODUCT_GATE.collectionAuto).toBe(true);
  expect(EVO_PRODUCT_GATE.compare).toBe(true);
  expect(EVO_PRODUCT_GATE.investment).toBe(true);
  expect(EVO_PRODUCT_GATE.homeAnalytics).toBe(true);
});

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test.describe('offline visual + workflow', () => {
  test('desktop: complete EVO workflow with performance summary', async ({page, baseURL}) => {
    test.setTimeout(90_000);
    const pageErrors = [];
    const routeErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('response', (response) => {
      if (response.status() >= 500) routeErrors.push(`${response.status()} ${response.url()}`);
    });

    await mockApi(page, baseURL, garageState({gold: true}));
    await page.addInitScript((payload) => {
      window.__GL_EVO_REFERENCE_INDEX__ = payload;
    }, evoIndex());

    await page.goto('/app/garage');
    await expect(page.getByText('Synthetic Shelby EVO fixture', {exact: false})).toBeVisible();
    await expect(page.getByText('not operator 4★', {exact: false})).toBeVisible();
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', {name: DISPLAY})).toBeVisible();
    await expect(dialog.locator('footer')).not.toContainText('Unconfirmed');

    await selectTunedCastIron(dialog);
    await expect(dialog.getByRole('radiogroup', {name: 'EVO provider'})).toContainText('original gold-max rank');
    await expect(dialog.getByLabel('Engine equipped')).not.toContainText('Unknown (not stock)');
    await expect(dialog.getByLabel('Engine equipped').locator('option[value=""]')).toHaveText('Not recorded');
    await expectPerformanceSummary(dialog);
    await captureFullSheet(page, 'desktop-evo-complete-workflow');

    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'Standard'}).click();
    await expect(dialog.getByRole('region', {name: 'Live EVO performance impact'})).toHaveCount(0);
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('engine_overload');

    await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    const nav = page.getByRole('navigation', {name: 'Garage sections'});
    await nav.getByRole('button', {name: 'Home', exact: true}).click();
    await nav.getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.locator(`article.vehicle-card[data-car-id="${CAR}"]`)).toBeVisible();
    expect(pageErrors).toEqual([]);
    expect(routeErrors).toEqual([]);
  });

  test('mobile: complete EVO workflow with performance summary', async ({page, baseURL}) => {
    test.setTimeout(90_000);
    await page.setViewportSize({width: 390, height: 844});
    await mockApi(page, baseURL, garageState({gold: true}));
    await page.addInitScript((payload) => {
      window.__GL_EVO_REFERENCE_INDEX__ = payload;
    }, evoIndex());
    await page.goto('/app/garage');
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await selectTunedCastIron(dialog);
    await expectPerformanceSummary(dialog);
    await captureFullSheet(page, 'mobile-evo-complete-workflow');
  });

  test('actual EVO Tuned confirmation requires explicit action', async ({page, baseURL}) => {
    test.setTimeout(90_000);
    await mockApi(page, baseURL, garageState({gold: false}));
    await page.addInitScript((payload) => {
      window.__GL_EVO_REFERENCE_INDEX__ = payload;
    }, evoIndex());
    await page.goto('/app/garage');
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await expect(dialog.getByRole('region', {name: 'Confirm actual EVO Tuned'})).toBeVisible();
    await expect(dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i})).toBeVisible();
    await expect(dialog.getByRole('radiogroup', {name: 'EVO provider'})).toHaveCount(0);
    await expect(dialog.getByRole('region', {name: 'Live EVO performance impact'})).toHaveCount(0);
    await captureFullSheet(page, 'desktop-evo-gold-max-reconcile');
  });
});

test('authenticated disposable PG: save, reload, switch, cancel, navigation', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(180_000);
  expect(EVO_PRODUCT_GATE.collectionAuto).toBe(true);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  const pageErrors = [];
  const routeErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('response', (response) => {
    if (response.status() >= 500) routeErrors.push(`${response.status()} ${response.url()}`);
  });

  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-evo-stage-c',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `evo_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const fixture = garageState({gold: false});
    const index = evoIndex();

    await page.addInitScript((payload) => {
      window.__GL_EVO_REFERENCE_INDEX__ = payload;
    }, index);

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
    await expect(page.getByText('not operator 4★', {exact: false})).toBeVisible();
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    let dialog = page.getByRole('dialog');

    // Explicit actual EVO Tuned confirmation applies gold-max in one action
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await expect(dialog.getByRole('region', {name: 'Confirm actual EVO Tuned'})).toBeVisible();
    await dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i}).click();
    await expect(dialog.getByRole('region', {name: 'Gold-max complete'})).toBeVisible();

    // Provider + components (equipped non-stock becomes owned)
    await dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/}).click();
    await dialog.getByLabel('Engine equipped').selectOption('engine_overload');
    await dialog.getByLabel('Transmission / drivetrain equipped').selectOption('drivetrain_overload1');
    await dialog.getByLabel('Nitro system equipped').selectOption('nitroSys_stock');
    await dialog.getByLabel('Nitro gain system equipped').selectOption('nitroGainSys_stock');
    await dialog.getByLabel('Special pack equipped').selectOption('specialPack_stock');
    await expect(dialog).toContainText(/Owned \(equipped\)/);
    await expectPerformanceSummary(dialog);
    await captureFullSheet(page, 'auth-evo-complete-before-save');

    // Save without attestation
    await dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}).click();
    await expect(dialog.getByRole('group', {name: 'Confirm save'})).toBeVisible();
    await expect(dialog.getByRole('group', {name: 'Confirm save'})).toContainText('EVO configuration');
    await dialog.getByRole('button', {name: 'Confirm apply', exact: true}).click();
    await expect(dialog).toBeHidden();

    // Persist to PostgreSQL (Settings)
    await page.goto(`${url}/app/settings`, {waitUntil: 'domcontentloaded'});
    await page.getByRole('button', {name: 'Connect / inspect'}).click();
    const savePg = page.getByRole('button', {name: 'Save to PostgreSQL'});
    await expect(savePg).toBeEnabled();
    page.once('dialog', (d) => d.accept());
    await savePg.click();
    await expect(page.locator('.save-chip')).toHaveText('Saved');

    // Reload from PostgreSQL
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'})).toBeChecked();
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('engine_overload');
    await expect(dialog.getByRole('region', {name: 'Gold-max complete'})).toBeVisible();
    await expectPerformanceSummary(dialog);

    // Standard/EVO switching retains equipped and gold-max package
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'Standard'}).click();
    await expect(dialog.getByRole('region', {name: 'Live EVO performance impact'})).toHaveCount(0);
    await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('engine_overload');

    // Cancel discards unsaved equipment change
    await dialog.getByLabel('Engine equipped').selectOption('engine_stock');
    await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Engine equipped')).toHaveValue('engine_overload');
    await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();

    // Navigation
    const nav = page.getByRole('navigation', {name: 'Garage sections'});
    await nav.getByRole('button', {name: 'Home', exact: true}).click();
    await nav.getByRole('button', {name: 'Analytics', exact: true}).click();
    await nav.getByRole('button', {name: 'Compare', exact: true}).click();
    await nav.getByRole('button', {name: 'Investment', exact: true}).click();
    await nav.getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.locator(`article.vehicle-card[data-car-id="${CAR}"]`)).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(routeErrors).toEqual([]);
  } finally {
    await vite?.close();
    await api?.stop();
    await db.drop();
  }
});
