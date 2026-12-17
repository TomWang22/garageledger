/**
 * Integrated disposable acceptance for #95 Presentation + #96 Export on one stack.
 * Free ports + schema on PG 5556. Never touches tw5126 or operator 5191/8791.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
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
import {CAST_IRON_EQUIPPED, SHELBY_ID} from '../tests/helpers/evo-shelby-fixture.js';

const SCREENSHOTS = process.env.GL_INTEGRATED_SCREENSHOTS || 'test-results/pr95-96-integrated';
const SAMPLES = process.env.GL_INTEGRATED_SAMPLES || 'test-results/pr95-96-samples';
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
    car_id: carId, class: 'B', max_stars: maxStars, stock_stats: stock, max_stats: PROFILE_STATS[5],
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
      stock_stats: stock, max_stats: PROFILE_STATS[5], star_profiles,
    },
  };
}

function shelbyRef() {
  return {
    car_id: SHELBY_ID, class: 'B', max_stars: 4, evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93},
    raw: {
      evo_supported: true, upgrade_costs_complete: true,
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

function seedGarage({shelbyMode}) {
  const standards = [
    {id: 'pr95-stock', name: 'PR95 Stock', star: 2, upgStar: 0, parts: () => zeros(), rank: 1545},
    {
      id: 'pr95-partial', name: 'PR95 Partial', star: 3, upgStar: 2,
      parts: (ref) => partsThroughProfile(ref, 2, 'all_installed'), rank: 2200,
    },
    {id: 'pr95-gold', name: 'PR95 Gold-max', star: 5, upgStar: 5, parts: maxPartsFromReference, rank: 3108},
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
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_int_shadow_${table}`);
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

async function putWorkspace(page, apiBase, garage, rev) {
  return page.evaluate(async ({apiBase: base, garage: state, rev: revision}) => {
    const me = await (await fetch(`${base}/auth/me`, {credentials: 'include'})).json();
    const put = await fetch(`${base}/workspace`, {
      method: 'PUT',
      credentials: 'include',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
      body: JSON.stringify({revision, state}),
    });
    const body = await put.json().catch(() => ({}));
    return {status: put.status, revision: body.revision};
  }, {apiBase, garage, rev});
}

async function assertNoPageOverflow(page) {
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1] + 1);
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('integrated disposable: #95 presentation + #96 export acceptance', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(420_000);
  page.setDefaultTimeout(25_000);

  const db = await createIsolatedSchema();
  await unshadowPublicCatalog(db.pool);
  let api;
  let vite;
  const pageErrors = [];
  const puts = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/workspace')) puts.push(request.url());
  });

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
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr95-96-integrated',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`int_${randomBytes(4).toString('hex')}`);
    await page.getByLabel('Password', {exact: true}).fill(randomBytes(20).toString('hex'));
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);

    // Seed Manual EVO first
    let put = await putWorkspace(page, api.base, seedGarage({shelbyMode: 'manual'}), 0);
    expect(put.status).toBe(200);
    puts.length = 0;
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});

    // Toolbar overflow matrix
    for (const width of [320, 375, 390, 420, 768, 1440]) {
      await page.setViewportSize({width, height: 900});
      await assertNoPageOverflow(page);
      await expect(page.getByRole('button', {name: '↓ Export'})).toBeVisible();
      await expect(page.getByRole('button', {name: '↓ Backup JSON'})).toBeVisible();
      await capturePage(page, `toolbar-overflow-${width}`);
    }
    await page.setViewportSize({width: 1440, height: 1100});

    // Collection compact + looser EVO
    await expect(card(page, SHELBY_ID).locator('.vehicle-evo-mode')).toBeVisible();
    await capture(page.locator('.cards.collection-grid'), 'collection-desktop-grid');
    await capture(card(page, SHELBY_ID), 'collection-evo-card-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(card(page, SHELBY_ID), 'collection-evo-card-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    // Manual Details — no mutation
    const before = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return {
        revision: ws.revision,
        car: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r'),
      };
    }, api.base);
    let dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog).toContainText(/read-only/i);
    await expect(dialog).toContainText(/EVO/);
    await capture(dialog, 'details-manual-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-manual-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await closeDetails(page);
    const afterDetails = await page.evaluate(async (apiBase) => {
      const ws = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
      return {
        revision: ws.revision,
        car: ws.state.cars.find((c) => c.raw.carId === 'ford-shelby-gt350r'),
      };
    }, api.base);
    expect(afterDetails.revision).toBe(before.revision);
    expect(afterDetails.car.evo_configuration).toEqual(before.car.evo_configuration);
    expect(afterDetails.car.parts).toEqual(before.car.parts);

    // Standard Details
    for (const id of ['pr95-stock', 'pr95-partial', 'pr95-gold']) {
      dialog = await openDetails(page, id);
      await expect(dialog.locator('[data-metric="ground_top_speed"]')).toBeVisible();
      await expect(dialog.locator('[data-metric="maximum_air_speed"]')).toBeVisible();
      await expect(dialog.locator('[data-metric="corrected_real_air"]')).toBeVisible();
      for (const mode of NITRO_MODES) {
        await expect(dialog.locator(`tr[data-nitro-mode="${mode}"]`)).toBeVisible();
      }
      await capture(dialog, `details-${id}-desktop`);
      await page.setViewportSize({width: 390, height: 844});
      await capture(dialog, `details-${id}-mobile`);
      await page.setViewportSize({width: 1440, height: 1100});
      await closeDetails(page);
    }

    // ASEC calculable
    put = await putWorkspace(page, api.base, seedGarage({shelbyMode: 'asec'}), afterDetails.revision);
    expect(put.status).toBe(200);
    puts.length = 0;
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    await expect(card(page, SHELBY_ID).locator('.vehicle-rank-headline')).toHaveAttribute('data-rank-mode', 'evo', {timeout: 30_000});

    dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog).toHaveAttribute('data-configuration', 'evo');
    await expect(dialog.locator('tr[data-nitro-mode="nitro"]')).toHaveAttribute('data-availability', 'calculated');
    const asecGround = (await dialog.locator('[data-metric="ground_top_speed"] dd').innerText()).trim();
    const asecAir = (await dialog.locator('[data-metric="maximum_air_speed"] dd').innerText()).trim();
    const asecReal = (await dialog.locator('[data-metric="corrected_real_air"] dd').innerText()).trim();
    expect(asecGround).toMatch(/mph/i);
    expect(asecAir).toMatch(/mph/i);
    expect(asecReal).toMatch(/mph/i);
    expect(asecGround).not.toBe(asecAir);
    expect(asecAir).not.toBe(asecReal);
    const nitroTable = dialog.locator('table.perf-snapshot-nitro').first();
    await expect(nitroTable.locator('thead th')).toHaveCount(5);
    await capture(dialog, 'details-asec-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-asec-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await closeDetails(page);

    // A9 Lab calculated nitro; corrected real air stays reference-only
    const wsRevA9 = await page.evaluate(async (apiBase) => (
      await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
    ).revision, api.base);
    put = await putWorkspace(page, api.base, seedGarage({shelbyMode: 'a9'}), wsRevA9);
    expect(put.status).toBe(200);
    puts.length = 0;
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    dialog = await openDetails(page, SHELBY_ID);
    await expect(dialog.locator('tr[data-nitro-mode="nitro"]')).toHaveAttribute('data-availability', 'calculated');
    await expect(dialog.locator('tr[data-nitro-mode="nitro"] td').nth(1)).not.toHaveText('—');
    await expect(dialog.locator('[data-metric="corrected_real_air"]')).toContainText(/Reference-only/i);
    await expect(dialog).toContainText(/A9Garage Lab formula/);
    await expect(dialog).not.toContainText('a9_lab_corrected');
    await capture(dialog, 'details-a9-evo-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(dialog, 'details-a9-evo-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await closeDetails(page);

    // Restore ASEC for Compare + Export consistency
    const wsRevAsec = await page.evaluate(async (apiBase) => (
      await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
    ).revision, api.base);
    put = await putWorkspace(page, api.base, seedGarage({shelbyMode: 'asec'}), wsRevAsec);
    expect(put.status).toBe(200);
    const durableRevision = put.revision;
    puts.length = 0;
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});

    // Compare
    for (const id of ['pr95-stock', 'pr95-gold', SHELBY_ID]) {
      await card(page, id).getByRole('button', {name: 'Compare'}).click();
    }
    await page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name: 'Compare', exact: true}).click();
    await expect(page.getByRole('group', {name: 'Compare view'})).toBeVisible();
    await page.getByRole('button', {name: 'Cards', exact: true}).click();
    await capturePage(page, 'compare-overview-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capturePage(page, 'compare-overview-mobile');
    await page.setViewportSize({width: 1440, height: 1100});
    await page.getByRole('button', {name: 'Speed & Nitro', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Speed & Nitro'}).first()).toBeVisible();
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

    // —— Export ——
    await page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name: 'My Garage'}).click();
    await expect(page).toHaveURL(/\/app\/garage/);
    await expect(card(page, SHELBY_ID)).toBeVisible({timeout: 30_000});

    await page.getByRole('button', {name: '↓ Export'}).click();
    const exportDialog = page.getByRole('dialog', {name: /Export/i});
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog.getByText(/does not save|Backup JSON/i)).toBeVisible();
    await expect(page.getByRole('button', {name: '↓ Backup JSON'})).toBeVisible();

    // Scopes with counts
    await expect(exportDialog.getByLabel(/Entire roster/i)).toBeVisible();
    await expect(exportDialog.getByLabel(/Unlocked/i)).toBeVisible();
    await expect(exportDialog.getByLabel(/Current filters/i)).toBeVisible();
    await expect(exportDialog.getByLabel(/Compare selection/i)).toBeVisible();
    await capture(exportDialog, 'export-dialog-desktop');
    await page.setViewportSize({width: 390, height: 844});
    await capture(exportDialog, 'export-dialog-mobile');
    await page.setViewportSize({width: 1440, height: 1100});

    // Default simplified garage list JSON
    await expect(exportDialog.getByLabel('Simplified garage list')).toBeChecked();
    const listJsonPromise = page.waitForEvent('download');
    await exportDialog.getByRole('button', {name: 'Confirm export'}).click();
    const listJsonDownload = await listJsonPromise;
    const listJsonText = await readFile(await listJsonDownload.path(), 'utf8');
    const listJson = JSON.parse(listJsonText);
    expect(listJson.schema).toBe('garageledger-garage-list-1');
    expect(listJson.cars?.length).toBeGreaterThan(0);
    expect(listJsonText).not.toMatch(/csrf|password|session/i);
    await mkdir(SAMPLES, {recursive: true});
    await writeFile(join(SAMPLES, 'integrated-garage-list.json'), listJsonText);

    // Full analysis with extended + JSON download
    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    await page.getByLabel(/Include detailed speed and nitro/i).check();
    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const jsonDownload = await jsonDownloadPromise;
    const jsonText = await readFile(await jsonDownload.path(), 'utf8');
    const json = JSON.parse(jsonText);
    expect(json.schema).toBe('garageledger-export-1');
    expect(json.include_extended).toBe(true);
    expect(jsonText).not.toMatch(/csrf|password|session/i);
    expect(json.notes.join(' ')).toMatch(/not a full workspace recovery|re-import/i);
    const shelbyExport = json.vehicles.find((v) => v.identity?.car_id === SHELBY_ID);
    expect(shelbyExport).toBeTruthy();
    expect(shelbyExport.extended.nitro_modes[0].availability).toBe('calculated');
    expect(typeof shelbyExport.extended.ground_top_speed.value_mph).toBe('number');
    expect(asecGround).toContain(String(shelbyExport.extended.ground_top_speed.value_mph));
    await writeFile(join(SAMPLES, 'integrated-export.json'), jsonText);

    // Full CSV with extended
    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel('CSV').click();
    await page.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    await page.getByLabel(/Include detailed speed and nitro/i).check();
    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const csvDownload = await csvDownloadPromise;
    const csvText = await readFile(await csvDownload.path(), 'utf8');
    const header = csvText.split('\n')[0];
    expect(header).toContain('car_id');
    expect(header).toContain('ground_top_speed_mph');
    expect(header).toContain('nitro_mode_normal_mph');
    expect(csvText).toContain(SHELBY_ID);
    expect(csvText).not.toMatch(/^[=+\-@]/m);
    await writeFile(join(SAMPLES, 'integrated-export.csv'), csvText);

    // Full JSON without extended
    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel('JSON').click();
    await page.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    await page.getByLabel(/Include detailed speed and nitro/i).uncheck();
    const compactPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const compact = JSON.parse(await readFile(await (await compactPromise).path(), 'utf8'));
    expect(compact.schema).toBe('garageledger-export-1');
    expect(compact.include_extended).toBe(false);
    expect(compact.vehicles[0].extended).toBeUndefined();

    // Print / Save as PDF
    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel('Print / Save as PDF').click();
    await page.getByLabel(/Include detailed speed and nitro/i).check();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const popup = await popupPromise;
    await expect(popup.locator('body')).toContainText('Print / Save as PDF');
    await expect(popup.locator('body')).toContainText('not a generated PDF');
    await expect(popup.locator('thead').first()).toBeVisible();
    await popup.screenshot({path: join(SCREENSHOTS, 'export-print-report-desktop.png'), animations: 'disabled'});
    await popup.setViewportSize({width: 390, height: 844});
    await popup.screenshot({path: join(SCREENSHOTS, 'export-print-report-mobile.png'), animations: 'disabled'});
    await popup.close();

    // Scope: selection (3 cars from Compare earlier — selection may persist)
    await page.getByRole('button', {name: '↓ Export'}).click();
    const exportDlg = page.getByRole('dialog', {name: /Export/i});
    const sel = exportDlg.locator('input[name="export-scope"][value="selection"]');
    if (await sel.isEnabled()) {
      await sel.check();
      await expect(exportDlg.getByText(/Export \d+ vehicles/)).toBeVisible();
    }
    await exportDlg.getByRole('button', {name: 'Close'}).first().click();

    // Tier A durable: rename stock → Save to PostgreSQL → rename WC again → export durable vs WC
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(card(page, 'pr95-stock')).toBeVisible({timeout: 30_000});
    // WC edit via Bulk edit draft save path is heavy; use PUT then hydrate as Tier-A baseline,
    // then diverge WC with a second in-memory commit through the Collection editor Apply.
    const tierAState = seedGarage({shelbyMode: 'asec'});
    tierAState.cars.find((c) => c.raw.carId === 'pr95-stock').raw.car = 'PR95 Stock (durable Tier A)';
    const wsNow = await page.evaluate(async (apiBase) => (
      await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json()
    ).revision, api.base);
    put = await putWorkspace(page, api.base, tierAState, wsNow);
    expect(put.status).toBe(200);
    puts.length = 0;
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible({timeout: 30_000});
    await expect(page.getByText('PR95 Stock (durable Tier A)')).toBeVisible();
    await expect(page.locator('.save-chip')).toHaveText('Saved', {timeout: 15_000});

    // Make WC dirty without another PUT: Bulk edit rename + Save edited drafts (local commit only)
    await page.getByRole('button', {name: 'Bulk edit', exact: true}).click();
    const stockRow = page.locator('tr', {hasText: 'PR95 Stock (durable Tier A)'});
    await expect(stockRow).toBeVisible();
    // Bulk table uses raw.car as display — editing stars is enough to create a draft, then Save drafts
    await stockRow.locator('input').first().fill('3');
    await page.getByRole('button', {name: 'Save edited drafts'}).click();
    await expect(page.locator('.save-chip')).toHaveText(/Unsaved|Saved/);
    // If still Saved, force dirty by Settings: skip. Prefer Unsaved after local commit.
    // Local commit always dirties relative to last durable ack unless fingerprint matches.
    await expect(page.locator('.save-chip')).toHaveText('Unsaved', {timeout: 10_000});

    await page.getByRole('button', {name: '↓ Export'}).click();
    const dirtyExport = page.getByRole('dialog', {name: /Export/i});
    await expect(dirtyExport).toBeVisible();
    await dirtyExport.getByLabel(/Working copy/i).check();
    await dirtyExport.getByLabel('JSON').click();
    await dirtyExport.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    const wcDl = page.waitForEvent('download');
    await dirtyExport.getByRole('button', {name: 'Confirm export'}).click();
    const wcJson = JSON.parse(await readFile(await (await wcDl).path(), 'utf8'));
    expect(wcJson.schema).toBe('garageledger-export-1');
    expect(wcJson.source).toBe('working_copy');
    const wcStock = wcJson.vehicles.find((v) => v.identity.car_id === 'pr95-stock');
    expect(wcStock.identity.owned_stars).toBe(3);

    await page.getByRole('button', {name: '↓ Export'}).click();
    const durExport = page.getByRole('dialog', {name: /Export/i});
    await durExport.getByLabel(/Durable PostgreSQL snapshot/i).check();
    await durExport.getByLabel('JSON').click();
    await durExport.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    await durExport.getByLabel(/Include detailed speed and nitro/i).check();
    const durableDl = page.waitForEvent('download');
    await durExport.getByRole('button', {name: 'Confirm export'}).click();
    const durableJson = JSON.parse(await readFile(await (await durableDl).path(), 'utf8'));
    expect(durableJson.schema).toBe('garageledger-export-1');
    expect(durableJson.source).toBe('durable');
    const durableStock = durableJson.vehicles.find((v) => v.identity.car_id === 'pr95-stock');
    expect(durableStock.identity.name).toBe('PR95 Stock (durable Tier A)');
    expect(durableStock.identity.owned_stars).toBe(2);
    await writeFile(join(SAMPLES, 'integrated-export-durable.json'), JSON.stringify(durableJson, null, 2));
    await writeFile(join(SAMPLES, 'integrated-export-wc.json'), JSON.stringify(wcJson, null, 2));

    // No export-triggered PUTs after seed counter clear
    expect(puts).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
