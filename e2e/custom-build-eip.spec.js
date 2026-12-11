import {expect, test} from '@playwright/test';
import {empty, ingest} from '../src/model.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KIMERA = 'kimera-evo37';
const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function schedule() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000 * slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 500});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3, credits: 700});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 900});
    rows.push({metric, kind: 'epic', slot: 1, required_stars: 5, credits: 4000});
    rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 4500});
  }
  return rows;
}

function reference() {
  const epic = {top_speed: 2, acceleration: 2, handling: 2, nitro: 2};
  const none = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  return {
    car_id: KIMERA,
    class: 'D',
    release_id: 'asec:fixture',
    max_stars: 5,
    stock_stats: stats(1000, 180),
    no_eip_stats: stats(2761, 194.365),
    max_stats: stats(2895, 195.11),
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        1: {stats: stats(1500, 184), epic: none},
        2: {stats: stats(1800, 186), epic: none},
        3: {stats: stats(2100, 189), epic: none},
        4: {stats: stats(2386, 191.942), epic: none},
        5: {stats: stats(2895, 195.11), epic: epic},
      },
    },
  };
}

function customBuildGarage() {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: KIMERA, car: 'Kimera EVO37 (synthetic)', manualRank: 2844, star: 5, upgStar: 4, locked: false},
    {carId: 'plain', car: 'Plain Example (no reference)', manualRank: 900, star: 2, upgStar: 0, locked: false},
  ]});
  state.catalog = {[KIMERA]: reference()};
  for (const car of state.cars) {
    const identity = state.catalog[car.raw.carId];
    car.class = identity?.class ?? 'D';
    car.maxStars = identity?.max_stars ?? 4;
  }
  return state;
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('Custom Build sheet: presets, EIP chips, collapsed estimate, and cancel without mutation', async ({page, baseURL}) => {
  test.setTimeout(120_000);
  const state = customBuildGarage();
  const writes = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (route.request().method() !== 'GET') writes.push(route.request().method() + ' ' + url.pathname);
    if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (url.pathname === '/auth/me') return route.fulfill({json: {
      authenticated: true, account: {id: 'offline', username: 'offline_fixture'}, ownerKey: 'account:offline', csrfToken: 'fixture',
    }});
    if (url.pathname === '/workspace') return route.fulfill({json: {revision: 3, state}});
    return route.fulfill({status: 404, json: {}});
  });

  await page.goto('/app/garage');
  const card = page.locator('article.vehicle-card', {hasText: 'Kimera EVO37'});
  await expect(card).toBeVisible();
  await expect(card.getByLabel('Class D')).toBeVisible();
  await card.getByRole('button', {name: 'Edit', exact: true}).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', {name: /Kimera EVO37/})).toBeVisible();
  await expect(dialog.locator('.cb-subtitle')).toContainText('Class D');
  await expect(dialog.getByRole('button', {name: 'Blueprint progression', exact: true})).toBeVisible();

  // Player presets from playerPresetOptions.
  const presets = dialog.getByRole('group', {name: 'Player presets'});
  for (const name of [
    'Stock',
    'Regular upgrades maxed at current stars',
    'Maxed with custom EIPs',
    'Fully upgraded at current stars',
    'Full gold-max',
    'Advanced configuration',
  ]) {
    await expect(presets.getByRole('button', {name, exact: true})).toBeVisible();
  }

  // Observed performance prefilled from the import rank, with a disclosed source.
  await expect(dialog.getByLabel('Observed rank')).toHaveValue('2844');
  await expect(dialog.getByText('Import rank (manualRank)')).toBeVisible();

  // Estimate is off by default; reference details start collapsed.
  const reference_ = dialog.locator('details.cb-reference');
  await expect(reference_).not.toHaveAttribute('open', '');
  await reference_.locator('summary').click();
  const estimate = dialog.getByLabel('Show experimental estimate (off by default)');
  await expect(estimate).not.toBeChecked();
  await expect(dialog.locator('.cb-estimate-note')).toHaveCount(0);

  // Maxed with custom EIPs: independent EIP editors; unknown is not zero.
  await presets.getByRole('button', {name: 'Maxed with custom EIPs', exact: true}).click();
  await expect(dialog.getByLabel('Top speed EIP count')).toHaveValue('');
  await dialog.getByLabel('Top speed EIP count').fill('1');
  await expect(dialog.getByLabel('Top speed EIP slot 1: installed')).toBeVisible();
  await expect(dialog.getByLabel('Top speed EIP slot 2: missing')).toBeVisible();
  await expect(dialog.getByLabel('Acceleration EIP slot 1: unknown')).toBeVisible();
  // Observed fields are untouched by EIP edits.
  await expect(dialog.getByLabel('Observed rank')).toHaveValue('2844');
  const speed = dialog.locator('[data-attribute="top_speed"]');
  await expect(speed.getByLabel('Observed top speed (mph)')).toHaveValue('');

  // Freshness checkbox gates parts + stats.
  await dialog.getByLabel('Observed top speed (mph)').fill('193.5');
  const saveBoth = dialog.getByRole('button', {name: 'Save parts + confirmed stats', exact: true});
  await expect(saveBoth).toBeDisabled();
  await dialog.getByLabel('I confirm these values were freshly observed in-game for this configuration.').check();
  await expect(saveBoth).toBeEnabled();
  await expect(dialog.getByRole('button', {name: 'Save parts only', exact: true})).toBeEnabled();

  // Cancel writes nothing.
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toEqual([]);

  // Re-open on mobile: the draft was discarded and the row fits without horizontal scrolling.
  await page.setViewportSize({width: 390, height: 844});
  await card.getByRole('button', {name: 'Edit', exact: true}).click();
  const again = page.getByRole('dialog');
  const mobileSpeed = again.locator('[data-attribute="top_speed"]');
  await expect(mobileSpeed.getByLabel('Observed top speed (mph)')).toHaveValue('');
  await expect(mobileSpeed.getByLabel('Top speed EIP count')).toHaveValue('');
  expect(await mobileSpeed.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a car without a catalog reference disables reference-gated presets with a reason', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const state = customBuildGarage();
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (url.pathname === '/auth/me') return route.fulfill({json: {
      authenticated: true, account: {id: 'offline', username: 'offline_fixture'}, ownerKey: 'account:offline', csrfToken: 'fixture',
    }});
    if (url.pathname === '/workspace') return route.fulfill({json: {revision: 3, state}});
    return route.fulfill({status: 404, json: {}});
  });
  await page.goto('/app/garage');
  await page.locator('article.vehicle-card', {hasText: 'Plain Example'}).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  const presets = dialog.getByRole('group', {name: 'Player presets'});
  await expect(presets.getByRole('button', {name: 'Maxed with custom EIPs', exact: true})).toBeDisabled();
  await expect(presets.getByRole('button', {name: 'Full gold-max', exact: true})).toBeDisabled();
  await expect(dialog.locator('.cb-preset-reasons')).toContainText('Reference missing');
  await expect(dialog.getByLabel('Observed rank')).toHaveValue('900');
});
