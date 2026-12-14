/**
 * PR #81: Estimated cross-star EIP contribution — Devel Sixteen mandatory UI acceptance.
 * Offline route-mock (no writes). Screenshots when GL_PR81_SCREENSHOTS=<dir>.
 */
import {expect, test} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {empty, ingest} from '../src/model.js';

const DEVEL = 'devel-sixteen';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const PR_EPIC = [7, 22, 10, 14];
const EIP_CREDITS = 540_000;
const SCREENSHOTS = process.env.GL_PR81_SCREENSHOTS || '';

const mph = (kmh) => kmh / 1.609344;
const stats = (rank, tsKmh, acc, hand, nit, star) => ({
  rank,
  top_speed_mph: mph(tsKmh),
  acceleration: acc,
  handling: hand,
  nitro: nit,
  star,
});

function regularRows() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 12; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: slot <= 6 ? 1 : 5, credits: 1000});
    }
    for (let slot = 1; slot <= 8; slot++) {
      rows.push({metric, kind: 'common', slot, required_stars: 1, credits: 30_000});
    }
    for (let slot = 1; slot <= 4; slot++) {
      rows.push({metric, kind: 'rare', slot, required_stars: 1, credits: 60_000});
    }
    for (let slot = 1; slot <= 4; slot++) {
      rows.push({
        metric,
        kind: 'epic',
        slot,
        required_stars: slot <= 2 ? 5 : 6,
        credits: EIP_CREDITS,
      });
    }
  }
  return rows;
}

function develReference() {
  const epic5 = {top_speed: 2, acceleration: 2, handling: 2, nitro: 2};
  const epic6 = {top_speed: 4, acceleration: 4, handling: 4, nitro: 4};
  const none = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  const owned = stats(5038, 555.4, 80.45, 54.58, 35.78, 5);
  const maxFull = stats(5255, 556.5, 81.38, 56.38, 38.47, 6);
  const maxNo = stats(5043, 555.7, 80.38, 54.46, 36.19, 6);
  const rank_effects = Object.fromEntries(METRICS.map((attribute, index) => [
    attribute,
    {common: 10, rare: 15, epic: PR_EPIC[index]},
  ]));
  const costs = regularRows();
  const star_profiles = {
    1: {stats: stats(2000, 540, 70, 40, 25, 1), epic: none, stage: 3, common: 2, rare: 0},
    2: {stats: stats(2500, 545, 72, 42, 27, 2), epic: none, stage: 6, common: 3, rare: 0},
    3: {stats: stats(3000, 548, 74, 45, 29, 3), epic: none, stage: 8, common: 5, rare: 1},
    4: {stats: stats(4000, 552, 76, 48, 32, 4), epic: none, stage: 10, common: 6, rare: 2},
    5: {
      stats: owned,
      epic: epic5,
      stage: 12,
      common: Object.fromEntries(METRICS.map((a) => [a, 8])),
      rare: Object.fromEntries(METRICS.map((a) => [a, 4])),
    },
    6: {
      stats: maxFull,
      no_eip_stats: maxNo,
      epic: epic6,
      stage: 14,
      common: Object.fromEntries(METRICS.map((a) => [a, 10])),
      rare: Object.fromEntries(METRICS.map((a) => [a, 5])),
    },
  };
  return {
    car_id: DEVEL,
    class: 'S',
    provider: 'asec',
    release_id: 'asec:devel-fixture',
    source_speed_unit: 'km/h',
    max_stars: 6,
    stock_stats: stats(1000, 520, 60, 30, 20, 0),
    max_stats: maxFull,
    no_eip_stats: maxNo,
    upgrade_costs_complete: true,
    upgrade_costs: costs,
    star_profiles,
    rank_effects,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: costs,
      star_profiles,
      rank_effects,
      no_eip_stats: maxNo,
      max_stats: maxFull,
      stock_stats: stats(1000, 520, 60, 30, 20, 0),
    },
  };
}

function garageState() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: DEVEL,
      car: 'Devel Sixteen',
      manualRank: 4932,
      star: 5,
      upgStar: 5,
      locked: false,
      performance_source: 'calculated',
    }],
  });
  state.catalog = {[DEVEL]: develReference()};
  const car = state.cars[0];
  car.maxStars = 6;
  car.parts = Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: 12, common: 8, rare: 4, epic: 0,
  }]));
  return state;
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

async function mockApi(page, baseURL, state) {
  const writes = [];
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(`route ${response.status()} ${response.url()}`);
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (route.request().method() !== 'GET') writes.push(`${route.request().method()} ${url.pathname}`);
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
  return {writes, errors};
}

