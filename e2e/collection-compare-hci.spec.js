import {expect, test} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {selectCatalog} from '../src/catalog-policy.js';
import {empty, ingest} from '../src/model.js';
import {
  applyCandidateRefresh,
  planCandidateRefresh,
  summarizeRefreshPlan,
} from '../src/refresh-candidates.js';

const API = 'http://127.0.0.1:8787';
const ACCEPT = 'personal-garage-hci-accept';
const SHOT_DIR = path.join(process.cwd(), 'private/hci-audit-2026-12-10');
const CANDIDATE_SOURCE_LABEL = /Exact reference endpoint|Installed-configuration calculation|Reference-profile estimate/;

function stockReference(id) {
  return {
    car_id: id,
    release_id: 'asec:hci-fixture',
    provider: 'asec',
    max_stars: 4,
    stock_stats: {rank: 1200, top_speed_mph: 180, acceleration: 70, handling: 55, nitro: 40},
    raw: {
      game_version_compatible: true,
      game_version: 'fixture',
      star_profiles: {
        4: {
          stats: {rank: 2000, top_speed_mph: 220, acceleration: 80, handling: 60, nitro: 50},
          epic: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
        },
      },
    },
  };
}

function isolatedAcceptState() {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'acura-nsx', car: 'Acura NSX', locked: false, star: 4, upgStar: 0},
      {carId: 'porsche-911', car: 'Porsche 911', locked: false, star: 4, upgStar: 0},
      {carId: 'devel-sixteen', car: 'Devel Sixteen', locked: false, star: 4, upgStar: 1, evo: true},
    ],
  });
  state.cars[0].class = 'B';
  state.cars[1].class = 'A';
  state.cars[2].class = 'S';
  state.catalogViews = {
    asec: {
      'acura-nsx': stockReference('acura-nsx'),
      'porsche-911': stockReference('porsche-911'),
    },
    a9: {},
    merged: {},
  };
  const catalog = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  return JSON.parse(JSON.stringify(applyCandidateRefresh(state, {catalog, ids: ['acura-nsx'], includeProfileEstimates: true})));
}

function displayGarage() {
  const release = 'asec:hci';
  const stats = (rank, speed, acceleration, handling, nitro) => ({
    rank, top_speed_mph: speed, acceleration, handling, nitro,
  });
  const car = ({id, name, cls, status, current, quickCandidate, displayCapture}) => ({
    raw: {carId: id, car: name, star: 3, locked: false, upgStar: 1},
    active: true,
    status,
    class: cls,
    maxStars: 5,
    revision: 1,
    current,
    history: [],
    parts: {},
    evoParts: {},
    ...(quickCandidate ? {quickCandidate} : {}),
    ...(displayCapture ? {displayCapture} : {}),
  });
  return {
    schema: 'garageledger-1',
    imports: [],
    catalog: {
      'alpha-test': {car_id: 'alpha-test', release_id: release, provider: 'asec'},
    },
    cars: [
      car({
        id: 'alpha-test',
        name: 'Alpha Test',
        cls: 'B',
        status: 'verified',
        current: stats(1800, 210, 70, 60, 55),
        quickCandidate: {
          revision: 1,
          release,
          profile: 1,
          missing: {},
          stats: stats(1900, 220, 72, 62, 58),
        },
      }),
      car({
        id: 'beta-test',
        name: 'Beta Test',
        cls: 'A',
        status: 'verified',
        current: stats(1600, 200, 65, 58, 50),
      }),
      car({
        id: 'gamma-test',
        name: 'Gamma Test',
        cls: 'C',
        status: 'draft',
        current: null,
        displayCapture: {
          revision: 1,
          parsed: {
            speed_unit: 'mph',
            metrics: {
              top_speed: {displayed: 150},
              acceleration: {displayed: 40},
              handling: {displayed: 30},
              nitro: {displayed: 20},
            },
          },
        },
      }),
      car({id: 'delta-test', name: 'Delta Test', cls: 'D', status: 'draft', current: null}),
      car({
        id: 'epsilon-test',
        name: 'Epsilon Test',
        cls: 'S',
        status: 'verified',
        current: stats(2100, 230, 80, 70, 65),
      }),
    ],
  };
}

