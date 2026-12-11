import {expect, request as playwrightRequest, test} from '@playwright/test';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {selectCatalog} from '../src/catalog-policy.js';
import {evoRecordedInstalled} from '../src/collection-evo.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {matchesGarageFilters, sortCollectionCars} from '../src/collection-page.js';

const API_URL = process.env.GL_API_URL || 'http://127.0.0.1:8791';
const CREDENTIALS_FILE = process.env.GL_VISUAL_CREDENTIALS_FILE || '';
const SCREENSHOT_DIR = process.env.PR39_COLLECTION_SCREENSHOT_DIR
  || path.resolve('private/hci-audit-2026-12-11/pr39-collection-usability');
const EXPECTED_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const POLICY_KEY = `garageledger.ui.catalogPolicy.v1:${EXPECTED_OWNER}`;
const EXPECTED_EVO_IDS = [
  'acura-2017-nsx',
  'bmw-3-0-csl-hommage',
  'bugatti-chiron',
  'chevrolet-camaro-lt',
  'chevrolet-corvette-zr1',
  'ferrari-enzo-ferrari',
  'ferrari-sf90-stradale',
  'ford-shelby-gt350r',
  'italdesign-zerouno',
  'lamborghini-centenario',
  'lamborghini-murcielago-lp-640-roadster',
  'mclaren-p1',
  'porsche-911-carrera-rs-3-8',
];

function readCredentials(file) {
  const stat = fs.statSync(file);
  if ((stat.mode & 0o077) !== 0) throw new Error('Credential file must be owner-only (mode 0600)');
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(username|password)\s*[:=]\s*(.*?)\s*$/i.exec(line);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1].toLowerCase()] = value;
  }
  if (!values.username || !values.password) throw new Error('Credential file is missing username or password');
  return values;
}

function fingerprint(cars, field) {
  const payload = cars
    .map((car) => [car?.raw?.carId, car?.[field] ?? null])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function snapshotWorkspace(body) {
  const cars = body.state?.cars || [];
  return {
    revision: String(body.revision),
    raw: fingerprint(cars, 'raw'),
    candidates: fingerprint(cars, 'quickCandidate'),
  };
}

function activeCars(state) {
  return (state?.cars || []).filter((car) => car?.active !== false && !car?.raw?.locked);
}

function expectedOrder(cars, catalog, classFilter = 'All', direction = 'desc', groupByClass = false) {
  const filtered = cars.filter((car) => matchesGarageFilters(car, classFilter, '', catalog));
  return sortCollectionCars(filtered, 'Auto', catalog, 'garage_rank', direction, groupByClass)
    .map(({car}) => car.raw.carId);
}

async function cardIds(page) {
  return page.locator('article.vehicle-card').evaluateAll(
    (cards) => cards.map((card) => card.dataset.carId),
  );
}

async function screenshot(page, filename) {
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, filename),
    animations: 'disabled',
  });
}

async function chooseClass(page, name) {
  await page.getByRole('button', {name: new RegExp(`^${name === 'All' ? 'All classes' : `Class ${name}`} \\(`)}).click();
}

const credentials = CREDENTIALS_FILE ? readCredentials(CREDENTIALS_FILE) : null;

// Password fields and authenticated cookies must never be captured in retry traces.
test.use({trace: 'off'});

