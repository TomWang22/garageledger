/**
 * PR #95 — disposable authenticated Details / Compare / Collection acceptance.
 * Free ports + disposable schema on PG 5556. Never touches tw5126 or replaces
 * the operator 5191/8791 stack. Screenshots → test-results/pr95-presentation.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setOwnership,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {empty, ingest} from '../src/model.js';
import {partsThroughProfile} from '../src/schedule-parts.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
} from '../tests/helpers/evo-shelby-fixture.js';

const SCREENSHOTS = process.env.GL_PR95_SCREENSHOTS || 'test-results/pr95-presentation';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const NITRO_MODES = ['nitro', 'explosive', 'perfect', 'shock'];

const PROFILE_STATS = {
  2: {rank: 2200, top_speed_mph: 178.5, acceleration: 74.2, handling: 68.1, nitro: 42.5},
  3: {rank: 2500, top_speed_mph: 180.2, acceleration: 76.0, handling: 71.4, nitro: 46.0},
  5: {rank: 3108, top_speed_mph: 186.3, acceleration: 80.1, handling: 78.2, nitro: 55.0},
};

function zeros() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {stage: 0, common: 0, rare: 0, epic: 0}]));
}

function kimeraRef(carId, maxStars = 5) {
  const stock = {rank: 1545, top_speed_mph: 170, acceleration: 70, handling: 60, nitro: 40};
  const star_profiles = {};
  for (const [stars, stats] of Object.entries(PROFILE_STATS)) {
    const n = Number(stars);
    star_profiles[n] = {
      stage: n,
      common: Object.fromEntries(METRICS.map((m) => [m, n])),
      rare: Object.fromEntries(METRICS.map((m) => [m, n])),
      epic: Object.fromEntries(METRICS.map((m) => [m, n === maxStars ? 1 : 0])),
      stats,
    };
  }
  return {
    car_id: carId,
    class: 'B',
    max_stars: maxStars,
    stock_stats: stock,
    max_stats: PROFILE_STATS[5],
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= maxStars; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: maxStars, credits: 5000});
        return rows;
      }),
      stock_stats: stock,
      max_stats: PROFILE_STATS[5],
      star_profiles,
    },
  };
}

function shelbyRef() {
  return {
    car_id: SHELBY_ID,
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
          common: Object.fromEntries(METRICS.map((m) => [m, 4])),
          rare: Object.fromEntries(METRICS.map((m) => [m, 4])),
          epic: Object.fromEntries(METRICS.map((m) => [m, 1])),
          stats: {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

function goldParts(ref) {
  return maxPartsFromReference(ref);
}

function seedGarage({shelbyMode}) {
  const standards = [
    {id: 'pr95-stock', name: 'PR95 Stock', star: 2, upgStar: 0, parts: () => zeros(), rank: 1545},
    {
      id: 'pr95-partial', name: 'PR95 Partial', star: 3, upgStar: 2,
      parts: (ref) => partsThroughProfile(ref, 2, 'all_installed'), rank: 2200,
    },
    {id: 'pr95-gold', name: 'PR95 Gold-max', star: 5, upgStar: 5, parts: goldParts, rank: 3108},
  ];
  const imports = standards.map((c) => ({
    carId: c.id, car: c.name, locked: false, star: c.star, upgStar: c.upgStar, evo: false, oc: false,
  }));
  imports.push({
    carId: SHELBY_ID, car: 'Ford Shelby GT350R', locked: false, star: 4, upgStar: 4, evo: true, class: 'B',
  });
  const state = ingest(empty(), {a9garage_export: 1, cars: imports});
  const catalog = {};
  for (const c of standards) {
    const ref = kimeraRef(c.id);
    catalog[c.id] = ref;
    const car = state.cars.find((row) => row.raw.carId === c.id);
    car.maxStars = ref.max_stars;
    car.class = 'B';
    car.parts = c.parts(ref);
    car.raw.performance_source = 'manual';
    car.raw.manual_performance = {
      ...(c.star === 2 && c.upgStar === 0 ? ref.stock_stats : (PROFILE_STATS[c.upgStar] || ref.max_stats)),
      rank: c.rank,
      configuration_revision: car.revision ?? 0,
    };
  }

  catalog[SHELBY_ID] = shelbyRef();
  const shelby = state.cars.find((row) => row.raw.carId === SHELBY_ID);
  shelby.class = 'B';
  shelby.maxStars = 4;
  shelby.parts = Object.fromEntries(METRICS.map((metric) => [metric, {stage: 4, common: 4, rare: 4, epic: 1}]));

  let evo = createEvoConfiguration({
    carId: SHELBY_ID, catalogCapability: true, historicalRawEvo: true, unlock: 'unlocked',
  });
  evo = setActiveMode(evo, 'evo');

  if (shelbyMode === 'manual') {
    evo = setReferenceSelection(evo, {
      provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: null, release_id: '42',
    });
    // Incomplete equipped → EVO Tuned withheld; Manual performance remains on Collection.
    shelby.raw.performance_source = 'manual';
    shelby.raw.manual_performance = {
      rank: 3048, top_speed_mph: 186.9, acceleration: 76.56, handling: 65.97, nitro: 63.93,
      configuration_revision: shelby.revision,
    };
  } else {
    const provider = shelbyMode === 'a9' ? 'a9garage' : 'asec';
    const release = provider === 'a9garage' ? '43' : '42';
    evo = setReferenceSelection(evo, {
      provider, mode: provider === 'a9garage' ? 'a9_only' : 'asec_only',
      car_id: SHELBY_ID, version: null, release_id: release,
    });
    for (const [category, id] of Object.entries(CAST_IRON_EQUIPPED)) {
      evo = setEquipped(evo, category, id);
      evo = setOwnership(evo, category, id, 'owned');
    }
    shelby.raw.performance_source = 'calculated';
    delete shelby.raw.manual_performance;
  }
  shelby.evo_configuration = evo;
  state.catalog = catalog;
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_pr95_shadow_${table}`);
  }
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.evaluate((el) => {
    el.scrollIntoView({block: 'start'});
    window.scrollBy(0, -96);
  }).catch(() => {});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

async function capturePage(page, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  await page.screenshot({path: join(SCREENSHOTS, `${name}.png`), fullPage: true, animations: 'disabled'});
}

async function openDetails(page, carId) {
  await card(page, carId).getByRole('button', {name: 'Details', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: /Details/i});
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeDetails(page) {
  const dialog = page.getByRole('dialog', {name: /Details/i});
  await dialog.getByRole('button', {name: 'Close'}).first().click();
  await expect(dialog).toBeHidden();
}

async function bootstrapAndSeed(page, api, state) {
  await page.goto(`${api.url}/setup`, {waitUntil: 'domcontentloaded'});
  await page.getByLabel('Username', {exact: true}).fill(`pr95_${randomBytes(4).toString('hex')}`);
  await page.getByLabel('Password', {exact: true}).fill(randomBytes(20).toString('hex'));
  await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
  await page.getByRole('button', {name: 'Create owner account'}).click();
  await expect(page).toHaveURL(`${api.url}/app`);
  const putStatus = await page.evaluate(async ({apiBase, garage}) => {
    const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
    const put = await fetch(`${apiBase}/workspace`, {
      method: 'PUT',
      credentials: 'include',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
      body: JSON.stringify({revision: 0, state: garage}),
    });
    return put.status;
  }, {apiBase: api.base, garage: state});
  expect(putStatus).toBe(200);
  await page.goto(`${api.url}/app/garage`, {waitUntil: 'domcontentloaded'});
  await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
}

async function assertDetailsSpeedChrome(dialog, {expectNitroCalculated}) {
  await expect(dialog.getByRole('heading', {name: 'Speed & Aerodynamics'})).toBeVisible();
  await expect(dialog.locator('[data-metric="ground_top_speed"]')).toBeVisible();
  await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toBeVisible();
  await expect(dialog.locator('[data-metric="corrected_real_air"]')).toBeVisible();
  await expect(dialog.getByRole('heading', {name: 'Nitro speed'})).toBeVisible();
  for (const mode of NITRO_MODES) {
    await expect(dialog.locator(`tr[data-nitro-mode="${mode}"]`)).toBeVisible();
  }
  if (expectNitroCalculated) {
    const normal = dialog.locator('tr[data-nitro-mode="nitro"]');
    await expect(normal).toHaveAttribute('data-availability', 'calculated');
    const cells = normal.locator('td');
    // Tuned absolute and boost columns populated
    await expect(cells.nth(1)).not.toHaveText('—');
    await expect(cells.nth(2)).toContainText('+');
  }
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('disposable: PR95 Details / Compare / Collection visual + functional acceptance', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(360_000);
  page.setDefaultTimeout(25_000);

  const db = await createIsolatedSchema();
  await unshadowPublicCatalog(db.pool);
  let api;
  let vite;
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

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
    api.url = url;
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr95-presentation',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    // ——— Manual EVO (incomplete) ———
    await bootstrapAndSeed(page, api, seedGarage({shelbyMode: 'manual'}));
    await expect(card(page, SHELBY_ID).locator('.vehicle-evo-mode')).toBeVisible();
    let dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog).toContainText(/read-only/i);
    await expect(dialog).toContainText(/EVO/);
    await capture(dialog, 'details-manual-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-manual-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    const revisionBefore = await page.evaluate(async (apiBase) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return {revision: ws.revision, csrf: me.csrfToken, car: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r')};
    }, api.base);
    await closeDetails(page);
    const revisionAfter = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return {
        revision: ws.revision,
        car: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r'),
      };
    }, api.base);
    expect(revisionAfter.revision).toBe(revisionBefore.revision);
    expect(revisionAfter.car.evo_configuration).toEqual(revisionBefore.car.evo_configuration);
    expect(revisionAfter.car.parts).toEqual(revisionBefore.car.parts);

    // ——— Standard Details ———
    for (const id of ['pr95-stock', 'pr95-partial', 'pr95-gold']) {
      dialog = await openDetails(page, id);
      await expect(dialog).toContainText(/Standard/i);
      await assertDetailsSpeedChrome(dialog, {expectNitroCalculated: false});
      await expect(dialog.locator('[data-metric="ground_top_speed"] dd')).not.toHaveText(/^—$/);
      await capture(dialog, `details-${id}-desktop`);
      await page.setViewportSize({width: 390, height: 844});
      await capture(dialog, `details-${id}-mobile`);
      await page.setViewportSize({width: 1440, height: 1100});
      await closeDetails(page);
    }

    // Re-seed ASEC calculable Shelby via PUT (new revision)
    const asecState = seedGarage({shelbyMode: 'asec'});
    const putAsec = await page.evaluate(async ({apiBase, garage, rev}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: rev, state: garage}),
      });
      return put.status;
    }, {apiBase: api.base, garage: asecState, rev: revisionAfter.revision});
    expect(putAsec).toBe(200);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    await expect(card(page, SHELBY_ID).locator('.vehicle-rank-headline')).toHaveAttribute('data-rank-mode', 'evo', {timeout: 30_000});

    dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog).toHaveAttribute('data-configuration', 'evo');
    await assertDetailsSpeedChrome(dialog, {expectNitroCalculated: true});
    await expect(dialog.locator('[data-metric="ground_top_speed"]')).toContainText(/mph/i);
    await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toContainText(/mph/i);
    await expect(dialog.locator('[data-metric="corrected_real_air"]')).toContainText(/mph|—/i);
    // Five-column EVO nitro table: Mode · Original · Tuned · Boost · EVO Δ
    const asecNitro = dialog.locator('table.perf-snapshot-nitro').first();
    await expect(asecNitro.getByRole('columnheader', {name: 'Mode'})).toBeVisible();
    await expect(asecNitro.getByRole('columnheader', {name: 'Original'})).toBeVisible();
    await expect(asecNitro.getByRole('columnheader', {name: 'Tuned'})).toBeVisible();
    await expect(asecNitro.getByRole('columnheader', {name: 'Boost'})).toBeVisible();
    await expect(asecNitro.getByRole('columnheader', {name: 'EVO Δ'})).toBeVisible();
    await expect(asecNitro.locator('thead th')).toHaveCount(5);
    await capture(dialog, 'details-asec-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-asec-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await closeDetails(page);

    // ——— A9 Lab calculated nitro; corrected real air stays reference-only ———
    const a9State = seedGarage({shelbyMode: 'a9'});
    const wsRev = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return ws.revision;
    }, api.base);
    const putA9 = await page.evaluate(async ({apiBase, garage, rev}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: rev, state: garage}),
      });
      return put.status;
    }, {apiBase: api.base, garage: a9State, rev: wsRev});
    expect(putA9).toBe(200);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    dialog = await openDetails(page, SHELBY_ID);
    await assertDetailsSpeedChrome(dialog, {expectNitroCalculated: true});
    await expect(dialog.locator('[data-metric="corrected_real_air"]')).toContainText(/Reference-only/i);
    await expect(dialog).toContainText(/A9Garage Lab formula/);
    await expect(dialog).not.toContainText('a9_lab_unproductized');
    await expect(dialog).not.toContainText('a9_lab_corrected');
    await capture(dialog, 'details-a9-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-a9-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await closeDetails(page);

    // Restore ASEC calculable for Compare + Collection
    const wsRev2 = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return ws.revision;
    }, api.base);
    expect(await page.evaluate(async ({apiBase, garage, rev}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      return (await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: rev, state: garage}),
      })).status;
    }, {apiBase: api.base, garage: seedGarage({shelbyMode: 'asec'}), rev: wsRev2})).toBe(200);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});

    // ——— Collection ———
    const grid = page.locator('.cards.collection-grid');
    await expect(grid).toBeVisible();
    await expect(card(page, SHELBY_ID)).toHaveClass(/is-evo-tuned/);
    await expect(card(page, SHELBY_ID).getByRole('button', {name: 'Details'})).toBeVisible();
    await expect(card(page, SHELBY_ID).getByRole('button', {name: 'Edit'})).toBeVisible();
    await expect(card(page, SHELBY_ID).getByRole('button', {name: 'Compare'})).toBeVisible();
    await expect(card(page, SHELBY_ID).locator('.vehicle-rank-headline')).toHaveAttribute('data-rank-mode', 'evo');
    // Compact: no nitro table on the card itself
    await expect(card(page, SHELBY_ID).locator('.perf-snapshot-nitro')).toHaveCount(0);
    await capture(grid, 'collection-desktop-grid');
    await capture(card(page, SHELBY_ID), 'collection-evo-card-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(card(page, SHELBY_ID), 'collection-evo-card-mobile');
    await capture(card(page, 'pr95-gold'), 'collection-gold-card-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    // ——— Compare ———
    for (const id of ['pr95-stock', 'pr95-gold', SHELBY_ID]) {
      await card(page, id).getByRole('button', {name: 'Compare'}).click();
    }
    await page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name: 'Compare', exact: true}).click();
    await expect(page.getByRole('group', {name: 'Compare view'})).toBeVisible();

    // Overview (Cards)
    await page.getByRole('button', {name: 'Cards', exact: true}).click();
    await capturePage(page, 'compare-overview-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capturePage(page, 'compare-overview-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    await page.getByRole('button', {name: 'Speed & Nitro', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Speed & Nitro'}).first()).toBeVisible();
    await expect(page.locator('.perf-compare-panel')).toHaveCount(2);
    await capturePage(page, 'compare-speed-nitro-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capturePage(page, 'compare-speed-nitro-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    await page.getByRole('button', {name: 'Dynamics', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Vehicle Dynamics'}).first()).toBeVisible();
    await capturePage(page, 'compare-dynamics-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capturePage(page, 'compare-dynamics-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    // Baseline select still works
    await expect(page.getByLabel('Baseline car')).toBeVisible();
    await page.getByRole('button', {name: 'Cards', exact: true}).click();
    await expect(page.locator('.compare-cards .vehicle-card')).toHaveCount(3);

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