function navButton(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'})
    .getByRole('button', {name, exact: true});
}

let acceptNextDialog = null;

function rejectDialogs(page) {
  page.on('dialog', async (dialog) => {
    if (acceptNextDialog) {
      const gate = acceptNextDialog;
      acceptNextDialog = null;
      gate.message = dialog.message();
      await dialog.accept();
      return;
    }
    const message = dialog.message();
    await dialog.dismiss();
    throw new Error(`Unexpected dialog: ${message}`);
  });
}

async function blockApi(page) {
  await page.route(/127\.0\.0\.1:8787|localhost:8787/, (route) => route.abort());
}

/** Lab API that only answers /health: named-workspace banners need devTools. */
async function labApi(page) {
  await page.route(/127\.0\.0\.1:8787|localhost:8787/, (route) => {
    if (new URL(route.request().url()).pathname !== '/health') return route.abort();
    return route.fulfill({json: {ok: true, mode: 'local', devTools: true}, headers: {'Access-Control-Allow-Origin': '*'}});
  });
}

async function blockApiWrites(page) {
  await page.route(/127\.0\.0\.1:8787|localhost:8787/, (route) => {
    const method = route.request().method();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return route.continue();
    return route.abort();
  });
}

async function revisionOf(request, id) {
  const url = id === 'local' ? `${API}/workspace` : `${API}/dev/workspace/${id}`;
  const response = await request.get(url);
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  return String(body.revision);
}

test.beforeEach(async ({page}) => {
  acceptNextDialog = null;
  rejectDialogs(page);
  await page.addInitScript(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('garageledger')) localStorage.removeItem(key);
    }
  });
});

