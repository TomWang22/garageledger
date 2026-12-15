/**
 * Priority E — Collection card headline + completion tones (disposable).
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556.
 * Screenshots go to GL_PRIORITY_E_SCREENSHOTS (default test-results/priority-e-cards).
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {createEvoConfiguration, setActiveMode, setReferenceSelection} from '../src/evo-configuration.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {empty, ingest} from '../src/model.js';
import {noEipPartsFromReference} from '../src/no-eip-config.js';
import {partsThroughProfile} from '../src/schedule-parts.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('../tests/fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));
const SCREENSHOTS = process.env.GL_PRIORITY_E_SCREENSHOTS || 'test-results/priority-e-cards';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const SHELBY = 'ford-shelby-gt350r';

const PROFILE_STATS = {
  2: {rank: 2200, top_speed_mph: 178.5, acceleration: 74.2, handling: 68.1, nitro: 42.5},
  3: {rank: 2500, top_speed_mph: 180.2, acceleration: 76.0, handling: 71.4, nitro: 46.0},
  4: {rank: 2800, top_speed_mph: 182.6, acceleration: 78.3, handling: 74.9, nitro: 51.2},
};

function kimeraRef(carId) {
  const ref = structuredClone(FIXTURE.catalog_reference);
  ref.car_id = carId;
  for (const [stars, stats] of Object.entries(PROFILE_STATS)) ref.raw.star_profiles[stars].stats = stats;
  return ref;
}

function zeros() {
  return Object.fromEntries(METRICS.map((metric) => [metric, {stage: 0, common: 0, rare: 0, epic: 0}]));
}

function shelbyRef() {
  return {
    car_id: SHELBY,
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

/** One card per completion tone, plus an EVO Tuned car. */
const CASES = [
  {id: 'pe-gold', name: 'Gold-max Kimera', star: 5, upgStar: 5, parts: (ref) => maxPartsFromReference(ref), rank: 3108, tone: 'gold'},
  {id: 'pe-blue', name: 'No-EIP Kimera', star: 5, upgStar: 5, parts: (ref) => noEipPartsFromReference(ref), rank: 2950, tone: 'blue'},
  {id: 'pe-green', name: 'Complete 2★ Kimera', star: 2, upgStar: 2, parts: (ref) => partsThroughProfile(ref, 2, 'all_installed'), rank: 2200, tone: 'green'},
  {id: 'pe-amber', name: 'Partial Kimera', star: 3, upgStar: 2, parts: (ref) => partsThroughProfile(ref, 2, 'all_installed'), rank: 2200, tone: 'amber'},
  {id: 'pe-slate', name: 'Stock Kimera', star: 2, upgStar: 0, parts: () => zeros(), rank: 1545, tone: 'slate'},
  {id: 'pe-unknown', name: 'Historical Kimera', star: 4, upgStar: 3, parts: () => undefined, manualRank: 2400, tone: 'unknown'},
];

function seedGarage() {
  const catalog = {};
  const imports = CASES.map((c) => ({
    carId: c.id, car: c.name, locked: false, star: c.star, upgStar: c.upgStar, evo: false, oc: false,
    ...(c.manualRank ? {manualRank: c.manualRank} : {}),
  }));
  imports.push({carId: SHELBY, car: 'Ford Shelby GT350R', locked: false, star: 4, upgStar: 4, evo: true, class: 'B'});
  const state = ingest(empty(), {a9garage_export: 1, cars: imports});
  for (const c of CASES) {
    const ref = kimeraRef(c.id);
    catalog[c.id] = ref;
    const car = state.cars.find((row) => row.raw.carId === c.id);
    car.maxStars = ref.max_stars;
    const parts = c.parts(ref);
    if (parts) car.parts = parts;
    if (c.rank) {
      const stats = c.star === 2 && c.upgStar === 0 ? ref.stock_stats : (PROFILE_STATS[c.upgStar] || ref.max_stats);
      car.raw.performance_source = 'manual';
      car.raw.manual_performance = {
        ...stats,
        rank: c.rank,
        configuration_revision: car.revision ?? 0,
      };
    }
  }
  let evo = createEvoConfiguration({carId: SHELBY, catalogCapability: true, historicalRawEvo: true, unlock: 'unlocked'});
  evo = setActiveMode(evo, 'evo');
  evo = setReferenceSelection(evo, {provider: 'asec', mode: 'asec_only', car_id: SHELBY, version: null, release_id: '42'});
  const shelby = state.cars.find((row) => row.raw.carId === SHELBY);
  catalog[SHELBY] = shelbyRef();
  shelby.class = 'B';
  shelby.maxStars = 4;
  shelby.parts = Object.fromEntries(METRICS.map((metric) => [metric, {stage: 4, common: 4, rare: 4, epic: 1}]));
  shelby.evo_configuration = evo;
  shelby.raw.performance_source = 'manual';
  shelby.raw.manual_performance = {
    rank: 3048, top_speed_mph: 186.9, acceleration: 76.56, handling: 65.97, nitro: 63.93,
    configuration_revision: shelby.revision,
  };
  state.catalog = catalog;
  return state;
}

