/**
 * Stage D: cross-workspace EVO integration (Collection, Compare, Investment,
 * Analytics, Import & Review) through the shared saved-build resolution.
 *
 * Synthetic fixtures only; the EVO reference index is injected per page. Do not
 * publish catalogs or touch an operator workspace.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';
import {EVO_PRODUCT_GATE} from '../src/evo-product-gate.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_DISPLAY,
  SHELBY_ID,
  goldParts,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyReference,
} from '../tests/helpers/evo-shelby-fixture.js';

const TWIN_ID = 'synthetic-standard-twin';
const PARTIAL_ID = 'synthetic-partial-evo';
const FLAG_ID = 'synthetic-flag-only-evo';
const BOTH_UNOWNED = {engine: 'unowned', drivetrain: 'unowned'};

function referenceFor(carId, {evoSupported = true} = {}) {
  const ref = shelbyReference();
  return {
    ...ref,
    car_id: carId,
    evo_supported: evoSupported,
    raw: {...ref.raw, evo_supported: evoSupported},
  };
}

function roster(carId, car, {evo = true, manualRank = 2548} = {}) {
  return {carId, car, manualRank, star: 5, upgStar: 5, locked: false, evo, performance_source: 'calculated'};
}

function stageDState() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      roster(SHELBY_ID, SHELBY_DISPLAY),
      roster(TWIN_ID, 'Synthetic Standard twin', {evo: false, manualRank: 2500}),
      roster(PARTIAL_ID, 'Synthetic partial EVO save', {manualRank: 2400}),
      roster(FLAG_ID, 'Synthetic flag-only EVO', {manualRank: 2300}),
    ],
  });
  state.catalog = {
    [SHELBY_ID]: referenceFor(SHELBY_ID),
    [TWIN_ID]: referenceFor(TWIN_ID, {evoSupported: false}),
    [PARTIAL_ID]: referenceFor(PARTIAL_ID),
    [FLAG_ID]: referenceFor(FLAG_ID),
  };
  for (const car of state.cars) {
    car.maxStars = 5;
    car.parts = goldParts();
  }
  const byId = Object.fromEntries(state.cars.map((car) => [car.raw.carId, car]));
  byId[SHELBY_ID].evo_configuration = shelbyEvoConfiguration({ownership: BOTH_UNOWNED});
  byId[PARTIAL_ID].evo_configuration = {
    ...shelbyEvoConfiguration({equipped: {...CAST_IRON_EQUIPPED, engine: null}}),
    car_id: PARTIAL_ID,
  };
  return state;
}

/** The flag-only car shares the Shelby row so Import & Review treats it as mapped. */
function stageDIndex() {
  const index = shelbyEvoIndex();
  return {...index, [FLAG_ID]: index[SHELBY_ID]};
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

async function injectIndex(page, index = stageDIndex()) {
  await page.addInitScript((payload) => {
    window.__GL_EVO_REFERENCE_INDEX__ = payload;
  }, index);
}

function nav(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name, exact: true}).click();
}

function card(page, carId) {
  return page.locator(`article.vehicle-card[data-car-id="${carId}"]`);
}

async function expectTunedCollectionCard(page) {
  const shelby = card(page, SHELBY_ID);
  const chip = shelby.locator('.vehicle-evo-mode');
  await expect(chip).toHaveAttribute('data-evo-mode', 'evo');
  await expect(chip).toHaveAttribute('data-evo-calculable', 'true');
  await expect(chip).toContainText('EVO Tuned');
  await expect(shelby).toContainText(/2,698/);
  await expect(shelby).toContainText('EVO calculated');
}

test('Stage D activates every cross-workspace EVO gate', () => {
  expect(EVO_PRODUCT_GATE.collectionAuto).toBe(true);
  expect(EVO_PRODUCT_GATE.compare).toBe(true);
  expect(EVO_PRODUCT_GATE.investment).toBe(true);
  expect(EVO_PRODUCT_GATE.homeAnalytics).toBe(true);
});

