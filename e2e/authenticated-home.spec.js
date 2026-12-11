import {expect, request as playwrightRequest, test} from '@playwright/test';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const API_URL = process.env.GL_API_URL || 'http://127.0.0.1:8791';
const CREDENTIALS_FILE = process.env.GL_VISUAL_CREDENTIALS_FILE || '';
const SCREENSHOT_DIR = process.env.PR39_SCREENSHOT_DIR || '';
const EXPECTED_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const HOME_CARDS = [
  ['My Garage', '/app/garage', 'My Garage'],
  ['Car Compare', '/app/compare', 'Compare'],
  ['Investment Planner', '/app/investment', 'Investment'],
  ['Configuration Center', '/app/garage', 'My Garage'],
  ['Garage Analytics', '/app/overview', 'Analytics'],
  ['Import & Review', '/app/import', 'Import & Review'],
];

function readCredentials(file) {
  const stat = fs.statSync(file);
  if ((stat.mode & 0o077) !== 0) throw new Error('Credential file must be owner-only (mode 0600)');
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(username|password)\s*[:=]\s*(.*?)\s*$/i.exec(line);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1].toLowerCase()] = value;
  }
  if (!values.username || !values.password) throw new Error('Credential file is missing username or password');
  return values;
}

const credentials = CREDENTIALS_FILE ? readCredentials(CREDENTIALS_FILE) : null;

// Password fields must never be captured in retry traces.
test.use({trace: 'off'});

async function loginThroughUi(page, requestedPath = '/login') {
  await page.goto(requestedPath);
  await expect(page).toHaveURL(/\/login$/);
  const form = page.locator('.auth-card');
  await form.getByLabel('Username').fill(credentials.username);
  await form.getByLabel('Password', {exact: true}).fill(credentials.password);
  await form.getByRole('button', {name: 'Sign in', exact: true}).click();
}

async function openAccountMenu(page) {
  await page.getByRole('button', {name: /Account menu for/i}).click();
  await expect(page.getByRole('menu', {name: 'Account'})).toBeVisible();
}

async function expectLoadedHome(page) {
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', {name: 'Your garage. Your next move.'})).toBeVisible();
  await expect(page.locator('.home-summary')).toContainText('276 unlocked vehicles', {timeout: 90_000});
  await expect(page.locator('.home-feature-card')).toHaveCount(6);
}

async function authenticatedPage(page, storageState) {
  await page.context().addCookies(storageState.cookies);
}

