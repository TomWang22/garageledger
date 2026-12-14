/**
 * Custom Build source-first sheet: performance source → owned stars → installed package →
 * upgrade status → Calculated panels (or EIP rows) → cost → "Save configuration".
 * Ordinary observations live under Advanced (PR #61).
 *
 * Fixtures that exercise save/hierarchy seed an explicit performance_source (usually Calculated).
 * First-open chooser behavior lives in custom-build-perf-modes.spec.js — do not assume unset
 * vehicles already have Calculated selected.
 *
 * Offline tests route-mock the API and assert zero writes. The save/reload test uses a disposable
 * account in a disposable schema on PostgreSQL 5556 (skipped without GL_DB_PASSWORD).
 * Synthetic fixtures only. GL_CUSTOM_BUILD_SCREENSHOTS=<dir> captures the hierarchy.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const ASYM = 'asym-gt';
const KIMERA = 'kimera-evo37';
const SCREENSHOTS = process.env.GL_CUSTOM_BUILD_SCREENSHOTS || '';
const PRIMARY_SECTIONS = [
  'Performance source',
  'Owned stars',
  'Installed upgrade package',
  'Upgrade status',
  'Build summary',
  'Attribute calculator',
  'Cost targets',
];
const STATUS_LABELS = [
  'Stock',
  'Partially upgraded',
  'Maxed without EIPs',
  'Maxed with custom EIPs',
  'Fully upgraded at current stars',
  'Full gold-max',
];
const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function regularRows() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000 * slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 500});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3, credits: 700});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 900});
  }
  return rows;
}

const epicRow = (metric, slot, required_stars) => ({metric, kind: 'epic', slot, required_stars, credits: 4000 + 500 * slot});

/** Max-star-only EIPs: 2 per attribute at 5★, none below. */
function kimeraReference() {
  const epic = {top_speed: 2, acceleration: 2, handling: 2, nitro: 2};
  const none = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  return {
    car_id: KIMERA, class: 'D', release_id: 'asec:fixture', max_stars: 5,
    stock_stats: stats(1000, 180), no_eip_stats: stats(2761, 194.365), max_stats: stats(2895, 195.11),
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [...regularRows(), ...METRICS.flatMap((metric) => [epicRow(metric, 1, 5), epicRow(metric, 2, 5)])],
      star_profiles: {
        1: {stats: stats(1500, 184), epic: none},
        2: {stats: stats(1800, 186), epic: none},
        3: {stats: stats(2100, 189), epic: none},
        4: {stats: stats(2386, 191.942), epic: none},
        5: {stats: stats(2895, 195.11), epic},
      },
    },
  };
}

/**
 * Asymmetric mid-star EIP caps: at 3★ acceleration has zero slots (N/A) while handling has two.
 */
function asymReference() {
  const none = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};
  return {
    car_id: ASYM, class: 'C', release_id: 'asec:fixture', max_stars: 5,
    stock_stats: stats(900, 170), no_eip_stats: stats(2400, 188.5), max_stats: stats(2600, 190.25),
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: [
        ...regularRows(),
        epicRow('top_speed', 1, 3), epicRow('top_speed', 2, 4),
        epicRow('acceleration', 1, 4), epicRow('acceleration', 2, 5),
        epicRow('handling', 1, 3), epicRow('handling', 2, 3),
        epicRow('nitro', 1, 3), epicRow('nitro', 2, 5),
      ],
      star_profiles: {
        1: {stats: stats(1300, 175), epic: none},
        2: {stats: stats(1600, 179), epic: none},
        3: {stats: stats(2000, 183.5), epic: {top_speed: 1, acceleration: 0, handling: 2, nitro: 1}},
        4: {stats: stats(2300, 186.75), epic: {top_speed: 2, acceleration: 1, handling: 2, nitro: 1}},
        5: {stats: stats(2600, 190.25), epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}},
      },
    },
  };
}