test('personal and validation workspaces keep distinct labels', async ({page}) => {
  await labApi(page);
  await page.goto('/?workspace=personal-garage');
  await expect(page.locator('.workspace-identity')).toHaveText('PERSONAL · personal-garage');
  await expect(page.locator('.workspace-note')).toContainText('Personal garage');
  await expect(page.getByText('Validation workspace')).toHaveCount(0);
  await page.goto('/app/settings?workspace=personal-garage');
  await expect(page.getByRole('heading', {name: 'Personal workspace', exact: true})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Validation workspace', exact: true})).toHaveCount(0);

  await page.goto('/?workspace=validation-rc1-276');
  await expect(page.locator('.workspace-identity')).toHaveText('VALIDATION · validation-rc1-276');
  await expect(page.getByText(/Validation workspace/)).toBeVisible();
  await expect(page.locator('.workspace-note')).toHaveCount(0);
  await page.goto('/app/settings?workspace=validation-rc1-276');
  await expect(page.getByRole('heading', {name: 'Validation workspace', exact: true})).toBeVisible();
});

test('lab banners stay hidden when the API has developer tools off', async ({page}) => {
  await blockApi(page);
  await page.goto('/?workspace=validation-rc1-276');
  await expect(page.locator('.workspace-identity')).toHaveText('VALIDATION · validation-rc1-276');
  await expect(page).toHaveURL(/\/app\?workspace=validation-rc1-276$/);
  await expect(page.locator('.lab-banner')).toHaveCount(0);
  await page.goto('/?workspace=personal-garage');
  await expect(page.locator('.workspace-identity')).toHaveText('PERSONAL · personal-garage');
  await expect(page.locator('.workspace-note')).toHaveCount(0);
});

test('collection auto labels, placeholders, and keyboard compare deltas', async ({page}) => {
  await blockApi(page);
  await page.goto('/');
  await page.getByRole('button', {name: /Open local workspace/i}).click();
  await navButton(page, 'Import & Review').click();
  await page.getByRole('tab', {name: 'File import'}).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'hci-garage.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(displayGarage())),
  });
  await expect(page.getByText(/Preview: 5 active cars/i)).toBeVisible();
  await page.getByRole('button', {name: 'Apply import'}).click();
  await expect(page.getByText(/Saved locally/i)).toBeVisible();

  await navButton(page, 'My Garage').click();
  await expect(page.locator('.collection-advanced summary')).toContainText('Auto');
  await expect(page.locator('.collection-page')).toHaveAttribute('data-image-registry', 'placeholder');
  await expect(page.locator('.vehicle-artwork-placeholder').first()).toBeVisible();
  // Auto order: verified current first; Alpha's empty-parts candidate is only an estimate.
  // Source chips were removed from ordinary cards; resolution stays on data attributes + Rank provenance.
  await expect(page.locator('article.vehicle-card[data-resolution-label="Verified"]')).toHaveCount(3);
  await expect(page.locator('article.vehicle-card[data-resolution-label="Tracker"]')).toHaveCount(1);
  await expect(page.locator('article.vehicle-card[data-resolution-label="Unavailable"]')).toHaveCount(1);
  const epsilon = page.locator('article.vehicle-card', {has: page.getByRole('heading', {name: 'Epsilon Test'})});
  await expect(epsilon).toHaveAttribute('data-resolution-label', 'Verified');
  const delta = page.locator('article.vehicle-card', {has: page.getByRole('heading', {name: 'Delta Test'})});
  await expect(delta).toHaveAttribute('data-resolution-label', 'Unavailable');
  await expect(page.locator('.class-badge.class-b').first()).toHaveText('B');
  await expect(page.locator('.class-badge.class-a').first()).toHaveText('A');
  await expect(page.locator('.class-badge.class-c').first()).toHaveText('C');
  await expect(page.locator('.class-badge.class-d').first()).toHaveText('D');
  await expect(page.locator('.class-badge.class-s').first()).toHaveText('S');

  await navButton(page, 'Compare').click();
  const first = page.getByRole('combobox', {name: 'Vehicle 1'});
  const second = page.getByRole('combobox', {name: 'Vehicle 2'});
  await first.click();
  await first.fill('Alpha');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(first).toHaveValue('Alpha Test');
  await second.click();
  await second.fill('Beta');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(second).toHaveValue('Beta Test');

  const alpha = page.locator('article.vehicle-card', {has: page.getByRole('heading', {name: 'Alpha Test'})});
  const beta = page.locator('article.vehicle-card', {has: page.getByRole('heading', {name: 'Beta Test'})});
  await expect(alpha).toBeVisible();
  await expect(beta).toBeVisible();
  await expect(alpha.locator('.vehicle-artwork-placeholder')).toBeVisible();
  await expect(beta.locator('[data-stat=rank] .vehicle-delta')).toHaveText('-200');
  await expect(beta.locator('[data-stat=top_speed_mph] .vehicle-delta')).toHaveText('-10');
  await expect(beta.locator('[data-stat=acceleration] .vehicle-delta')).toHaveText('-5.00');
  await expect(beta.locator('[data-stat=handling] .vehicle-delta')).toHaveText('-2.00');
  await expect(beta.locator('[data-stat=nitro] .vehicle-delta')).toHaveText('-5.00');
  for (const card of [alpha, beta]) {
    const row = await card.locator('[data-stat=rank]').boundingBox();
    const delta = await card.locator('[data-stat=rank] .vehicle-delta').boundingBox();
    expect(row && delta && delta.y >= row.y && delta.y + delta.height <= row.y + row.height + 1).toBeTruthy();
  }
});

