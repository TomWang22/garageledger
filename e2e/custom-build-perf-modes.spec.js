/**
 * Performance source modes + reference-calculated rank screenshots.
 * Fixture leaves performance_source unset so the first-open chooser is exercised;
 * Calculated panels appear only after an explicit radio click.
 * Synthetic fixtures only; never writes a real account workspace.
 */
import {expect, test} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {empty, ingest} from '../src/model.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const CAR = 'rank-demo';
const SCREENSHOTS = process.env.GL_CUSTOM_BUILD_SCREENSHOTS || '';
const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function regularRows() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000 * slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 500});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3, credits: 700});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 900});
    rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
    rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
  }
  return rows;
}

/**
 * Mirrors real post-PR52 workspace schema: rank_effects present, rank_stages absent.
 * Baseline path: no-EIP 2761 + 1×30 epic = 2791.
 */
function demoReference() {
  const none = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  const pattern = (stage, common, rare, epicCount) => ({
    stage,
    common: {top_speed: common, acceleration: common, handling: common, nitro: common},
    rare: {top_speed: rare, acceleration: rare, handling: rare, nitro: rare},
    epic: {top_speed: epicCount, acceleration: epicCount, handling: epicCount, nitro: epicCount},
  });
  const rank_effects = Object.fromEntries(METRICS.map((attribute) => [
    attribute,
    {common: 5, rare: 15, epic: 30},
  ]));
  return {
    car_id: CAR,
    class: 'B',
    release_id: 'asec:fixture',
    max_stars: 5,
    stock_stats: stats(1000, 180),
    no_eip_stats: stats(2761, 194.365),
    max_stats: stats(2895, 195.11),
    rank_effects,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: regularRows(),
      star_profiles: {
        1: {...pattern(1, 1, 0, 0), stats: stats(1500, 184), epic: none},
        2: {...pattern(2, 1, 1, 0), stats: stats(1800, 186), epic: none},
        3: {...pattern(3, 2, 1, 0), stats: stats(2100, 189), epic: none},
        4: {...pattern(4, 2, 1, 1), stats: stats(2386, 191.942), epic: {...none, top_speed: 1}},
        5: {...pattern(5, 2, 1, 2), stats: stats(2895, 195.11)},
      },
      rank_effects,
      stock_stats: stats(1000, 180),
      no_eip_stats: stats(2761, 194.365),
      max_stats: stats(2895, 195.11),
    },
  };
}

function garageState() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: CAR,
      car: 'Rank Demo GT (synthetic)',
      manualRank: 2500,
      star: 5,
      upgStar: 5,
      locked: false,
      topSpeed: 188.5,
      acceleration: 55.2,
      handling: 48.1,
      nitro: 33.4,
    }],
  });
  state.catalog = {[CAR]: demoReference()};
  for (const car of state.cars) {
    car.maxStars = 5;
    car.parts = Object.fromEntries(METRICS.map((attribute) => [attribute, {
      stage: 5,
      common: 2,
      rare: 1,
      epic: attribute === 'top_speed' ? 1 : 0,
    }]));
  }
  return state;
}

async function mockApi(page, baseURL, state) {
  const writes = [];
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
  return writes;
}

async function capture(target, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await target.screenshot({path: join(SCREENSHOTS, `${name}.png`)});
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('desktop and mobile: calculated rank, imported values, manual entry', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const writes = await mockApi(page, baseURL, garageState());
  await page.goto('/app/garage');
  await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', {name: 'Rank Demo GT (synthetic)'})).toBeVisible();

  await expect(dialog.getByLabel('Performance source', {exact: true})).toBeVisible();
  // First open: no silent Calculated — every radio stays unchecked until an explicit choice.
  for (const name of ['Calculated', 'Imported', 'Manual']) {
    await expect(dialog.getByRole('radio', {name})).toHaveAttribute('aria-checked', 'false');
  }
  await expect(dialog.getByRole('region', {name: 'Build summary'})).toHaveCount(0);
  await expect(dialog.getByText(/Choose a performance source to continue/i)).toBeVisible();

  await dialog.getByRole('radio', {name: 'Calculated'}).click();
  await expect(dialog.getByRole('radio', {name: 'Calculated'})).toHaveAttribute('aria-checked', 'true');
  const summary = dialog.getByRole('region', {name: 'Build summary'});
  const calculator = dialog.getByRole('region', {name: 'Attribute calculator'});
  await expect(summary).toBeVisible();
  await expect(summary.getByLabel('Planning estimates (≈)')).toBeChecked();
  await expect(summary.locator('[data-summary="rank"]')).toHaveText(/\d+/);
  await expect(calculator).toBeVisible();
  await capture(dialog, 'pr55-desktop-calculated-summary');

  await dialog.getByRole('radio', {name: 'Imported'}).click();
  await expect(dialog.getByRole('radio', {name: 'Imported'})).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('region', {name: 'Build summary'})).toHaveCount(0);
  await expect(dialog.getByRole('region', {name: 'Attribute calculator'})).toHaveCount(0);
  const imported = dialog.getByRole('region', {name: 'Imported performance'});
  await expect(imported).toContainText('Imported performance (historical)');
  await expect(imported).toContainText('2,500');
  await expect(imported).toContainText('Refresh / reconcile via Import & Review');
  await expect(imported).toContainText('Historical import snapshot');
  await expect(imported).toContainText('independent of draft');
  await expect(imported.getByRole('group', {name: 'Import configuration'})).toBeVisible();
  await capture(dialog, 'pr55-desktop-imported');

  await dialog.getByRole('radio', {name: 'Manual'}).click();
  await expect(dialog.getByRole('radio', {name: 'Manual'})).toHaveAttribute('aria-checked', 'true');
  await dialog.getByLabel('Manual rank').fill('3010');
  await dialog.getByLabel('Manual top_speed_mph').fill('190.5');
  await expect(dialog.getByLabel('Manual acceleration')).toHaveValue('');
  await capture(dialog, 'pr55-desktop-manual');

  await dialog.getByRole('radio', {name: 'Calculated'}).click();
  await expect(dialog.getByRole('region', {name: 'Build summary'})).toBeVisible();
  await expect(dialog.getByRole('region', {name: 'Attribute calculator'})).toBeVisible();
  expect(writes).toEqual([]);

  await page.setViewportSize({width: 390, height: 844});
  await dialog.getByLabel('Performance source', {exact: true}).scrollIntoViewIfNeeded();
  await expect(dialog.getByLabel('Performance source mode')).toBeVisible();
  await dialog.getByRole('radio', {name: 'Calculated'}).click();
  await capture(page, 'pr55-mobile-calculated');
  await dialog.getByRole('radio', {name: 'Imported'}).click();
  await dialog.getByLabel('Performance source', {exact: true}).scrollIntoViewIfNeeded();
  await capture(page, 'pr55-mobile-imported');
  await dialog.getByRole('radio', {name: 'Manual'}).click();
  await dialog.getByRole('group', {name: 'Manual performance'}).scrollIntoViewIfNeeded();
  await capture(page, 'pr55-mobile-manual');
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  expect(writes).toEqual([]);
});