function garageState() {
  // Explicit saved preference — not a silent UI default. Unset chooser coverage is in perf-modes.
  const state = ingest(empty(), {a9garage_export: 1, cars: [
    {carId: ASYM, car: 'Asymmetric GT (synthetic)', manualRank: 2400, star: 3, upgStar: 3, locked: false, performance_source: 'calculated'},
    {carId: KIMERA, car: 'Kimera EVO37 (synthetic)', manualRank: 2844, star: 5, upgStar: 4, locked: false, performance_source: 'calculated'},
    {carId: 'plain', car: 'Plain Example (no reference)', manualRank: 900, star: 2, upgStar: 0, locked: false, performance_source: 'calculated'},
  ]});
  state.catalog = {[ASYM]: asymReference(), [KIMERA]: kimeraReference()};
  for (const car of state.cars) car.maxStars = state.catalog[car.raw.carId]?.max_stars ?? 4;
  return state;
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

/** Serve the fixture to the app; every non-GET to the API is recorded and refused. */
async function mockApi(page, baseURL, state) {
  const writes = [];
  await page.route('**/*', (route) => {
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

const vehicle = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);

async function openEditor(page, id) {
  await vehicle(page, id).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

function editor(dialog) {
  const eip = (attribute) => dialog.locator(`li[data-attribute="${attribute}"]`);
  return {
    stars: dialog.getByRole('region', {name: 'Owned stars'}).locator('output'),
    starsUp: dialog.getByRole('button', {name: 'Increase owned stars'}),
    starsDown: dialog.getByRole('button', {name: 'Decrease owned stars'}),
    chips: dialog.getByRole('group', {name: 'Upgrade status options'}).getByRole('button'),
    chip: (name) => dialog.getByRole('group', {name: 'Upgrade status options'}).getByRole('button', {name, exact: true}),
    eip,
    installedMax: (attribute) => eip(attribute).locator('.cb-installed-max'),
    eipTotal: dialog.locator('.cb-eip-total'),
    summary: dialog.getByRole('region', {name: 'Build summary'}),
    calculator: dialog.getByRole('region', {name: 'Attribute calculator'}),
    observations: dialog.locator('details.cb-observations'),
    save: dialog.locator('footer').getByRole('button', {name: 'Apply to working garage', exact: true}),
    cancel: dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}),
    confirm: dialog.getByRole('group', {name: 'Confirm save'}),
    alert: dialog.locator('footer [role="alert"]'),
    tab: (name) => dialog.getByRole('group', {name: 'Vehicle editor'}).getByRole('button', {name, exact: true}),
    openAdvanced: async () => {
      await dialog.getByRole('group', {name: 'Vehicle editor'}).getByRole('button', {name: 'Advanced configuration', exact: true}).click();
    },
    openCustomBuild: async () => {
      await dialog.getByRole('group', {name: 'Vehicle editor'}).getByRole('button', {name: 'Custom Build', exact: true}).click();
    },
  };
}

const recordBox = (ui) => ui.confirm.getByRole('checkbox', {name: /freshly observed in-game/});

async function capture(target, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await target.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

/** Whole primary hierarchy in one image: briefly grow the viewport so the sheet does not scroll. */
async function captureFullSheet(page, name) {
  if (!SCREENSHOTS) return;
  const viewport = page.viewportSize();
  await page.setViewportSize({width: viewport.width, height: 3000});
  await capture(page.getByRole('dialog'), name);
  await page.setViewportSize(viewport);
}

/** The dialog body scrolls under a footer that stays put. */
async function expectPinnedFooter(dialog) {
  const footer = dialog.locator('footer');
  const body = dialog.locator('.cb-editor-body');
  const cancel = footer.getByRole('button', {name: 'Cancel'});
  await expect(cancel).toBeInViewport({ratio: 1});
  const initialFooter = await footer.boundingBox();
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(cancel).toBeInViewport({ratio: 1});
  await expect(footer.getByRole('button', {name: 'Apply to working garage', exact: true})).toBeInViewport({ratio: 1});
  expect(await footer.boundingBox()).toEqual(initialFooter);
  const [bodyBounds, footerBounds] = await Promise.all([body.boundingBox(), footer.boundingBox()]);
  expect(bodyBounds.y + bodyBounds.height).toBeLessThanOrEqual(footerBounds.y + 1);
  await body.evaluate((element) => { element.scrollTop = 0; });
}

test('configuration-first sheet: owned-star draft, status chips, installed/max EIPs, conflicts, confirmation, cancel', async ({page, baseURL}) => {
  test.setTimeout(120_000);
  const writes = await mockApi(page, baseURL, garageState());
  await page.goto('/app/garage');
  await expect(vehicle(page, ASYM)).toBeVisible();
  const dialog = await openEditor(page, ASYM);
  const ui = editor(dialog);
  await expect(dialog.getByRole('heading', {name: 'Asymmetric GT (synthetic)'})).toBeVisible();
  await expect(dialog.locator('.cb-subtitle')).toHaveText('Custom Build · 3★ / 5★ · Class C');

  await test.step('Primary hierarchy is source-first; reference profile and candidates stay in Advanced', async () => {
    await expect(dialog.getByRole('radio', {name: 'Calculated'})).toHaveAttribute('aria-checked', 'true');
    const order = await dialog.locator('.cb-primary').evaluate((primary, labels) => {
      const present = labels.map((label) => {
        const node = primary.querySelector(`[aria-label="${label}"]`);
        if (!node) throw new Error(`Missing primary section: ${label}`);
        return [label, node];
      });
      return present
        .sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
        .map(([label]) => label);
    }, PRIMARY_SECTIONS);
    expect(order).toEqual(PRIMARY_SECTIONS);
    const primary = dialog.locator('.cb-primary');
    await expect(primary).not.toContainText(/candidate/i);
    await expect(primary).not.toContainText(/reference profile/i);
    await expect(dialog.locator('footer')).not.toContainText(/candidate/i);
    await expect(dialog.getByLabel('Selected reference profile')).toHaveCount(0);
    await expect(dialog.locator('footer').getByRole('button')).toHaveText([
      'Cancel',
      'Apply to working garage',
      'Save changes',
    ]);
  });

  await test.step('Owned stars, status chips with gates, and unknown / N/A EIP rows', async () => {
    await expect(ui.stars).toHaveText('3★ / 5★');
    await expect(ui.chips).toHaveText(STATUS_LABELS);
    await expect(ui.chip('Full gold-max')).toBeDisabled();
    await expect(ui.chip('Full gold-max')).toHaveAttribute('title', 'Requires owning max stars');
    await expect(ui.installedMax('top_speed')).toHaveText('unknown/1');
    await expect(ui.installedMax('acceleration')).toHaveText('N/A');
    await expect(ui.eip('acceleration')).toContainText('N/A · no EIP slots');
    await expect(ui.eip('acceleration').getByRole('textbox')).toHaveCount(0);
    await expect(ui.installedMax('handling')).toHaveText('unknown/2');
    await expect(ui.installedMax('nitro')).toHaveText('unknown/1');
    await expect(dialog.getByLabel('Handling EIP slot 2: unknown')).toBeVisible();
    await expect(ui.eip('handling')).toContainText('2 available · missing unknown');
    await expect(ui.eipTotal).toHaveText('3★ owned · 0 / 4 known installed · 3 attribute(s) not recorded');
  });

  await test.step('Unified calculator defaults estimates ON; observations live under Advanced', async () => {
    await expect(ui.summary.getByLabel('Planning estimates (≈)')).toBeChecked();
    await expect(ui.summary).toContainText('≈ values are planning estimates');
    await expect(ui.calculator.locator('li[data-attribute="top_speed"] [data-field="build"]')).toHaveText(/Unknown/);
    // Zero EIP slots keep the EIP row N/A; configured build stays Unknown without regulars.
    await expect(ui.calculator.locator('li[data-attribute="acceleration"]')).toHaveAttribute('data-build', 'unknown');
    await expect(ui.calculator.locator('li[data-attribute="acceleration"] [data-field="build"]')).toHaveText(/Unknown|N\/A/);
    await expect(dialog.locator('.cb-primary').getByLabel('Performance observations')).toHaveCount(0);
    await capture(dialog, '01-desktop-primary-unknown');
    await captureFullSheet(page, '00-desktop-full-hierarchy');
    await ui.openAdvanced();
    await expect(ui.observations).not.toHaveAttribute('open', '');
    await expect(dialog.getByLabel('Observed rank')).toBeHidden();
    await ui.observations.locator('summary').click();
    await expect(dialog.getByLabel('Observed rank')).toHaveValue('2400');
    await expect(ui.observations).toContainText('Observation source: Import rank (manualRank)');
    await expect(ui.observations).toContainText('Gap to gold-max');
    await capture(dialog.locator('.cb-observations'), '06-desktop-observations-expanded');
    await ui.openCustomBuild();
  });

  await test.step('Partial upgrade: regulars maxed, EIPs entered per attribute without touching observations', async () => {
    await ui.chip('Maxed without EIPs').click();
    await expect(ui.installedMax('top_speed')).toHaveText('unknown/1');
    await ui.eip('top_speed').getByRole('button', {name: 'Increase Top speed EIPs'}).click();
    await expect(ui.installedMax('top_speed')).toHaveText('1/1');
    await expect(ui.eip('top_speed').getByRole('button', {name: 'Increase Top speed EIPs'})).toBeDisabled();
    await dialog.getByLabel('Handling EIP slot 1: unknown').click();
    await expect(ui.installedMax('handling')).toHaveText('1/2');
    await expect(dialog.getByLabel('Handling EIP slot 1: installed')).toBeVisible();
    await expect(dialog.getByLabel('Handling EIP slot 2: missing')).toBeVisible();
    await expect(ui.eip('handling')).toContainText('2 available · missing 1');
    await expect(ui.eipTotal).toHaveText('3★ owned · 2 / 4 known installed · 1 attribute(s) not recorded');
    await ui.openAdvanced();
    await expect(dialog.getByText(/Configuration evidence:/i)).toBeVisible();
    await expect(dialog.getByLabel('Observed rank')).toHaveValue('2400');
    await ui.openCustomBuild();
    await expect(dialog.locator('footer')).not.toContainText(/Confirmation:/i);
    await capture(dialog, '02-desktop-partial-eips');
  });

  await test.step('Owned-star draft re-caps rows; conflicts block save until fitted', async () => {
    await ui.starsUp.click();
    await expect(ui.stars).toHaveText('4★ / 5★');
    await expect(dialog.locator('.cb-draft-note')).toHaveText('Saved 3★ · draft until Save configuration');
    await expect(ui.installedMax('acceleration')).toHaveText('unknown/1');
    await expect(ui.installedMax('nitro')).toHaveText('unknown/1');
    await expect(dialog.locator('.cb-subtitle')).toContainText('3★ / 5★');
    await ui.eip('top_speed').getByRole('button', {name: 'Increase Top speed EIPs'}).click();
    await expect(ui.installedMax('top_speed')).toHaveText('2/2');

    await ui.starsDown.click();
    await expect(ui.stars).toHaveText('3★ / 5★');
    const conflicts = dialog.locator('.cb-conflicts');
    await expect(conflicts).toContainText('Recorded configuration exceeds 3★ caps. Nothing was removed');
    await expect(conflicts.getByRole('listitem')).toHaveText(['Top speed epic: 2 recorded · 1 max']);
    await ui.save.click();
    await expect(ui.alert).toHaveText('Resolve the 3★ conflicts before saving — nothing was removed.');
    await expect(ui.confirm).toHaveCount(0);
    await capture(dialog, '03-desktop-star-conflict');
    await conflicts.getByRole('button', {name: 'Fit parts to 3★ caps'}).click();
    await expect(conflicts).toHaveCount(0);
    await expect(ui.installedMax('top_speed')).toHaveText('1/1');
  });

  await test.step('Ordinary confirmation summarizes changes without observation attestation (PR #58)', async () => {
    await ui.save.click();
    await expect(ui.confirm).toBeVisible();
    await expect(ui.save).toHaveCount(0);
    const summary = ui.confirm.locator('.cb-confirm-summary > li');
    await expect(summary.first()).toHaveText('Owned stars: 3★ (unchanged)');
    await expect(ui.confirm).toContainText('Top speed EIPs: unknown → 1/1');
    await expect(ui.confirm).toContainText('Handling EIPs: unknown → 1/2');
    await expect(ui.confirm).not.toContainText('Acceleration EIPs');
    await expect(ui.confirm).toContainText(/\d+ regular upgrade fields changed/);
    await expect(recordBox(ui)).toHaveCount(0);
    await expect(ui.confirm).toContainText('In-game observation attestation is not part of ordinary save');
    await expect(ui.confirm).toContainText('Save changes for a durable');
    await expect(ui.confirm.getByRole('button', {name: 'Confirm apply'})).toBeEnabled();
    await capture(dialog, '04-desktop-ordinary-confirmation');
    await ui.confirm.getByRole('button', {name: 'Back to editing'}).click();
    await expect(ui.confirm).toHaveCount(0);
    await expect(ui.save).toBeVisible();
    await expectPinnedFooter(dialog);
  });

  await test.step('Advanced keeps the reference profile, raw parts table and candidate choice', async () => {
    await ui.tab('Advanced configuration').click();
    await expect(dialog.getByLabel('Selected reference profile')).toHaveValue('3');
    await expect(dialog.getByLabel('Top speed stage')).toBeVisible();
    await expect(dialog.getByRole('checkbox', {name: /Also write a fresh candidate/})).toBeVisible();
    await capture(dialog, '05-desktop-advanced-reference-profile');
    await ui.tab('Custom Build').click();
  });

  await test.step('Cancel discards the draft and writes nothing', async () => {
    await ui.cancel.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const again = editor(await openEditor(page, ASYM));
    await expect(again.stars).toHaveText('3★ / 5★');
    await expect(again.installedMax('top_speed')).toHaveText('unknown/1');
    await expect(again.installedMax('handling')).toHaveText('unknown/2');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});

test('mobile: rows fit, footer stays pinned, confirmation reachable, Escape writes nothing', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const writes = await mockApi(page, baseURL, garageState());
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/app/garage');
  const dialog = await openEditor(page, ASYM);
  const ui = editor(dialog);
  await expect(ui.stars).toHaveText('3★ / 5★');
  for (const attribute of METRICS) {
    expect(await ui.eip(attribute).evaluate((row) => row.scrollWidth <= row.clientWidth), attribute).toBe(true);
  }
  expect(await dialog.getByLabel('Upgrade status options').evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
  expect(await dialog.getByLabel('Performance source mode').evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
  await capture(page, '07-mobile-primary-top');
  await captureFullSheet(page, '00-mobile-full-hierarchy');
  await expectPinnedFooter(dialog);

  await ui.chip('Maxed with custom EIPs').click();
  await expect(ui.installedMax('top_speed')).toHaveText('unknown/1');
  await dialog.getByLabel('Top speed EIP count').fill('1');
  await dialog.getByLabel('Nitro EIP count').fill('0');
  await expect(ui.installedMax('nitro')).toHaveText('0/1');
  await expect(dialog.getByLabel('Nitro EIP slot 1: missing')).toBeVisible();
  await ui.eip('top_speed').scrollIntoViewIfNeeded();
  await capture(page, '08-mobile-eip-rows');
  await ui.save.click();
  await expect(ui.confirm).toBeVisible();
  await expect(ui.confirm.getByRole('button', {name: 'Confirm apply'})).toBeInViewport();
  await expect(ui.confirm).toContainText('Nitro EIPs: unknown → 0/1');
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await capture(page, '09-mobile-confirmation');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('max-star collapse, missing reference and unknown caps refuse instead of forcing maxed', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const writes = await mockApi(page, baseURL, garageState());
  await page.goto('/app/garage');

  const kimera = editor(await openEditor(page, KIMERA));
  await expect(kimera.stars).toHaveText('5★ / 5★');
  await expect(kimera.starsUp).toBeDisabled();
  await expect(kimera.chips).toHaveText([
    'Stock', 'Partially upgraded', 'Maxed without EIPs', 'Maxed with custom EIPs', 'Fully upgraded (gold-max)',
  ]);
  await kimera.chip('Fully upgraded (gold-max)').click();
  for (const attribute of METRICS) await expect(kimera.installedMax(attribute)).toHaveText('2/2');
  await expect(kimera.eipTotal).toHaveText('5★ owned · Total installed 8 / 8 available · missing 0');
  await kimera.openAdvanced();
  const observations = page.getByRole('dialog').locator('details.cb-observations');
  await observations.locator('summary').click();
  await expect(observations).not.toContainText('Gap to gold-max');
  await kimera.openCustomBuild();
  await kimera.chip('Stock').click();
  for (const attribute of METRICS) await expect(kimera.installedMax(attribute)).toHaveText('0/2');
  await kimera.cancel.click();

  const plain = editor(await openEditor(page, 'plain'));
  await expect(plain.stars).toHaveText('2★ / 4★');
  for (const name of STATUS_LABELS) await expect(plain.chip(name)).toBeDisabled();
  await expect(page.getByRole('dialog').locator('.cb-preset-note')).toHaveText('Unavailable: Reference missing.');
  await expect(plain.installedMax('top_speed')).toHaveText('unknown/unknown');
  await expect(plain.eip('top_speed')).toContainText('Slot cap unknown');
  await plain.openAdvanced();
  await plain.observations.locator('summary').click();
  await expect(page.getByRole('dialog').getByLabel('Observed rank')).toHaveValue('900');
  await plain.openCustomBuild();
  await plain.save.click();
  await expect(plain.alert).toHaveText('Nothing changed — no configuration was saved.');
  await expect(plain.confirm).toHaveCount(0);
  await plain.cancel.click();
  expect(writes).toEqual([]);
});

test('disposable account: save with fresh observations, parts-only save, reload and PostgreSQL round-trip', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD, 'Requires PostgreSQL 5556 for a disposable schema and API');
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const db = await createIsolatedSchema();
  let api, vite;
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-custom-build',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();
    const username = `cb_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    const fixture = garageState();

    await test.step('Create the disposable owner and seed the synthetic garage', async () => {
      await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
      await page.getByLabel('Username', {exact: true}).fill(username);
      await page.getByLabel('Password', {exact: true}).fill(password);
      await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
      await page.getByRole('button', {name: 'Create owner account'}).click();
      await expect(page).toHaveURL(`${url}/app`);
      const status = await page.evaluate(async ({apiBase, state}) => {
        const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
        const put = await fetch(`${apiBase}/workspace`, {
          method: 'PUT', credentials: 'include',
          headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
          body: JSON.stringify({revision: 0, state}),
        });
        return put.status;
      }, {apiBase: api.base, state: fixture});
      expect(status).toBe(200);
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(vehicle(page, ASYM)).toBeVisible();
      await expect(vehicle(page, ASYM).getByRole('img', {name: '3 of 5 stars owned'})).toBeVisible();
    });

    const remote = () => page.evaluate(async (apiBase) => (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json(), api.base);
    const asymOf = (state) => state.cars.find((car) => car.raw.carId === ASYM);
    const stored = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('garageledger')).map(([, value]) => value).join());

    await test.step('Unchanged draft is refused and Cancel leaves the browser copy untouched', async () => {
      const before = await stored();
      const ui = editor(await openEditor(page, ASYM));
      await ui.save.click();
      await expect(ui.alert).toHaveText('Nothing changed — no configuration was saved.');
      await expect(ui.confirm).toHaveCount(0);
      await ui.starsUp.click();
      await ui.cancel.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(await stored()).toBe(before);
    });

    await test.step('Star up + EIPs saved without ordinary observation attestation (PR #58)', async () => {
      const dialog = await openEditor(page, ASYM);
      const ui = editor(dialog);
      await ui.chip('Maxed without EIPs').click();
      await ui.starsUp.click();
      await expect(ui.stars).toHaveText('4★ / 5★');
      await dialog.getByLabel('Top speed EIP slot 2: unknown').click();
      await expect(ui.installedMax('top_speed')).toHaveText('2/2');
      await ui.eip('handling').getByRole('button', {name: 'Increase Handling EIPs'}).click();
      await expect(ui.installedMax('handling')).toHaveText('1/2');
      await ui.save.click();
      await expect(ui.confirm.locator('.cb-confirm-summary > li').first()).toHaveText('Owned stars: 3★ → 4★');
      await expect(ui.confirm).toContainText('Top speed EIPs: unknown → 2/2');
      await expect(ui.confirm).toContainText('Handling EIPs: unknown → 1/2');
      await expect(ui.confirm).toContainText('In-game observation attestation is not part of ordinary save');
      await expect(ui.confirm).toContainText('Save changes for a durable');
      await expect(recordBox(ui)).toHaveCount(0);
      await capture(dialog, '10-desktop-confirm-without-observation-attestation');
      await ui.confirm.getByRole('button', {name: 'Confirm apply'}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(vehicle(page, ASYM).getByRole('img', {name: '4 of 5 stars owned'})).toBeVisible();
    });

    await test.step('Reopen shows saved stars/EIPs; parts-only save stays attestation-free', async () => {
      const dialog = await openEditor(page, ASYM);
      const ui = editor(dialog);
      await expect(ui.stars).toHaveText('4★ / 5★');
      await expect(ui.installedMax('top_speed')).toHaveText('2/2');
      await expect(ui.installedMax('handling')).toHaveText('1/2');
      await expect(ui.installedMax('acceleration')).toHaveText('unknown/1');
      await dialog.getByLabel('Acceleration EIP count').fill('1');
      await ui.save.click();
      await expect(ui.confirm.locator('.cb-confirm-summary > li').first()).toHaveText('Owned stars: 4★ (unchanged)');
      await expect(ui.confirm).toContainText('Acceleration EIPs: unknown → 1/1');
      await expect(recordBox(ui)).toHaveCount(0);
      await ui.confirm.getByRole('button', {name: 'Confirm apply'}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('Browser reload keeps the configuration', async () => {
      await page.reload({waitUntil: 'domcontentloaded'});
      const ui = editor(await openEditor(page, ASYM));
      await expect(ui.stars).toHaveText('4★ / 5★');
      await expect(ui.installedMax('acceleration')).toHaveText('1/1');
      await ui.cancel.click();
    });

    await test.step('Save to PostgreSQL, verify the server copy, and hydrate it into a clean browser', async () => {
      await page.goto(`${url}/app/settings`, {waitUntil: 'domcontentloaded'});
      await page.getByRole('button', {name: 'Connect / inspect'}).click();
      const save = page.getByRole('button', {name: 'Save to PostgreSQL'});
      await expect(save).toBeEnabled();
      page.once('dialog', (d) => d.accept());
      await save.click();
      await expect(page.locator('.save-chip')).toHaveText('Saved');

      const {revision, state} = await remote();
      expect(Number(revision)).toBe(2);
      const car = asymOf(state);
      expect(car.raw.star).toBe(4);
      expect(car.raw.upgStar, 'the Advanced reference profile does not follow the owned-star stepper').toBe(3);
      expect({ts: car.parts.top_speed.epic, acc: car.parts.acceleration.epic, han: car.parts.handling.epic, nit: car.parts.nitro.epic})
        .toEqual({ts: 2, acc: 1, han: 1, nit: null});
      expect(car.parts.top_speed.common).toBe(2);
      expect(car.raw.manualRank).toBe(2400);
      for (const id of [KIMERA, 'plain']) {
        const saved = state.cars.find((item) => item.raw.carId === id);
        const seeded = fixture.cars.find((item) => item.raw.carId === id);
        expect({raw: saved.raw, parts: saved.parts, current: saved.current}).toEqual({raw: seeded.raw, parts: seeded.parts, current: seeded.current});
      }

      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
      await expect(vehicle(page, ASYM).getByRole('img', {name: '4 of 5 stars owned'})).toBeVisible();
      const ui = editor(await openEditor(page, ASYM));
      await expect(ui.stars).toHaveText('4★ / 5★');
      await expect(ui.installedMax('top_speed')).toHaveText('2/2');
      await expect(ui.installedMax('acceleration')).toHaveText('1/1');
      await expect(ui.installedMax('nitro')).toHaveText('unknown/1');
      await capture(page.getByRole('dialog'), '11-desktop-after-postgres-reload');
      await ui.cancel.click();
    });
  } finally {
    await vite?.close();
    await api?.stop();
    await db.drop();
  }
});