test('refresh preview numbers stay on the isolated accept workspace', async ({page}) => {
  const state = isolatedAcceptState();
  const catalog = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  const defaultSummary = summarizeRefreshPlan(planCandidateRefresh(state.cars, catalog));
  expect(defaultSummary).toMatchObject({eligible: 0, estimates: 0, blocked: 3, unchanged: 0});
  const summary = summarizeRefreshPlan(planCandidateRefresh(state.cars, catalog, {includeProfileEstimates: true}));
  expect(summary).toEqual({
    estimates: 1,
    eligible: 1,
    blocked: 1,
    unchanged: 1,
    reasons: [{reason: 'modifier configuration', count: 1}],
  });

  await labApi(page);
  await page.addInitScript((payload) => {
    localStorage.setItem(payload.key, payload.json);
  }, {key: `garageledger-v01:ws:${ACCEPT}`, json: JSON.stringify(state)});
  await page.goto(`/?workspace=${ACCEPT}`);
  await expect(page.locator('.workspace-identity')).toHaveText(`PERSONAL · ${ACCEPT}`);
  await expect(page.locator('.workspace-note')).toContainText(ACCEPT);
  await navButton(page, 'My Garage').click();
  await expect(page.locator('.collection-page')).toHaveAttribute('data-image-registry', 'placeholder');
  await expect(page.locator('.collection-toolbar')).toBeVisible();
  await expect(page.locator('.refresh-note')).toHaveCount(0);
  await expect(page.getByLabel('Search cars')).toBeVisible();
  await expect(page.locator('.vehicle-config', {hasText: 'Unconfirmed'})).toHaveCount(3);
  await page.locator('.collection-advanced summary').click();
  await page.getByRole('button', {name: 'Refresh…', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Refresh calculated candidates'});
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Collection catalog policy').selectOption({label: 'ASEC-only profiles'});
  await expect(page.locator('article.vehicle-card[data-resolution-label="Reference-profile estimate"]')).toHaveCount(1);
  await expect(page.locator('.vehicle-source-note', {hasText: 'Unverified'})).toHaveCount(0);
  await expect(page.locator('.vehicle-source-note', {hasText: 'Installed configuration unknown'})).toHaveCount(0);
  await dialog.getByText('How refresh works').click();
  await expect(dialog.locator('.refresh-note')).toContainText('ASEC-only profiles');
  await expect(dialog.locator('.refresh-note')).toContainText('never refreshed automatically');
  await expect(dialog.locator('.refresh-note')).toContainText('Nothing is written until you apply');
  await dialog.getByRole('button', {name: 'Preview refresh'}).click();
  const defaultPreview = dialog.locator('.refresh-summary');
  await expect(defaultPreview).toContainText('Eligible 0');
  await expect(defaultPreview).toContainText('Blocked 3');
  await expect(dialog.getByRole('button', {name: 'Apply eligible'})).toBeDisabled();
  await dialog.getByLabel('Also include Reference-Profile Estimates for unknown installs').check();
  await expect(dialog.locator('.refresh-summary')).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Preview refresh'}).click();
  const preview = dialog.locator('.refresh-summary');
  await expect(preview).toContainText('Eligible 1');
  await expect(preview).toContainText('Blocked 1');
  await expect(preview).toContainText('Unchanged 1');
  await dialog.getByText('Blocked reasons').click();
  await expect(dialog.getByText('modifier configuration: 1')).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Apply eligible'})).toBeEnabled();
  await expect(page.locator('article.vehicle-card[data-resolution-label="Reference-profile estimate"]')).toHaveCount(1);
  const gate = {message: ''};
  acceptNextDialog = gate;
  await dialog.getByRole('button', {name: 'Apply eligible'}).click();
  expect(gate.message).toMatch(/personal-garage-hci-accept/);
  expect(gate.message).toMatch(/never refreshed automatically/i);
  await expect(page.locator('article.vehicle-card[data-resolution-label="Reference-profile estimate"]')).toHaveCount(2);
  await expect(page.locator('.vehicle-source-note', {hasText: 'Unverified'})).toHaveCount(0);
  await expect(page.locator('.vehicle-config', {hasText: 'Unconfirmed'})).toHaveCount(3);
  await expect(dialog.getByRole('button', {name: 'Apply eligible'})).toBeDisabled();
});

test('hci audit screenshots of the isolated garage', async ({page}) => {
  test.skip(!process.env.HCI_AUDIT_SCREENSHOTS, 'set HCI_AUDIT_SCREENSHOTS=1 to capture the isolated garage');
  test.setTimeout(180_000);
  fs.mkdirSync(SHOT_DIR, {recursive: true});
  await blockApiWrites(page);
  const before = {
    personal: await revisionOf(page.request, 'personal-garage'),
    validation: await revisionOf(page.request, 'validation-rc1-276'),
    local: await revisionOf(page.request, 'local'),
    accept: await revisionOf(page.request, ACCEPT),
  };

  async function openWorkspace(id) {
    await page.goto(`/?workspace=${id}`);
    await expect(page.locator('.notice', {
      hasText: `Workspace ${id} loaded from PostgreSQL`,
    })).toBeVisible({timeout: 90_000});
    await expect(page.locator('.workspace-identity')).toHaveText(
      id.startsWith('validation-') ? `VALIDATION · ${id}` : `PERSONAL · ${id}`,
    );
  }

  async function openCollection() {
    await navButton(page, 'My Garage').click();
    await expect(page.locator('.collection-page')).toBeVisible();
    await expect(page.locator('.vehicle-card').first()).toBeVisible({timeout: 60_000});
  }

  async function calculatedName(classLetter) {
    await page.getByRole('button', {name: new RegExp(`^Class ${classLetter} \\(`)}).click();
    const labeled = page.locator(
      'article.vehicle-card[data-resolution-label="Exact reference endpoint"], article.vehicle-card[data-resolution-label="Installed-configuration calculation"], article.vehicle-card[data-resolution-label="Reference-profile estimate"]',
    ).first();
    await expect(labeled).toBeVisible({timeout: 20_000});
    return (await labeled.locator('h2').textContent()).trim();
  }

  async function chooseVehicle(index, name) {
    const box = page.getByRole('combobox', {name: `Vehicle ${index}`});
    await box.click();
    await box.fill(name);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue(name);
  }

  await page.setViewportSize({width: 1440, height: 900});
  await openWorkspace('personal-garage');
  await openCollection();
  await page.screenshot({path: path.join(SHOT_DIR, '01-collection-personal-before.png')});

  await openWorkspace(ACCEPT);
  await openCollection();
  await page.locator('.collection-advanced summary').click();
  await page.getByLabel('Collection reference catalog policy').selectOption({label: 'ASEC-only profiles'});
  await page.locator('.collection-advanced summary').click();
  await expect(page.locator(
    'article.vehicle-card[data-resolution-label="Exact reference endpoint"], article.vehicle-card[data-resolution-label="Installed-configuration calculation"], article.vehicle-card[data-resolution-label="Reference-profile estimate"]',
  ).first()).toBeVisible();
  await page.getByRole('button', {name: /^All classes \(/}).click();
  await page.screenshot({path: path.join(SHOT_DIR, '02-collection-accept-multiclass.png')});

  const picked = [];
  for (const classLetter of ['D', 'C', 'B', 'A']) {
    picked.push(await calculatedName(classLetter));
  }

  await navButton(page, 'Compare').click();
  await chooseVehicle(1, picked[0]);
  await chooseVehicle(2, picked[1]);
  await page.getByLabel('Compare mode').selectOption('calculated_vs_calculated');
  await expect(page.locator('article.vehicle-card')).toHaveCount(2);
  await page.screenshot({path: path.join(SHOT_DIR, '03-compare-2-vehicle.png')});

  await page.getByRole('button', {name: 'Add another vehicle'}).click();
  await page.getByRole('button', {name: 'Add another vehicle'}).click();
  await chooseVehicle(3, picked[2]);
  await chooseVehicle(4, picked[3]);
  await expect(page.locator('article.vehicle-card')).toHaveCount(4);
  await page.screenshot({path: path.join(SHOT_DIR, '04-compare-4-vehicle.png')});

  await page.getByRole('button', {name: 'All', exact: true}).click();
  await page.locator('summary', {hasText: 'Bulk select'}).click();
  await page.getByRole('button', {name: 'Select filtered'}).click();
  await expect(page.locator('table')).toBeVisible({timeout: 60_000});
  await expect(page.getByRole('button', {name: 'Table', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await page.locator('table').scrollIntoViewIfNeeded();
  await page.screenshot({path: path.join(SHOT_DIR, '05-compare-large-table.png')});

  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: 'Toggle primary navigation'}).click();
  await navButton(page, 'My Garage').click();
  await expect(page.locator('.collection-grid')).toBeVisible();
  await page.locator('.vehicle-card').first().scrollIntoViewIfNeeded();
  await page.screenshot({path: path.join(SHOT_DIR, '06-collection-narrow.png')});

  const after = {
    personal: await revisionOf(page.request, 'personal-garage'),
    validation: await revisionOf(page.request, 'validation-rc1-276'),
    local: await revisionOf(page.request, 'local'),
    accept: await revisionOf(page.request, ACCEPT),
  };
  expect(after).toEqual(before);
});
