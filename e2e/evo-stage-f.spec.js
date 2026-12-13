/**
 * Stage F: personal EVO reconciliation inside My Garage Completion and
 * Import & Review. Synthetic fixtures only; the EVO reference index is
 * injected per page and the API is mocked. Recording writes the browser
 * working copy — no PostgreSQL save is issued.
 */
import {expect, test} from '@playwright/test';
import {empty, ingest} from '../src/model.js';
import {
  SHELBY_DISPLAY,
  SHELBY_ID,
  shelbyBundle,
  shelbyEvoIndex,
  shelbyReference,
} from '../tests/helpers/evo-shelby-fixture.js';

const GATED_ID = 'mclaren-p1';
const NO_REF_ID = 'synthetic-no-reference-evo';

function referenceFor(carId) {
  return {...shelbyReference(), car_id: carId};
}

function stageFState() {
  const roster = (carId, car) => ({carId, car, star: 5, upgStar: 5, locked: false, evo: true, manualRank: 3048});
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      roster(NO_REF_ID, 'Synthetic no-reference EVO'),
      roster(GATED_ID, 'Synthetic gated A9-only EVO'),
      roster(SHELBY_ID, SHELBY_DISPLAY),
    ],
  });
  state.catalog = {
    [SHELBY_ID]: referenceFor(SHELBY_ID),
    [GATED_ID]: referenceFor(GATED_ID),
    [NO_REF_ID]: referenceFor(NO_REF_ID),
  };
  for (const car of state.cars) car.maxStars = 5;
  return state;
}

function stageFIndex() {
  return {
    ...shelbyEvoIndex(),
    [GATED_ID]: {car_id: GATED_ID, bundles: {asec: null, a9garage: shelbyBundle()}, compatibility: {status: 'a9_only'}},
  };
}

async function mockApi(page, baseURL, state, writes) {
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (request.method() !== 'GET') writes.push(`${request.method()} ${url.pathname}`);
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
}

