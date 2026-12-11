import {expect, test} from '@playwright/test';
import {empty, ingest} from '../src/model.js';

const session = {
  authenticated: true,
  account: {id: 'scope-fixture', username: 'scope_fixture'},
  ownerKey: 'account:scope-fixture',
  csrfToken: 'fixture',
};

async function stubAccount(page, baseURL) {
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: 'class-d', car: 'Class D fixture', star: 2, upgStar: 0, locked: false, evo: false},
    {carId: 'class-b', car: 'Class B fixture', star: 2, upgStar: 0, locked: false, evo: true},
  ]});
  for (const [index, car] of state.cars.entries()) {
    car.class = ['D', 'B'][index];
    car.maxStars = 4;
  }
  const writes = [];
  let expired = false;
  await page.route('**/*', route => {
    const request = route.request();
    const {origin, pathname} = new URL(request.url());
    if (origin === new URL(baseURL).origin) return route.continue();
    if (pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (pathname === '/auth/me') return route.fulfill({json: expired ? {authenticated: false} : session});
    if (pathname === '/auth/login' && request.method() === 'POST') {
      expired = false;
      return route.fulfill({json: session});
    }
    if (request.method() !== 'GET') writes.push(`${request.method()} ${pathname}`);
    if (pathname === '/workspace' && !expired) return route.fulfill({json: {revision: 1, state}});
    return route.fulfill({status: 404, json: {}});
  });
  return {expire: () => { expired = true; }, writes};
}

function classDChip(page) {
  return page.getByRole('button', {name: 'Clear Analytics filter: Class D · Not recorded gold-max'});
}

async function expectClassDResults(page) {
  await expect(classDChip(page)).toBeVisible();
  await expect(page.locator('.collection-results strong')).toHaveText('1 car');
  await expect(page.getByRole('heading', {name: 'Class D fixture'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Class B fixture'})).toBeHidden();
}

async function openClassDDrillDown(page) {
  await page.goto('/app/overview?fixture=scope');
  await page.getByRole('button', {name: 'Class D · Not recorded gold-max: 1 car', exact: true}).click();
  await expectClassDResults(page);
  return page.url();
}

const localViews = [
  ['EVO-only', async page => {
    await page.getByRole('button', {name: 'EVO installed (1)', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Class D fixture'})).toBeHidden();
  }],
  ['a progression filter', async page => {
    await page.getByLabel('Filter by progression').selectOption('maximum');
    await expect(page.locator('.collection-results strong')).toHaveText('0 cars');
  }],
  ['Blueprint inventory', async page => {
    await page.getByRole('button', {name: 'Blueprint inventory', exact: true}).click();
    await expect(page.locator('.collection-results')).toBeHidden();
  }],
];

for (const [view, changeView] of localViews) {
  test(`same-page Back restores Analytics results after opening ${view}`, async ({page, baseURL}) => {
    const {writes} = await stubAccount(page, baseURL);
    const url = await openClassDDrillDown(page);
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.locator('.collection-results strong')).toHaveText('2 cars');
    await expect(classDChip(page)).toBeHidden();
    await changeView(page);

    await page.goBack();

    await expect(page).toHaveURL(url);
    await expectClassDResults(page);
    expect(writes).toEqual([]);
  });
}

for (const reloadLogin of [false, true]) {
  const extraReload = reloadLogin ? ' and reloading the sign-in page' : '';
  test(`login restores the Analytics destination after session expiry${extraReload}`, async ({page, baseURL}) => {
    const {expire, writes} = await stubAccount(page, baseURL);
    const url = await openClassDDrillDown(page);
    await page.getByLabel('Search cars').fill('Class D');
    await expect(page).toHaveURL(`${url}&search=Class+D`);
    const refinedUrl = page.url();

    expire();
    await page.reload();
    await expect(page).toHaveURL(/\/login\?fixture=scope$/);
    if (reloadLogin) await page.reload();
    const form = page.locator('.auth-card');
    await form.getByLabel('Username').fill('scope_fixture');
    await form.getByLabel('Password', {exact: true}).fill('not-a-real-password');
    await form.getByRole('button', {name: 'Sign in', exact: true}).click();

    await expect(page).toHaveURL(refinedUrl);
    await expectClassDResults(page);
    await expect(page.getByLabel('Search cars')).toHaveValue('Class D');
    expect(writes).toEqual([]);
  });
}