function candidateFingerprint(state) {
  const candidates = (state?.cars || [])
    .map((car) => ({
      id: car?.raw?.carId,
      revision: car?.revision,
      quickCandidate: car?.quickCandidate ?? null,
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return createHash('sha256').update(JSON.stringify(candidates)).digest('hex');
}

async function workspaceSnapshot(page) {
  const result = await page.evaluate(async (apiUrl) => {
    const response = await fetch(`${apiUrl}/workspace`, {credentials: 'include'});
    return {ok: response.ok, status: response.status, body: await response.json()};
  }, API_URL);
  expect(result.ok, `GET /workspace returned ${result.status}`).toBeTruthy();
  const cars = result.body.state?.cars || [];
  return {
    revision: String(result.body.revision),
    records: cars.length,
    unlocked: cars.filter((car) => car?.active !== false && !car?.raw?.locked).length,
    candidates: cars.filter((car) => car?.quickCandidate).length,
    fingerprint: candidateFingerprint(result.body.state),
  };
}

async function expectPerformance(page, {exact, tracker, available}) {
  const diagnostics = page.locator('details.overview-diagnostics');
  if (await diagnostics.getAttribute('open') === null) await diagnostics.locator('summary').click();
  const performance = page.locator('article.overview-performance');
  await expect(performance).toContainText(`${available} of 276 cars show stats in Auto`);
  await expect(performance.locator('li').filter({hasText: 'Exact reference endpoint'})).toContainText(`${exact}/276`);
  await expect(performance.locator('li').filter({hasText: 'Tracker'})).toContainText(`${tracker}/276`);
}

async function expectNoViewportOverflow(page) {
  const overflow = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

test('signed-out landing stays public and shows no personal tallies', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.landing-title')).toHaveText('GarageLedger');
  await expect(page.getByRole('button', {name: 'Sign in', exact: true}).first()).toBeVisible();
  await expect(page.getByText(/276 unlocked|tw5126|cars show stats in Auto/i)).toHaveCount(0);
});

test.describe('PR #39 authenticated Home acceptance', () => {
  test.skip(!credentials, 'set GL_VISUAL_CREDENTIALS_FILE to the isolated mode-0600 credentials file');

  let authRequest;
  let authState;
  let csrfToken;

  test.beforeAll(async () => {
    authRequest = await playwrightRequest.newContext({baseURL: API_URL});
    const response = await authRequest.post('/auth/login', {data: credentials});
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.ownerKey).toBe(EXPECTED_OWNER);
    csrfToken = body.csrfToken;
    authState = await authRequest.storageState();
  });

  test.afterAll(async () => {
    if (authRequest && csrfToken) {
      await authRequest.post('/auth/logout', {
        data: {},
        headers: {'X-CSRF-Token': csrfToken},
      });
    }
    await authRequest?.dispose();
  });

  test('signed-in landing keeps Option A and Open Home enters the six-card hub', async ({page}) => {
    await authenticatedPage(page, authState);
    await page.goto('/');
    await expect(page.locator('.landing-title')).toHaveText('GarageLedger');
    await expect(page.getByRole('button', {name: 'Open Home', exact: true}).first()).toBeVisible();
    await expect(page.getByText(/276 unlocked|cars show stats in Auto/i)).toHaveCount(0);
    await page.getByRole('button', {name: 'Open Home', exact: true}).first().click();
    await expectLoadedHome(page);
  });

  test('login without a return opens Home; account menu opens Settings and logs out', async ({page}) => {
    await loginThroughUi(page);
    await expectLoadedHome(page);
    await openAccountMenu(page);
    await page.getByRole('menuitem', {name: 'Profile & password'}).click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Security', exact: true})).toBeVisible();
    await openAccountMenu(page);
    await page.getByRole('menuitem', {name: 'Log out'}).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.landing-title')).toHaveText('GarageLedger');
    await expect(page.getByRole('button', {name: 'Sign in', exact: true}).first()).toBeVisible();
  });

  test('signed-out app deep link returns to Compare after login', async ({page}) => {
    await loginThroughUi(page, '/app/compare');
    await expect(page).toHaveURL(/\/app\/compare$/);
    await expect(page.getByRole('heading', {name: 'Compare', level: 1})).toBeVisible();
    await openAccountMenu(page);
    await page.getByRole('menuitem', {name: 'Log out'}).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('cards, global nav, history, refresh, and keyboard activation preserve routes', async ({page}) => {
    await authenticatedPage(page, authState);
    await page.goto('/app');
    await expectLoadedHome(page);
    const nav = page.getByRole('navigation', {name: 'Garage sections'});
    await expect(nav.getByRole('button', {name: 'Home', exact: true})).toHaveAttribute('aria-current', 'page');

    for (const [card, pathname, heading] of HOME_CARDS) {
      await page.getByRole('button', {name: `Open ${card}`, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`${pathname.replaceAll('/', '\\/')}$`));
      await expect(page.getByRole('heading', {name: heading, level: 1})).toBeVisible();
      await expect(nav.getByRole('button', {name: heading === 'Analytics' ? 'Analytics' : heading, exact: true}))
        .toHaveAttribute('aria-current', 'page');
      if (card === 'Configuration Center') {
        await expect(page.getByRole('button', {name: 'Completion', exact: true})).toHaveClass(/active/);
        await expect(page.getByRole('heading', {name: 'Garage completion'})).toBeVisible();
      }
      if (card === 'Garage Analytics') {
        await expect(page.getByRole('heading', {name: 'By class'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Configuration review'})).toBeVisible();
        await expect(page.getByRole('heading', {name: 'Performance data'})).toBeHidden();
        await page.locator('details.overview-diagnostics summary').click();
        await expect(page.getByRole('heading', {name: 'Performance data'})).toBeVisible();
      }
      await nav.getByRole('button', {name: 'Home', exact: true}).click();
      await expectLoadedHome(page);
    }

    await nav.getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page).toHaveURL(/\/app\/garage$/);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/garage$/);
    await expect(page.getByRole('heading', {name: 'My Garage', level: 1})).toBeVisible();
    await nav.getByRole('button', {name: 'Home', exact: true}).click();
    await nav.getByRole('button', {name: 'Compare', exact: true}).click();
    await page.goBack();
    await expect(page).toHaveURL(/\/app$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/app\/compare$/);

    await nav.getByRole('button', {name: 'Home', exact: true}).click();
    const firstCard = page.getByRole('button', {name: 'Open My Garage', exact: true});
    await page.evaluate(() => document.activeElement?.blur());
    for (let attempt = 0; attempt < 20; attempt++) {
      await page.keyboard.press('Tab');
      if (await firstCard.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(firstCard).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app\/garage$/);

    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/app');
    const menuToggle = page.getByRole('button', {name: 'Toggle primary navigation'});
    await expect(menuToggle).toHaveAttribute('aria-expanded', 'false');
    await menuToggle.click();
    await expect(menuToggle).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Compare', exact: true}).click();
    await expect(page).toHaveURL(/\/app\/compare$/);
    await expect(menuToggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('catalog policy tallies persist without candidate mutation', async ({page}) => {
    await authenticatedPage(page, authState);
    await page.goto('/app');
    await expectLoadedHome(page);
    const baseline = await workspaceSnapshot(page);
    const policyKey = `garageledger.ui.catalogPolicy.v1:${EXPECTED_OWNER}`;
    expect(baseline).toMatchObject({records: 300, unlocked: 276, candidates: 263});
    const homePolicy = page.getByLabel('Home reference catalog policy');

    await homePolicy.selectOption('merged_strict');
    expect(await page.evaluate((key) => localStorage.getItem(key), policyKey)).toBe('merged_strict');
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Analytics', exact: true}).click();
    await expectPerformance(page, {exact: 216, tracker: 49, available: 265});
    await page.reload();
    await expectPerformance(page, {exact: 216, tracker: 49, available: 265});
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Investment', exact: true}).click();
    await expect(page.getByLabel('Investment catalog policy')).toHaveValue('merged_strict');
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.getByLabel('Collection reference catalog policy')).toHaveValue('merged_strict');

    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Home', exact: true}).click();
    await homePolicy.selectOption('asec_only');
    await page.reload();
    await expect(page.getByLabel('Home reference catalog policy')).toHaveValue('asec_only');
    expect(await page.evaluate((key) => localStorage.getItem(key), policyKey)).toBe('asec_only');
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Analytics', exact: true}).click();
    await expectPerformance(page, {exact: 227, tracker: 49, available: 276});
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Investment', exact: true}).click();
    await expect(page.getByLabel('Investment catalog policy')).toHaveValue('asec_only');
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.getByLabel('Collection reference catalog policy')).toHaveValue('asec_only');

    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Home', exact: true}).click();
    await homePolicy.selectOption('merged_strict');
    await expect(homePolicy).toHaveValue('merged_strict');
    const after = await workspaceSnapshot(page);
    expect(after).toEqual(baseline);
  });

  test('captures desktop, tablet, and mobile visual acceptance', async ({browser, page}, testInfo) => {
    test.skip(!SCREENSHOT_DIR, 'set PR39_SCREENSHOT_DIR to capture visual acceptance');
    fs.mkdirSync(SCREENSHOT_DIR, {recursive: true});
    const baseURL = testInfo.project.use.baseURL;
    const signedOutContext = await browser.newContext({baseURL});
    const signedOut = await signedOutContext.newPage();
    await authenticatedPage(page, authState);

    const viewports = [
      ['desktop-1280', {width: 1280, height: 900}],
      ['tablet-768', {width: 768, height: 1024}],
      ['mobile-390', {width: 390, height: 844}],
    ];

    for (const [label, viewport] of viewports) {
      await signedOut.setViewportSize(viewport);
      await signedOut.goto('/');
      await expect(signedOut.locator('.landing-title')).toHaveText('GarageLedger');
      await expectNoViewportOverflow(signedOut);
      await signedOut.screenshot({
        path: path.join(SCREENSHOT_DIR, `${label}-landing-signed-out.png`),
        animations: 'disabled',
      });

      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByRole('button', {name: 'Open Home', exact: true}).first()).toBeVisible();
      await expectNoViewportOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${label}-landing-signed-in.png`),
        animations: 'disabled',
      });

      await page.goto('/app');
      await expectLoadedHome(page);
      await page.getByLabel('Home reference catalog policy').selectOption('asec_only');
      await expectNoViewportOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${label}-home.png`),
        animations: 'disabled',
      });

      await page.goto('/app/overview');
      await expectPerformance(page, {exact: 227, tracker: 49, available: 276});
      await expectNoViewportOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${label}-analytics.png`),
        animations: 'disabled',
      });

      await page.goto('/app/garage');
      await expect(page.getByLabel('Collection reference catalog policy')).toHaveValue('asec_only');
      await expect(page.locator('.vehicle-card').first()).toBeVisible({timeout: 90_000});
      await expectNoViewportOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${label}-my-garage.png`),
        animations: 'disabled',
      });
    }

    await signedOutContext.close();
  });
});