async function openEvoReconciliation(page) {
  await page.goto('/app/garage');
  await page.getByRole('button', {name: 'Completion', exact: true}).click();
  await page.getByLabel('Completion category').selectOption('evo_configuration_review');
  const panel = page.getByRole('region', {name: 'EVO reconciliation'});
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('Stage F EVO reconciliation (mocked API, injected index)', () => {
  test.use({viewport: {width: 1440, height: 1100}});

  let pageErrors;
  let writes;
  test.beforeEach(async ({page, baseURL}) => {
    pageErrors = [];
    writes = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('dialog', (dialog) => dialog.accept());
    await mockApi(page, baseURL, stageFState(), writes);
    await page.addInitScript((payload) => {
      window.__GL_EVO_REFERENCE_INDEX__ = payload;
    }, stageFIndex());
  });
  test.afterEach(() => {
    expect(pageErrors).toEqual([]);
    expect(writes.filter((entry) => entry.includes('/workspace'))).toEqual([]);
  });

  test('queue puts the usable reference first and blocks gated / unmapped vehicles', async ({page}) => {
    const panel = await openEvoReconciliation(page);
    const summary = panel.getByRole('definition').first();
    await expect(summary).toHaveText('3');
    await expect(panel.locator('[data-evo-reconcile="usable"] dd')).toHaveText('1');
    await expect(panel.locator('[data-evo-reconcile="gold"] dd')).toHaveText('0');
    await expect(panel.locator('[data-evo-reconcile="calculable"] dd')).toHaveText('0');

    const rows = panel.locator('tbody tr[data-car-id]');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute('data-car-id', SHELBY_ID);
    await expect(rows.nth(1)).toHaveAttribute('data-evo-tier', 'policy_gated');
    await expect(rows.nth(2)).toHaveAttribute('data-evo-tier', 'no_reference');
    await expect(rows.nth(0).locator('[data-next-step]')).toHaveAttribute('data-next-step', 'gold_max_unrecorded');
    await expect(rows.nth(0)).toContainText('0/5 recorded');
    await expect(rows.nth(0)).toContainText('0 owned · 0 unowned · 0 unknown');
  });

  test('explicit gold-max, provider, components, and EVO Tuned produce the calculable 2,698 rank', async ({page}) => {
    const panel = await openEvoReconciliation(page);
    const shelby = panel.locator(`tr[data-car-id="${SHELBY_ID}"]`);
    await shelby.getByRole('checkbox', {name: /Select EVO gold-max/}).check();
    await panel.getByRole('button', {name: /Confirm gold-max for selected \(1\)/}).click();
    await expect(panel.locator('[data-evo-reconcile="gold"] dd')).toHaveText('1');
    await expect(shelby).toContainText('Recorded');
    await expect(shelby.locator('[data-next-step]')).toHaveAttribute('data-next-step', 'provider_unselected');

    await shelby.getByRole('button', {name: `Reconcile ${SHELBY_DISPLAY}`}).click();
    const focus = page.getByRole('article', {name: `Reconcile EVO ${SHELBY_DISPLAY}`});
    await expect(focus).toContainText('historical headline');
    await focus.getByRole('radiogroup', {name: 'Reconcile EVO provider'}).getByLabel(/ASEC/).check();
    await focus.getByRole('radiogroup', {name: 'Reconcile active configuration'}).getByLabel('EVO Tuned').check();
    await expect(focus.getByRole('status').first()).toContainText('incomplete');

    await focus.getByLabel('Reconcile Engine equipped').selectOption('engine_overload');
    await focus.getByLabel('Reconcile Transmission / drivetrain equipped').selectOption('drivetrain_overload1');
    await focus.getByLabel('Reconcile Nitro system equipped').selectOption('nitroSys_stock');
    await focus.getByLabel('Reconcile Nitro gain system equipped').selectOption('nitroGainSys_stock');
    await expect(focus.locator('tr[data-category="specialPack"]')).toContainText('Not recorded');
    await expect(focus.getByLabel('Reconcile Special pack ownership')).toBeDisabled();
    await focus.getByLabel('Reconcile Special pack equipped').selectOption('specialPack_stock');
    await expect(focus.locator('tr[data-category="specialPack"]')).toContainText('Stock recorded');
    await focus.getByLabel('Reconcile Engine ownership').selectOption('owned');
    await expect(focus).toContainText('Save to PostgreSQL separately');

    await focus.getByRole('button', {name: 'Record in working copy'}).click();
    await expect(focus).toHaveCount(0);
    await expect(panel.locator('[data-evo-reconcile="calculable"] dd')).toHaveText('1');
    await panel.getByLabel('Show resolved').check();
    await expect(shelby).toHaveAttribute('data-evo-status', 'calculable');
    await expect(shelby).toContainText('Rank 2,698');
    await expect(shelby).toContainText('5/5 recorded · 3 stock · 2 upgraded');
    await expect(shelby).toContainText('1 owned · 0 unowned · 4 unknown');
  });

  test('Import & Review lists EVO flags by priority and opens the reconciliation queue', async ({page}) => {
    await page.goto('/app/garage');
    await page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name: 'Import & Review', exact: true}).click();
    await page.getByRole('tab', {name: 'EVO review', exact: true}).click();
    const review = page.getByRole('article', {name: 'EVO review'});
    const rows = review.locator('tbody tr[data-car-id]');
    await expect(rows.first()).toHaveAttribute('data-car-id', SHELBY_ID);
    await expect(rows.first().locator('[data-next-step]')).toHaveAttribute('data-next-step', 'gold_max_unrecorded');
    await review.getByRole('button', {name: 'Open EVO reconciliation'}).click();
    await expect(page.getByRole('region', {name: 'EVO reconciliation'})).toBeVisible();
    await expect(page.getByLabel('Completion category')).toHaveValue('evo_configuration_review');
  });
});
