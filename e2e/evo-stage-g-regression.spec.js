/**
 * Stage G browser regression across Stages D + E + F with synthetic fixtures.
 *
 * No EVO index is injected: rows load through the Stage E lazy loader from a
 * mocked per-car endpoint that honours release pins like the server. The same
 * garage then drives Stage D surfaces (Collection, Compare) and the Stage F
 * reconciliation queue. A selection pinned to a retired release is withheld
 * everywhere; an unpinned flag-only car gets nothing (no activated pointer).
 * The browser never issues a write.
 */
import {expect, test} from '@playwright/test';
import {SHELBY_ID} from '../tests/helpers/evo-shelby-fixture.js';
import {
  FLAG_ID,
  RELEASE_ID,
  RETIRED_ID,
  RETIRED_RELEASE_ID,
  TWIN_ID,
  mockStageGApi,
} from '../tests/helpers/evo-stage-g-fixture.js';

const EXPECTED_LOADS = [
  `/catalog/evo-reference/${SHELBY_ID}?asec_release=${RELEASE_ID}`,
  `/catalog/evo-reference/${FLAG_ID}`,
  `/catalog/evo-reference/${RETIRED_ID}?asec_release=${RETIRED_RELEASE_ID}`,
].sort();

function card(page, carId) {
  return page.locator(`article.vehicle-card[data-car-id="${carId}"]`);
}

function nav(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name, exact: true}).click();
}

async function openReconciliation(page) {
  await page.getByRole('button', {name: 'Completion', exact: true}).click();
  await page.getByLabel('Completion category').selectOption('evo_configuration_review');
  const panel = page.getByRole('region', {name: 'EVO reconciliation'});
  await expect(panel).toBeVisible();
  return panel;
}

let pageErrors;
let api;

test.beforeEach(async ({page, baseURL}) => {
  pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('dialog', (dialog) => dialog.accept());
  api = await mockStageGApi(page, new URL(baseURL).origin);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
  expect(api.writes).toEqual([]);
});

test.describe('Stage G D+E+F regression (lazy release loads, mocked API)', () => {
  test.use({viewport: {width: 1440, height: 1100}});

  test('lazy loads carry saved pins once per cohort car; pinned release drives Collection and Compare', async ({page}) => {
    await page.goto('/app/garage');
    const shelby = card(page, SHELBY_ID);
    const chip = shelby.locator('.vehicle-evo-mode');
    await expect(chip).toHaveAttribute('data-evo-calculable', 'true');
    await expect(chip).toContainText('EVO Tuned');
    await expect(shelby).toContainText(/2,698/);
    await expect(shelby).toContainText('EVO calculated');

    const retired = card(page, RETIRED_ID);
    await expect(retired.locator('.vehicle-evo-mode')).toHaveAttribute('data-evo-calculable', 'false');
    await expect(retired).not.toContainText('EVO calculated');
    await expect(retired).not.toContainText(/2,698/);
    await expect(card(page, TWIN_ID).locator('.vehicle-evo-mode')).toHaveCount(0);

    await expect.poll(() => [...api.evoRequests].sort()).toEqual(EXPECTED_LOADS);
    expect(api.evoRequests).toHaveLength(EXPECTED_LOADS.length);
    expect(api.evoRequests.some((path) => path.includes(TWIN_ID))).toBe(false);

    await shelby.getByRole('button', {name: 'Compare', exact: true}).click();
    await retired.getByRole('button', {name: 'Compare', exact: true}).click();
    await nav(page, 'Compare');
    await expect(page.locator(`article.vehicle-card[data-car-id="${SHELBY_ID}"] [data-provenance]`))
      .toHaveAttribute('data-provenance', 'evo_calculated');
    await expect(page.locator(`article.vehicle-card[data-car-id="${RETIRED_ID}"] [data-provenance]`))
      .not.toHaveAttribute('data-provenance', 'evo_calculated');
  });

  test('reconciliation queue reflects what the loader served: calculable, withheld, unmapped', async ({page}) => {
    await page.goto('/app/garage');
    await expect(card(page, SHELBY_ID).locator('.vehicle-evo-mode')).toHaveAttribute('data-evo-calculable', 'true');
    const panel = await openReconciliation(page);
    await expect(panel.locator('[data-evo-reconcile="calculable"] dd')).toHaveText('1');
    await panel.getByLabel('Show resolved').check();

    const shelby = panel.locator(`tr[data-car-id="${SHELBY_ID}"]`);
    await expect(shelby).toHaveAttribute('data-evo-status', 'calculable');
    await expect(shelby).toContainText('Rank 2,698');
    await expect(shelby).toContainText('1 owned · 0 unowned · 4 unknown');

    const retired = panel.locator(`tr[data-car-id="${RETIRED_ID}"]`);
    await expect(retired).not.toHaveAttribute('data-evo-status', 'calculable');
    await expect(retired).not.toContainText('Rank 2,698');
    await expect(retired.locator('[data-next-step]')).toHaveAttribute('data-next-step', 'reference_unavailable');

    const flag = panel.locator(`tr[data-car-id="${FLAG_ID}"]`);
    await expect(flag).toHaveAttribute('data-evo-tier', 'no_reference');
    await expect(flag.locator('[data-next-step]')).toHaveAttribute('data-next-step', 'reference_unavailable');
    await expect(panel.locator(`tr[data-car-id="${TWIN_ID}"]`)).toHaveCount(0);
  });

  test('Import & Review EVO tab deep-links into reconciliation for the same cohort', async ({page}) => {
    await page.goto('/app/garage');
    await nav(page, 'Import & Review');
    await page.getByRole('tab', {name: 'EVO review', exact: true}).click();
    const review = page.getByRole('article', {name: 'EVO review'});
    await expect(review.locator(`tr[data-car-id="${FLAG_ID}"]`)).toBeVisible();
    await expect(review.locator(`tr[data-car-id="${TWIN_ID}"]`)).toHaveCount(0);
    await review.getByRole('button', {name: 'Open EVO reconciliation'}).click();
    await expect(page.getByRole('region', {name: 'EVO reconciliation'})).toBeVisible();
    await expect(page.getByLabel('Completion category')).toHaveValue('evo_configuration_review');
  });
});

test.describe('Stage G mobile smoke', () => {
  test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});

  test('Collection and reconciliation render without horizontal page overflow', async ({page}) => {
    await page.goto('/app/garage');
    await expect(card(page, SHELBY_ID).locator('.vehicle-evo-mode')).toHaveAttribute('data-evo-calculable', 'true');
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(1);
    const panel = await openReconciliation(page);
    await expect(panel.locator(`tr[data-car-id="${SHELBY_ID}"]`)).toHaveCount(0);
    await panel.getByLabel('Show resolved').check();
    await expect(panel.locator(`tr[data-car-id="${SHELBY_ID}"]`)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
});
