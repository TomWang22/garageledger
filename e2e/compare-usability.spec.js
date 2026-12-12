import {expect, test} from '@playwright/test';
import {join} from 'node:path';
import {empty, ingest, save} from '../src/model.js';

const roster = [
  {id: 'bmw-i8-roadster', name: 'BMW i8 Roadster', cls: 'D', rank: 2100, speed: 185},
  {id: 'acura-2017-nsx', name: 'Acura NSX', cls: 'C', rank: 2500, speed: 200},
  {id: 'apollo-ie', name: 'Apollo IE', cls: 'B', rank: 3200, speed: 215},
  {id: 'ferrari-sf90-stradale', name: 'Ferrari SF90 Stradale', cls: 'A', rank: 3750, speed: 230},
  {id: 'bugatti-chiron', name: 'Bugatti Chiron', cls: 'S', rank: 4300, speed: 250},
  {id: 'ferrari-f80', name: 'Ferrari F80', cls: 'S', manualRank: 3900},
];

function fixtureGarage() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: roster.map(({id, name, manualRank}) => ({
      carId: id, car: name, locked: false, star: 3, upgStar: 0, manualRank,
    })),
  });
  return roster.reduce((garage, {id, cls, rank, speed}, i) => {
    if (rank == null) {
      Object.assign(garage.cars.find((car) => car.raw.carId === id), {class: cls, maxStars: 6});
      return garage;
    }
    return save(garage, id, {
      rank, top_speed_mph: speed, acceleration: 62 + i * 5, handling: 64 - i * 2,
      nitro: 50 + i * 3, stars: 3, maxStars: 6, class: cls,
    }, true);
  }, state);
}

for (const [device, viewport] of [
  ['desktop', {width: 1440, height: 900}],
  ['mobile', {width: 390, height: 844}],
]) {
  test(`multi-car Compare from Collection through Cards, Table and Heatmap (${device})`, async ({page, baseURL}) => {
    const state = fixtureGarage();
    const writes = [];
    await page.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === new URL(baseURL).origin) return route.continue();
      if (request.method() !== 'GET') {
        writes.push(`${request.method()} ${url.pathname}`);
        return route.abort();
      }
      if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
      if (url.pathname === '/auth/me') return route.fulfill({json: {
        authenticated: true, account: {id: 'compare-fixture', username: 'compare_fixture'},
        ownerKey: 'account:compare-fixture', csrfToken: 'fixture',
      }});
      if (url.pathname === '/workspace') return route.fulfill({json: {revision: 1, state}});
      return route.fulfill({status: 404, json: {}});
    });

    await page.setViewportSize(viewport);
    const screenshotDir = process.env.GL_COMPARE_SCREENSHOTS;
    async function checkLayout(name) {
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(widths[0], `${device} ${name} page overflow`).toBeLessThanOrEqual(widths[1] + 1);
      if (screenshotDir) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path: join(screenshotDir, `${device}-${name}.png`), animations: 'disabled', fullPage: true});
      }
    }

    await page.goto('/app/garage');
    const collection = page.locator('.collection-grid .vehicle-card');
    const toolbar = page.locator('.collection-toolbar');
    await expect(collection).toHaveCount(roster.length);
    await expect(toolbar.getByRole('button', {name: 'Compare selected (0)'})).toBeDisabled();
    for (const {id} of roster.slice(0, 2)) {
      const card = collection.and(page.locator(`[data-car-id="${id}"]`));
      const toggle = card.getByRole('button', {name: 'Compare', exact: true});
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    const compareSelected = toolbar.getByRole('button', {name: 'Compare selected (2)'});
    await expect(compareSelected).toBeEnabled();
    await checkLayout('01-collection-compare-selected');
    await compareSelected.click();
    await expect(page).toHaveURL(/\/app\/compare$/);

    const cards = page.locator('.compare-cards article');
    const rows = page.locator('.compare-table tbody tr');
    const marked = page.locator('[data-baseline=true]');
    const strip = page.getByRole('list', {name: 'Selected vehicles'});
    const views = page.getByRole('group', {name: 'Compare view'});
    const view = (name) => views.getByRole('button', {name, exact: true});
    async function checkCards(count, name) {
      await expect(strip.getByRole('listitem')).toHaveCount(count);
      await expect(page.getByText(`${count} vehicles selected`, {exact: true})).toBeVisible();
      await expect(view('Cards')).toHaveAttribute('aria-pressed', 'true');
      await expect(cards).toHaveCount(count);
      await checkLayout(name);
    }
    async function addVehicle(index) {
      const {name} = roster[index - 1];
      await page.getByRole('button', {name: 'Add another vehicle', exact: true}).click();
      const search = page.getByRole('combobox', {name: `Vehicle ${index}`, exact: true});
      await search.fill(name);
      await search.press('ArrowDown');
      await search.press('Enter');
      await expect(search).toHaveValue(name);
    }

    await checkCards(2, '02-two-cards');
    await addVehicle(3);
    await checkCards(3, '03-three-cards');
    await addVehicle(4);
    await checkCards(4, '04-four-cards');

    const baseline = roster[2];
    await page.getByLabel('Baseline car').selectOption(baseline.id);
    await expect(page.getByText(`Deltas vs ${baseline.name}`, {exact: true})).toBeVisible();
    await expect(strip.locator('[data-baseline=true]')).toContainText(baseline.name);
    await expect(cards.and(marked)).toContainText('Baseline');
    const speed = cards.locator('[data-stat=top_speed_mph]');
    await expect(speed.getByRole('img', {name: '+15, higher than baseline', exact: true})).toBeVisible();
    await expect(speed.getByRole('img', {name: '-15, lower than baseline', exact: true})).toBeVisible();
    await checkLayout('05-baseline-deltas');

    await addVehicle(5);
    await expect(view('Cards')).toBeDisabled();
    await expect(view('Cards')).toHaveAttribute('aria-pressed', 'false');
    await expect(view('Table')).toHaveAttribute('aria-pressed', 'true');
    await expect(rows).toHaveCount(5);
    await expect(rows.and(marked)).toContainText(baseline.name);
    await checkLayout('06-five-table');

    await addVehicle(6);
    await view('Heatmap').click();
    await expect(view('Heatmap')).toHaveAttribute('aria-pressed', 'true');
    await expect(view('Table')).toHaveAttribute('aria-pressed', 'false');
    await expect(rows).toHaveCount(6);
    await expect(rows.and(marked)).toContainText(baseline.name);
    await expect(rows.locator('.heatplus').first()).toBeVisible();
    await expect(rows.locator('.heatminus').first()).toBeVisible();
    const imported = rows.getByRole('cell').filter({hasText: 'Imported rank: 3,900'});
    await expect(imported.locator('b')).toHaveText('—');
    await expect(imported.getByRole('img')).toHaveCount(0);
    await checkLayout('07-six-heatmap');

    await strip.getByRole('button', {name: `Remove ${baseline.name}`, exact: true}).click();
    await expect(page.getByRole('status').filter({hasText: 'Baseline changed to'})).toBeVisible();
    await expect(rows.and(marked)).not.toContainText(baseline.name);
    await expect(rows).toHaveCount(5);
    expect(writes).toEqual([]);
  });
}