async function unshadowPublicCatalog(pool) {
  for (const table of ['evo_parts', 'car_versions', 'catalog_releases', 'cars']) {
    await pool.query(`ALTER TABLE IF EXISTS ${table} RENAME TO gl_priority_e_shadow_${table}`);
  }
}

const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function capture(locator, name) {
  await mkdir(SCREENSHOTS, {recursive: true});
  // Keep the sticky app header from overlapping the top of the card.
  await locator.evaluate((el) => {
    el.scrollIntoView({block: 'start'});
    window.scrollBy(0, -96);
  });
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('disposable: Collection cards lead with rank and evidence-based completion tones', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);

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
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-priority-e',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`pe_${randomBytes(4).toString('hex')}`);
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
    }, {apiBase: api.base, state: seedGarage()});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await expect(card(page, 'pe-gold')).toBeVisible({timeout: 20_000});

    for (const c of CASES) {
      const vehicle = card(page, c.id);
      const headline = vehicle.locator('.vehicle-rank-headline');
      await expect(vehicle).toHaveAttribute('data-completion-tone', c.tone);
      await expect(headline).toHaveAttribute('data-rank-mode', 'standard');
      await expect(vehicle.locator('[data-stat="rank"]')).toHaveCount(1);
      await expect(vehicle.locator('.vehicle-completion-chip')).toBeVisible();
      // Headline sits above the artwork.
      const first = await vehicle.evaluate((el) => el.firstElementChild?.className);
      expect(first).toBe('vehicle-rank-headline');
      await expect(vehicle.locator('.stat-display .vehicle-stat')).toHaveCount(4);
    }

    await expect(card(page, 'pe-gold').locator('.vehicle-completion-chip')).toHaveText('Gold-max complete');
    await expect(card(page, 'pe-blue').locator('.vehicle-completion-chip')).toHaveText('Max stars · EIPs not installed');
    await expect(card(page, 'pe-green').locator('.vehicle-completion-chip')).toHaveText('Complete at 2★');
    await expect(card(page, 'pe-green').locator('.vehicle-rank-target')).toHaveText('/ 2,200');
    await expect(card(page, 'pe-green').locator('.vehicle-rank-target')).not.toHaveText('/ 3,108');
    await expect(card(page, 'pe-amber').locator('.vehicle-completion-chip')).toHaveText('Partial · upgraded through 2★');
    await expect(card(page, 'pe-amber').locator('.vehicle-rank-detail')).toContainText('300 to full 3★');
    await expect(card(page, 'pe-slate').locator('.vehicle-completion-chip')).toHaveText('Stock');
    await expect(card(page, 'pe-unknown').locator('.vehicle-rank-detail')).toContainText('Remaining withheld');

    const shelby = card(page, SHELBY);
    await expect(shelby.locator('.vehicle-rank-headline')).toHaveAttribute('data-rank-mode', 'evo');
    await expect(shelby.locator('[data-stat="rank"] b')).toHaveText('3,048');
    await expect(shelby.locator('.vehicle-rank-label')).toHaveText('Tuned rank');
    await expect(shelby.locator('.vehicle-evo-mode')).toHaveAttribute('data-evo-mode', 'evo');
    // Wait for the lazy EVO reference row — withheld copy also contains "Original gold-max".
    await expect(shelby.locator('.vehicle-rank-detail')).toContainText('Original gold-max 2,548', {timeout: 30_000});
    await expect(shelby.locator('.vehicle-rank-headline [data-delta-vs="gold-max"]')).toContainText('+500');
    await expect(shelby).not.toContainText(/max(imum)? EVO|EVO max/i);
    const headlineHeights = await page.locator('.vehicle-rank-headline').evaluateAll(
      (nodes) => nodes.map((el) => Math.round(el.getBoundingClientRect().height)),
    );
    expect(new Set(headlineHeights).size, `headline heights ${headlineHeights}`).toBe(1);

    const grid = page.locator('.cards.collection-grid');
    await capture(grid, '01-desktop-grid');
    for (const id of ['pe-gold', 'pe-blue', 'pe-green', 'pe-amber', 'pe-slate', 'pe-unknown', SHELBY]) {
      await capture(card(page, id), `02-card-${id}`);
    }
    const gridTops = await page.locator('.cards.collection-grid > .vehicle-card').evaluateAll(
      (cards) => cards.map((el) => el.querySelector('.vehicle-artwork')?.getBoundingClientRect().top),
    );
    // Cards in one row keep their artwork on the same line.
    expect(new Set(gridTops.slice(0, 3).map(Math.round)).size).toBe(1);

    await page.setViewportSize({width: 390, height: 844});
    await capture(card(page, 'pe-green'), '03-mobile-green');
    await capture(card(page, SHELBY), '04-mobile-evo');

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
