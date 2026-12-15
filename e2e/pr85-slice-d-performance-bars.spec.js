/**
 * PR #85 Slice D — Collection performance bars (disposable).
 * Never touches tw5126. Requires GL_DB_PASSWORD + GL_DB_PORT=5556 for PG path;
 * offline mock covers layout + progress affordances.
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
import {partsThroughProfile} from '../src/schedule-parts.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('../tests/fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));
const KIMERA = FIXTURE.catalog_reference.car_id || 'kimera-evo37';
const SCREENSHOTS = process.env.GL_PR85_SCREENSHOTS || '';

function seedGarage() {
  const ref = structuredClone(FIXTURE.catalog_reference);
  // Fixture only publishes stats on max profile; inject a 2★ owned-star target for bars.
  ref.raw.star_profiles[2].stats = {
    rank: 2200,
    top_speed_mph: 178.5,
    acceleration: 74.2,
    handling: 68.1,
    nitro: 42.5,
  };
  const parts = partsThroughProfile(ref, 2, 'all_installed');
  if (!parts) throw new Error('Kimera 2★ package parts unavailable in fixture');
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: KIMERA,
      car: 'Kimera EVO37',
      locked: false,
      star: 2,
      upgStar: 2,
      evo: false,
      oc: false,
      performance_source: 'manual',
    }],
  });
  // Complete 2★ package at owned 2★ (max 5) — fully upgraded at current stars, not gold-max.
  const kimera = state.cars.find((c) => c.raw.carId === KIMERA);
  if (kimera) {
    kimera.parts = parts;
    kimera.maxStars = ref.max_stars ?? 5;
    kimera.raw.performance_source = 'manual';
    kimera.raw.manual_performance = {
      rank: 2100,
      top_speed_mph: 170,
      acceleration: 70,
      handling: 65,
      nitro: 40,
      configuration_revision: kimera.revision ?? 0,
    };
  }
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

test('disposable: Collection bars show completion vs current-star target', async ({page}) => {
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
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr85-slice-d',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `d85_${randomBytes(4).toString('hex')}`;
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
    await expect(card(page, KIMERA)).toBeVisible({timeout: 20_000});

    const kimeraCard = card(page, KIMERA);
    await expect(kimeraCard.locator('.stat-display')).toHaveAttribute('data-completion', 'fully_upgraded_current');
    await expect(kimeraCard.locator('.vehicle-completion-chip')).toHaveText('Complete at 2★');
    await expect(kimeraCard.locator('.vehicle-completion-chip')).toHaveAttribute('data-completion-tone', 'green');
    await expect(kimeraCard.locator('.vehicle-completion-chip')).not.toContainText('Gold-max');
    await expect(kimeraCard.locator('.vehicle-perf-track').first()).toBeVisible();
    await expect(kimeraCard.locator('[data-stat="top_speed_mph"] .vehicle-stat-foot')).toContainText('Target');
    await expect(kimeraCard.locator('[data-stat="top_speed_mph"] b')).not.toHaveText('—');
    await expect(kimeraCard.locator('[data-stat="top_speed_mph"] .vehicle-perf-fill')).toBeVisible();
    await expect(kimeraCard.locator('[data-stat="top_speed_mph"] .vehicle-delta')).toBeVisible();
    await expect(kimeraCard.getByRole('button', {name: 'Compare', exact: true})).toBeVisible();
    await expect(kimeraCard.getByRole('button', {name: 'Edit', exact: true})).toBeVisible();
    await capture(kimeraCard, '01-desktop-fully-upgraded-current');

    await page.setViewportSize({width: 390, height: 844});
    await capture(kimeraCard, '02-mobile-fully-upgraded-current');
    await page.setViewportSize({width: 1440, height: 1000});

    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
