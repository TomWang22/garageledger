import {expect, test} from '@playwright/test';
import {mkdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {resolveBlueprintProgression} from '../src/blueprint-progression.js';
import {evoRecordedInstalled} from '../src/collection-evo.js';
import {matchesGarageFilters, sortCollectionCars} from '../src/collection-page.js';
import {empty, ingest} from '../src/model.js';

function smallGarage() {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'coupe', car: 'Example Coupe', manualRank: 1800, evo: true},
    {carId: 'gt', car: 'Example GT', manualRank: 3000},
    {carId: 'rally', car: 'Example Rally', star: 4},
    {carId: 'locked', car: 'Locked example', locked: true},
  ].map(c => ({star: 2, upgStar: 0, locked: false, ...c}))});
  for (const car of state.cars) {
    car.class = ['coupe', 'gt'].includes(car.raw.carId) ? 'S' : 'D';
    car.maxStars = 4;
  }
  state.catalogViews = {asec: {coupe: {release_id: 'asec:fixture'}}, a9: {}};
  return state;
}

async function stubGarage(page, baseURL, state) {
  const writes = [];
  // Even when replaying a private snapshot, the browser never contacts an account service.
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
  return writes;
}

test.use({viewport: {width: 1440, height: 900}, trace: 'off'});

test('browse, compare and edit the same sorted roster without writing workspace data', async ({page, baseURL}) => {
  test.setTimeout(150_000);
  const fixture = process.env.GL_COLLECTION_WORKSPACE_FIXTURE;
  const state = fixture ? JSON.parse(readFileSync(fixture, 'utf8')) : smallGarage();
  const roster = state.cars.filter(c => c.active && !c.raw.locked);
  const captureDir = process.env.GL_COLLECTION_TOOLBAR_SCREENSHOTS;
  if (captureDir) mkdirSync(captureDir, {recursive: true, mode: 0o700});
  const capture = async name => {
    if (captureDir) await page.screenshot({path: join(captureDir, `${name}.png`), animations: 'disabled'});
  };
  const writes = await stubGarage(page, baseURL, state);
  const button = name => page.getByRole('button', {name, exact: true});
  const cards = page.locator('.collection-grid article.vehicle-card');
  const table = page.locator('.collection-table');
  const ids = locator => locator.evaluateAll(nodes => nodes.map(n => n.dataset.carId));
  const fits = async () => {
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(widths[0]).toBeLessThanOrEqual(widths[1] + 1);
  };
  await page.goto('/app/garage');
  await expect(cards).toHaveCount(roster.length);
  await expect(page.locator('.save-chip')).toHaveText('Saved');
  const summary = page.locator('.collection-advanced summary');
  await expect(summary).toContainText('Strict merged');
  await expect(page.getByLabel('Collection reference catalog policy')).toBeHidden();
  await fits();
  await capture('01-default-collection');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(button('Refresh…')).toBeVisible();
  await capture('02-advanced-panel');
  await page.getByLabel('Collection reference catalog policy').selectOption('asec_only');
  await summary.click();
  const sClass = roster.filter(c => matchesGarageFilters(c, 'S', '', state.catalogViews.asec));
  await button(`Class S (${sClass.length})`).click();
  const expected = sortCollectionCars(sClass, 'Auto', state.catalogViews.asec, 'garage_rank', 'desc').map(({car}) => car.raw.carId);
  expect(await ids(cards)).toEqual(expected);
  await capture('03-class-s-rank-desc');
  const sInstalled = sClass.filter(evoRecordedInstalled);
  await button(`EVO installed (${sInstalled.length})`).click();
  await expect(cards).toHaveCount(sInstalled.length);
  await capture('04-class-s-evo');
  const reset = button('Reset browsing filters');
  await reset.click();
  const progression = page.getByLabel('Filter by progression');
  await progression.selectOption('bp_ready');
  await expect(cards).toHaveCount(roster.filter(c => resolveBlueprintProgression(c,
    state.catalogViews.asec[c.raw.carId]?.raw?.blueprint_schedule).readyToStarUp).length);
  await capture('05-bp-ready');
  await progression.selectOption('below_maximum');
  await expect(cards).toHaveCount(roster.filter(c => c.raw.star < c.maxStars).length);
  await capture('06-below-maximum');
  await reset.click();
  await expect(summary).toContainText('ASEC-only');
  const allIds = await ids(cards);
  await button('Compact cards').click();
  expect(await ids(cards)).toEqual(allIds);
  await capture('07-compact-cards');
  await button('Table').click();
  expect(await ids(table.locator('tbody tr'))).toEqual(allIds);
  await fits();
  await capture('08-table-desktop');
  const first = table.locator('tbody tr').first();
  await first.getByRole('button', {name: 'Compare'}).click();
  await expect(first.getByRole('button', {name: 'Compare'})).toHaveAttribute('aria-pressed', 'true');
  await first.getByRole('button', {name: 'Edit'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({width, height: 844});
    await fits();
    expect(await page.locator('.collection-table-scroll').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    if (width === 390) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture('09-mobile-toolbar');
      const scroller = page.locator('.collection-table-scroll');
      await scroller.evaluate(el => {
        window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.app-topnav').getBoundingClientRect().height - 8);
        el.scrollLeft = 0;
        el.scrollTop = 0;
      });
      await capture('10-table-mobile');
      await scroller.evaluate(el => {el.scrollLeft = el.scrollWidth;});
      await expect(first.getByRole('button', {name: 'Edit'})).toBeInViewport();
      await capture('11-table-mobile-actions');
    }
  }
  await progression.selectOption('locked_or_key');
  const locked = table.locator('tbody tr').filter({has: page.getByRole('button', {name: 'Compare', disabled: true})}).first();
  await locked.getByRole('button', {name: 'Edit'}).click();
  await expect(page.locator('[data-wallet-id] input:focus')).toHaveCount(1);
  expect(writes).toEqual([]);
});

test('Compare selected opens Compare with visible and hidden selections from Collection', async ({page, baseURL}) => {
  const writes = await stubGarage(page, baseURL, smallGarage());
  const toolbar = page.locator('.collection-toolbar');
  const button = name => toolbar.getByRole('button', {name, exact: true});
  const cards = page.locator('.collection-grid article.vehicle-card');
  await page.goto('/app/garage');
  await expect(button('Compare selected (0)')).toBeDisabled();
  await button('Class S (2)').click();
  const coupe = cards.filter({hasText: 'Example Coupe'}).getByRole('button', {name: 'Compare', exact: true});
  await coupe.click();
  await expect(coupe).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Compare selected (1)')).toBeDisabled();
  await button('Select filtered').click();
  await expect(button('Select filtered')).toBeDisabled();
  await toolbar.getByRole('searchbox', {name: 'Search cars'}).fill('Coupe');
  await expect(cards).toHaveCount(1);
  await expect(toolbar.getByText('1 selected hidden by filters')).toBeVisible();
  await page.setViewportSize({width: 320, height: 844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await button('Compare selected (2)').click();
  await expect(page).toHaveURL(/\/app\/compare$/);
  const selected = page.getByRole('list', {name: 'Selected vehicles'}).getByRole('listitem');
  await expect(selected).toHaveCount(2);
  await expect(selected.filter({hasText: 'Example Coupe'})).toBeVisible();
  await expect(selected.filter({hasText: 'Example GT'})).toBeVisible();

  await page.getByRole('button', {name: 'Toggle primary navigation'}).click();
  await page.getByRole('navigation', {name: 'Garage sections'})
    .getByRole('button', {name: 'My Garage', exact: true}).click();
  await expect(toolbar.getByRole('searchbox', {name: 'Search cars'})).toHaveValue('Coupe');
  await expect(toolbar.getByText('1 selected hidden by filters')).toBeVisible();
  await button('Clear selection').click();
  await expect(button('Compare selected (0)')).toBeDisabled();
  await expect(coupe).toHaveAttribute('aria-pressed', 'false');
  expect(writes).toEqual([]);
});