async function capture(locator, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await locator.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

const vehicle = (page) => page.locator(`article.vehicle-card[data-car-id="${DEVEL}"]`);

async function openEditor(page) {
  await vehicle(page).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

function editor(dialog) {
  const row = (attribute) => dialog.locator(`li[data-attribute="${attribute}"]`);
  return {
    summary: dialog.getByRole('region', {name: 'Build summary'}),
    calculator: dialog.getByRole('region', {name: 'Attribute calculator'}),
    row,
    build: (attribute) => row(attribute).locator('[data-field="build"]'),
    gain: (attribute) => row(attribute).locator('[data-field="stat-per-eip"]'),
    remaining: (attribute) => row(attribute).locator('[data-field="stat-gain"]'),
    target: (attribute) => row(attribute).locator('[data-field="target"]'),
    installedMax: (attribute) => row(attribute).locator('.cb-installed-max'),
    increase: (attribute) => row(attribute).getByRole('button', {name: new RegExp(`Increase .* EIPs`)}),
    cancel: dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}),
  };
}

test('Devel 5/6 zero→one→all EIPs: Estimated stats, independent rank, screenshots', async ({page}, testInfo) => {
  test.setTimeout(90_000);
  const state = garageState();
  const {writes, errors} = await mockApi(page, testInfo.project.use.baseURL || 'http://127.0.0.1:5173', state);
  await page.goto('/app/garage');
  await expect(vehicle(page)).toBeVisible();

  const dialog = await openEditor(page);
  const ui = editor(dialog);

  await expect(ui.summary.locator('[data-summary="rank"]')).toHaveText('4,932');
  await expect(ui.summary.locator('[data-summary="remaining-eip-rank"]')).toHaveText('106');
  await expect(ui.summary.locator('[data-summary="remaining-credits"]')).toHaveText(/4[,.]?320[,.]?000/);

  // Zero-EIP reconstructed performance (mph-normalized display of 555.0/79.95/53.62/34.64).
  await expect(ui.build('top_speed')).toContainText('344.9');
  await expect(ui.build('top_speed')).toContainText('Estimated');
  await expect(ui.build('acceleration')).toContainText('79.95');
  await expect(ui.build('acceleration')).toContainText('Estimated');
  await expect(ui.build('handling')).toContainText('53.62');
  await expect(ui.build('handling')).toContainText('Estimated');
  await expect(ui.build('nitro')).toContainText('34.64');
  await expect(ui.build('nitro')).toContainText('Estimated');
  await expect(ui.target('top_speed')).toHaveText('345.1');
  await expect(ui.gain('top_speed')).toContainText('0.1');
  await expect(ui.gain('top_speed')).toContainText('Estimated');
  await expect(ui.remaining('top_speed')).toHaveText('0.2');
  await expect(ui.gain('acceleration')).toContainText('0.25');
  await expect(ui.remaining('acceleration')).toHaveText('0.50');
  await expect(ui.installedMax('top_speed')).toHaveText('0/2');

  await capture(dialog, '01-desktop-devel-zero-eip-estimated');
  await page.setViewportSize({width: 390, height: 844});
  await capture(dialog, '02-mobile-devel-zero-eip-estimated');
  await page.setViewportSize({width: 1440, height: 1000});

  // One Top Speed EIP: 555.2 km/h → 345 mph display; rank +7 → 4,939.
  await ui.increase('top_speed').click();
  await expect(ui.installedMax('top_speed')).toHaveText('1/2');
  await expect(ui.build('top_speed')).toContainText('345');
  await expect(ui.build('top_speed')).toContainText('Estimated');
  await expect(ui.remaining('top_speed')).toHaveText('0.1');
  await expect(ui.build('acceleration')).toContainText('79.95');
  await expect(ui.summary.locator('[data-summary="rank"]')).toHaveText('4,939');
  await capture(dialog, '03-desktop-devel-one-speed-eip');

  for (const attribute of METRICS) {
    while ((await ui.installedMax(attribute).textContent()) !== '2/2') {
      await ui.increase(attribute).click();
    }
  }
  // Full-EIP recovery of owned-star endpoint (no Estimated label).
  await expect(ui.summary.locator('[data-summary="rank"]')).toHaveText('5,038');
  await expect(ui.summary.locator('[data-summary="remaining-eip-rank"]')).toHaveText('0');
  await expect(ui.build('top_speed')).toHaveText('345.1');
  await expect(ui.build('acceleration')).toHaveText('80.45');
  await expect(ui.build('handling')).toHaveText('54.58');
  await expect(ui.build('nitro')).toHaveText('35.78');
  await expect(ui.build('top_speed')).not.toContainText('Estimated');
  await expect(ui.build('acceleration')).not.toContainText('Estimated');
  await expect(ui.target('top_speed')).toHaveText('345.1');
  await expect(ui.remaining('top_speed')).toHaveText('0');
  await capture(dialog, '04-desktop-devel-all-eip-endpoint');

  await ui.cancel.click();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