test.describe('Collection usability acceptance on populated tw5126', () => {
  test.skip(!credentials, 'set GL_VISUAL_CREDENTIALS_FILE to the isolated mode-0600 credentials file');
  test.describe.configure({mode: 'serial'});

  let authRequest;
  let authState;
  let csrfToken;
  let state;
  let cars;
  let asecCatalog;
  let baseline;

  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOT_DIR, {recursive: true});
    authRequest = await playwrightRequest.newContext({baseURL: API_URL});
    const login = await authRequest.post('/auth/login', {data: credentials});
    expect(login.ok()).toBeTruthy();
    const auth = await login.json();
    expect(auth.ownerKey).toBe(EXPECTED_OWNER);
    csrfToken = auth.csrfToken;
    authState = await authRequest.storageState();

    const response = await authRequest.get('/workspace');
    expect(response.ok()).toBeTruthy();
    const workspace = await response.json();
    state = workspace.state;
    cars = activeCars(state);
    asecCatalog = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
    baseline = snapshotWorkspace(workspace);
  });

  test.afterAll(async () => {
    if (authRequest) {
      const response = await authRequest.get('/workspace');
      expect(response.ok()).toBeTruthy();
      expect(snapshotWorkspace(await response.json())).toEqual(baseline);
    }
    if (authRequest && csrfToken) {
      await authRequest.post('/auth/logout', {
        data: {},
        headers: {'X-CSRF-Token': csrfToken},
      });
    }
    await authRequest?.dispose();
  });

  test.beforeEach(async ({page}) => {
    await page.context().addCookies(authState.cookies);
    await page.addInitScript(({policyKey}) => {
      localStorage.setItem(policyKey, 'asec_only');
    }, {policyKey: POLICY_KEY});
  });

  test('audits unlocked, ASEC, confirmation, and recorded-EVO policy numbers', async () => {
    expect(state.cars).toHaveLength(300);
    expect(cars).toHaveLength(276);
    expect(cars.filter((car) => car.status === 'verified')).toHaveLength(0);

    const sources = cars.map((car) => resolveCollectionStats(car, {
      mode: 'Auto',
      catalog: asecCatalog,
    }).source);
    expect(sources.filter((source) => source === 'reference_endpoint')).toHaveLength(227);
    expect(sources.filter((source) => source === 'tracker')).toHaveLength(49);

    const pending = cars.filter(
      (car) => String(car.configurationConfirmation?.kind || '').startsWith('acceptance_tooling_'),
    );
    const operatorConfirmed = cars.filter(
      (car) => String(car.configurationConfirmation?.kind || '').startsWith('user_confirmed_'),
    );
    expect(pending).toHaveLength(227);
    expect(operatorConfirmed).toHaveLength(0);

    const installed = cars.filter(evoRecordedInstalled).map((car) => car.raw.carId).sort();
    expect(installed).toEqual([...EXPECTED_EVO_IDS].sort());
    const supportedOnly = cars.filter((car) => {
      const reference = asecCatalog[car.raw.carId];
      const supported = reference?.evo_supported === true || reference?.raw?.evo_supported === true;
      return supported && !evoRecordedInstalled(car);
    });
    expect(supportedOnly.length).toBeGreaterThan(0);
    expect(supportedOnly.every((car) => !installed.includes(car.raw.carId))).toBeTruthy();
  });

  test('composes class, search, EVO, sorting, comparison, and responsive layouts', async ({page}) => {
    test.setTimeout(240_000);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/app/garage');
    await expect(page.getByRole('heading', {name: 'My Garage', level: 1})).toBeVisible();
    await expect(page.getByLabel('Collection reference catalog policy')).toHaveValue('asec_only');
    await expect(page.locator('article.vehicle-card')).toHaveCount(276, {timeout: 90_000});
    await expect(page.getByLabel('Sort collection')).toHaveValue('garage_rank');
    await expect(page.getByRole('button', {name: 'Descending', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Group by class')).toBeChecked();

    await chooseClass(page, 'D');
    await expect(page.locator('article.vehicle-card')).toHaveCount(41);
    expect(await cardIds(page)).toEqual(expectedOrder(cars, asecCatalog, 'D', 'desc'));
    await screenshot(page, '01-class-d-rank-desc-desktop.png');

    await page.getByRole('button', {name: 'Ascending', exact: true}).click();
    expect(await cardIds(page)).toEqual(expectedOrder(cars, asecCatalog, 'D', 'asc'));
    await page.getByRole('button', {name: 'Descending', exact: true}).click();

    await chooseClass(page, 'S');
    await expect(page.locator('article.vehicle-card')).toHaveCount(55);
    expect(await cardIds(page)).toEqual(expectedOrder(cars, asecCatalog, 'S', 'desc'));
    await screenshot(page, '02-class-s-rank-desc-desktop.png');

    await chooseClass(page, 'All');
    await expect(page.locator('article.vehicle-card')).toHaveCount(276);
    expect(await cardIds(page)).toEqual(expectedOrder(cars, asecCatalog, 'All', 'desc', true));
    await screenshot(page, '03-all-classes-grouped-rank-desc-desktop.png');

    const evoToggle = page.getByRole('button', {name: 'EVO installed (13)', exact: true});
    await evoToggle.click();
    await expect(page.locator('article.vehicle-card')).toHaveCount(13);
    expect((await cardIds(page)).sort()).toEqual([...EXPECTED_EVO_IDS].sort());
    await expect(page.locator('.vehicle-evo')).toHaveCount(13);
    await page.getByRole('button', {name: 'Compact cards', exact: true}).click();
    await expect(page.locator('article.vehicle-card h2')).toHaveCount(13);
    await screenshot(page, '04-evo-installed-desktop.png');
    await page.getByRole('button', {name: 'Comfortable cards', exact: true}).click();

    await chooseClass(page, 'D');
    await expect(page.locator('article.vehicle-card')).toHaveCount(3);
    expect((await cardIds(page)).sort()).toEqual([
      'chevrolet-camaro-lt',
      'ford-shelby-gt350r',
      'porsche-911-carrera-rs-3-8',
    ]);
    await screenshot(page, '05-class-d-evo-combined-desktop.png');

    await page.getByLabel('Search cars').fill('Porsche');
    await expect(page.locator('article.vehicle-card')).toHaveCount(1);
    await expect(page.locator('article.vehicle-card')).toHaveAttribute(
      'data-car-id',
      'porsche-911-carrera-rs-3-8',
    );
    await page.getByLabel('Search cars').fill('');
    await chooseClass(page, 'All');
    await evoToggle.click();
    await expect(page.locator('article.vehicle-card')).toHaveCount(276);

    const referenceId = cars.find((car) => (
      resolveCollectionStats(car, {mode: 'Auto', catalog: asecCatalog}).source === 'reference_endpoint'
    )).raw.carId;
    const trackerId = cars.find((car) => (
      resolveCollectionStats(car, {mode: 'Auto', catalog: asecCatalog}).source === 'tracker'
    )).raw.carId;
    await page.locator(`article.vehicle-card[data-car-id="${referenceId}"]`)
      .getByRole('button', {name: 'Compare', exact: true}).click();
    await page.locator(`article.vehicle-card[data-car-id="${trackerId}"]`)
      .getByRole('button', {name: 'Compare', exact: true}).click();
    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Compare', exact: true}).click();

    const compareMode = page.getByLabel('Compare mode');
    await expect(compareMode).toHaveValue('auto_vs_auto');
    await expect(page.locator('.compare-cards article.vehicle-card')).toHaveCount(2);
    await expect(page.locator('.compare-card-notes')).toContainText(['Exact reference endpoint', 'Tracker']);
    await expect(page.getByText('Verification: Not independently verified in-game')).toHaveCount(2);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-auto-comparison-evidence-desktop.png'),
      animations: 'disabled',
      fullPage: true,
    });

    await compareMode.selectOption('tracker_vs_tracker');
    await page.reload();
    await expect(page.getByLabel('Compare mode')).toHaveValue('tracker_vs_tracker');
    await page.getByLabel('Compare mode').selectOption('auto_vs_auto');
    await page.reload();
    await expect(page.getByLabel('Compare mode')).toHaveValue('auto_vs_auto');

    await page.getByRole('navigation', {name: 'Garage sections'})
      .getByRole('button', {name: 'Investment', exact: true}).click();
    await expect(page.getByLabel('Investment catalog policy')).toHaveValue('asec_only');
    const review = page.locator('.invest-review');
    await expect(review).toContainText('Acceptance-prepared (tooling)');
    await expect(review).toContainText('227/276');
    await expect(review).toContainText('Operator-confirmed');
    await expect(review).toContainText('0/276');
    await screenshot(page, '07-updated-investment-desktop.png');

    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/app/garage');
    await expect(page.getByLabel('Collection reference catalog policy')).toHaveValue('asec_only');
    await expect(page.locator('article.vehicle-card')).toHaveCount(276, {timeout: 90_000});
    await expect(page.locator('.collection-page')).toBeVisible();
    await screenshot(page, '08-collection-mobile.png');
    await page.locator('article.vehicle-card').first().scrollIntoViewIfNeeded();
    await screenshot(page, '09-collection-mobile-cards.png');
  });
});