test.describe('Stage D cross-workspace EVO (mocked API, injected index)', () => {
  test.use({viewport: {width: 1440, height: 1100}});

  let pageErrors;
  test.beforeEach(async ({page, baseURL}) => {
    pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    await mockApi(page, baseURL, stageDState());
    await injectIndex(page);
  });
  test.afterEach(() => {
    expect(pageErrors).toEqual([]);
  });

  test('Collection shows EVO Tuned calculated rank and withholds incomplete saves', async ({page}) => {
    await page.goto('/app/garage');
    await expectTunedCollectionCard(page);

    const partialChip = card(page, PARTIAL_ID).locator('.vehicle-evo-mode');
    await expect(partialChip).toHaveAttribute('data-evo-mode', 'evo');
    await expect(partialChip).toHaveAttribute('data-evo-calculable', 'false');
    await expect(card(page, PARTIAL_ID)).not.toContainText('EVO calculated');

    await expect(card(page, TWIN_ID).locator('.vehicle-evo-mode')).toHaveCount(0);
  });

  test('Compare discloses EVO Tuned vs gold-max with signed deltas and provenance', async ({page}) => {
    await page.goto('/app/garage');
    await card(page, SHELBY_ID).getByRole('button', {name: 'Compare', exact: true}).click();
    await card(page, TWIN_ID).getByRole('button', {name: 'Compare', exact: true}).click();
    await nav(page, 'Compare');

    const shelby = page.locator(`article.vehicle-card[data-car-id="${SHELBY_ID}"]`);
    await expect(shelby.locator('[data-provenance]')).toHaveAttribute('data-provenance', 'evo_calculated');
    await expect(page.locator(`article.vehicle-card[data-car-id="${TWIN_ID}"] [data-provenance]`))
      .not.toHaveAttribute('data-provenance', 'evo_calculated');
    const detail = shelby.locator('[data-evo-compare="detail"]');
    await detail.getByText('EVO Tuned vs original gold-max').click();
    const rankRow = detail.getByRole('row', {name: /Rank/});
    await expect(rankRow).toContainText(/2,?548/);
    await expect(rankRow).toContainText(/2,?698/);
    await expect(rankRow).toContainText(/\+150/);
    await expect(page.getByText('Deltas compare an EVO Tuned calculation', {exact: false}).first()).toBeVisible();
  });

  test('Investment lists EVO acquisition separately with currencies kept apart', async ({page}) => {
    await page.goto('/app/garage');
    await nav(page, 'Investment');
    const evo = page.getByRole('article', {name: 'EVO component acquisition'});
    await expect(evo).toBeVisible();
    await expect(evo).toContainText('Known cost · 1 car(s) fully priced');
    await expect(evo).toContainText('Incomplete · 1 car(s)');
    await expect(evo).toContainText('Tickets');
    await expect(evo).toContainText('EVO EIPs');
    await expect(page.getByText('never added to these totals', {exact: false})).toBeVisible();
  });

  test('Analytics separates capable, flag, equipped, and calculable', async ({page}) => {
    await page.goto('/app/garage');
    await nav(page, 'Analytics');
    const axes = page.locator('dl[aria-label="EVO evidence"]');
    await expect(axes).toBeVisible();
    await expect(axes.locator('[data-evo-axis="active"] dd')).toHaveText('2/4');
    await expect(axes.locator('[data-evo-axis="equipped"] dd')).toHaveText('1/4');
    await expect(axes.locator('[data-evo-axis="calculable"] dd')).toHaveText('1/4');
    await expect(axes.locator('[data-evo-axis="historicalFlag"] dd')).toHaveText('3/4');
  });

  test('Import & Review lists unresolved EVO flags and opens Custom Build for mapped cars', async ({page}) => {
    await page.goto('/app/garage');
    await nav(page, 'Import & Review');
    await page.getByRole('tab', {name: 'EVO review', exact: true}).click();
    const review = page.getByRole('article', {name: 'EVO review'});
    const flagRow = review.locator(`tr[data-car-id="${FLAG_ID}"]`);
    await expect(flagRow.locator('[data-issue="unresolved_historical_flag"]')).toBeVisible();
    await expect(flagRow).toContainText('historical headline');
    await expect(review.locator(`tr[data-car-id="${PARTIAL_ID}"] [data-issue="evo_incomplete"]`)).toBeVisible();
    await expect(review.locator(`tr[data-car-id="${SHELBY_ID}"]`)).toHaveCount(0);

    await flagRow.getByRole('button', {name: 'Review EVO in Custom Build'}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Synthetic flag-only EVO');
    await expect(dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'})).toBeVisible();
  });
});

test('authenticated disposable PG: saved EVO Tuned config drives Collection and Compare after reload', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(180_000);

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
      cacheDir: 'node_modules/.vite-evo-stage-d',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();
    await injectIndex(page);

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`evo_d_${randomBytes(4).toString('hex')}`);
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
    }, {apiBase: api.base, state: stageDState()});
    expect(putStatus).toBe(200);

    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await expectTunedCollectionCard(page);

    await card(page, SHELBY_ID).getByRole('button', {name: 'Compare', exact: true}).click();
    await card(page, TWIN_ID).getByRole('button', {name: 'Compare', exact: true}).click();
    await nav(page, 'Compare');
    await expect(page.locator('[data-provenance="evo_calculated"]').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(routeErrors).toEqual([]);
  } finally {
    await vite?.close();
    await api?.stop?.();
    await db.drop?.();
  }
});
