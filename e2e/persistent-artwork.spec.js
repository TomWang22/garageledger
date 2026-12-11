/**
 * Workstream D — persistent owner artwork via Edit → Artwork tab.
 * Disposable account + isolated schema (PG 5556). Synthetic fixtures only.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';

test.use({trace: 'off', video: 'off'});

const CARS = [
  {carId: 'bmw-i8-roadster', car: 'BMW i8 Roadster', locked: false, star: 3, upgStar: 0, evo: false, oc: false, class: 'A'},
  {carId: 'ferrari-f80', car: 'Ferrari F80', locked: false, star: 2, upgStar: 0, evo: false, oc: false, class: 'S'},
  {carId: 'apollo-ie', car: 'Apollo IE', locked: false, star: 4, upgStar: 0, evo: false, oc: false, class: 'S'},
];

function garageState() {
  return ingest(empty(), {a9garage_export: 1, cars: CARS});
}

async function capture(page, dir, name) {
  if (!dir) return;
  await mkdir(dir, {recursive: true});
  await page.screenshot({path: join(dir, `${name}.png`), fullPage: true, animations: 'disabled'});
}

async function syntheticCarImage(page, type, color) {
  const dataUrl = await page.evaluate(({type, color}) => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#122739';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(65, 182);
    ctx.lineTo(99, 142);
    ctx.lineTo(166, 129);
    ctx.lineTo(212, 90);
    ctx.lineTo(317, 90);
    ctx.lineTo(368, 133);
    ctx.lineTo(412, 151);
    ctx.lineTo(419, 182);
    ctx.closePath();
    ctx.fill();
    for (const x of [136, 347]) {
      ctx.fillStyle = '#81dbdf';
      ctx.beginPath();
      ctx.arc(x, 183, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#122739';
      ctx.beginPath();
      ctx.arc(x, 183, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d1f6ff';
    ctx.font = '16px monospace';
    ctx.fillText('SYNTHETIC ARTWORK FIXTURE', 124, 235);
    return canvas.toDataURL(type);
  }, {type, color});
  expect(dataUrl.startsWith(`data:${type};base64,`)).toBe(true);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

test('Artwork tab: upload, refresh, logout/login, Collection and Compare', async ({page}, testInfo) => {
  test.skip(!process.env.GL_DB_PASSWORD, 'Requires PostgreSQL for a disposable schema and API');
  page.setDefaultTimeout(15000);
  const screenshotDir = process.env.GL_ARTWORK_SCREENSHOTS
    || join(testInfo.outputDir, 'artwork-screenshots');
  const db = await createIsolatedSchema();
  let api;
  let vite;

  try {
    const tmpFiles = join(testInfo.outputDir, 'fixtures');
    await mkdir(tmpFiles, {recursive: true});
    const fileA = join(tmpFiles, 'bmw.png');
    const fileB = join(tmpFiles, 'ferrari.jpg');
    const fileC = join(tmpFiles, 'apollo.webp');
    await writeFile(fileA, await syntheticCarImage(page, 'image/png', '#208caa'));
    await writeFile(fileB, await syntheticCarImage(page, 'image/jpeg', '#c3524a'));
    await writeFile(fileC, await syntheticCarImage(page, 'image/webp', '#9d71c6'));

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-persistent-artwork',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `art_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(password);
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);

    await page.evaluate(async ({apiBase, state}) => {
      const me = await fetch(`${apiBase}/auth/me`, {credentials: 'include'});
      const body = await me.json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': body.csrfToken,
        },
        body: JSON.stringify({revision: 0, state}),
      });
      if (!put.ok) throw new Error(`workspace put ${put.status}`);
    }, {apiBase: api.base, state: garageState()});
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.locator('.collection-page')).toBeVisible();

    async function uploadFor(carName, filePath) {
      const card = page.locator('.vehicle-card').filter({hasText: carName}).first();
      await card.getByRole('button', {name: 'Edit'}).click();
      const dialog = page.locator('dialog.config-editor');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', {name: 'Artwork', exact: true}).click();
      await dialog.locator('.artwork-editor input[type="checkbox"]').check();
      await dialog.locator('.artwork-editor input[type="file"]').setInputFiles(filePath);
      await dialog.getByRole('button', {name: /Save artwork|Replace artwork/}).click();
      await expect(dialog.locator('.artwork-editor-success')).toContainText(/Artwork saved|Artwork replaced/);
      await dialog.getByRole('button', {name: 'Close'}).click();
      await expect(dialog).toBeHidden();
    }

    await uploadFor('BMW i8 Roadster', fileA);
    await uploadFor('Ferrari F80', fileB);
    await uploadFor('Apollo IE', fileC);

    await expect(page.locator('.vehicle-card[data-car-id="bmw-i8-roadster"] img').first()).toBeVisible();
    await expect(page.locator('.vehicle-card[data-car-id="ferrari-f80"] img').first()).toBeVisible();
    await expect(page.locator('.vehicle-card[data-car-id="apollo-ie"] img').first()).toBeVisible();
    await capture(page, screenshotDir, 'collection-uploaded');

    await page.reload({waitUntil: 'domcontentloaded'});
    await expect(page.locator('.vehicle-card[data-car-id="bmw-i8-roadster"] img').first()).toBeVisible();

    await page.getByRole('button', {name: new RegExp(`Account menu for ${username}`)}).click();
    await page.getByRole('menuitem', {name: 'Log out'}).click();
    await page.goto(`${url}/login`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(password);
    await page.getByRole('button', {name: /Sign in/i}).click();
    await expect(page).toHaveURL(/\/app/);
    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
    await expect(page.locator('.vehicle-card[data-car-id="ferrari-f80"] img').first()).toBeVisible();
    await capture(page, screenshotDir, 'collection-after-relogin');

    for (const id of ['bmw-i8-roadster', 'ferrari-f80', 'apollo-ie']) {
      await page.locator(`.vehicle-card[data-car-id="${id}"]`).getByRole('button', {name: 'Compare'}).click();
    }
    await page.getByRole('button', {name: 'Compare selected (3)', exact: true}).click();
    await expect(page).toHaveURL(`${url}/app/compare`);
    await expect(page.locator('.compare-cards article')).toHaveCount(3);
    const compareImage = (id, name) => page.locator(`.compare-cards article[data-car-id="${id}"]`)
      .getByRole('img', {name, exact: true});
    for (const {carId, car} of CARS) {
      const image = compareImage(carId, car);
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute('src', `${api.base}/artwork/${carId}`);
      await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(480);
    }
    await capture(page, screenshotDir, 'compare-uploaded');

    const compareDir = process.env.GL_COMPARE_SCREENSHOTS;
    if (compareDir) {
      await page.setViewportSize({width: 1440, height: 900});
      await capture(page, compareDir, 'desktop-08-owner-artwork');
      await page.setViewportSize({width: 390, height: 844});
      const image = compareImage('bmw-i8-roadster', 'BMW i8 Roadster');
      await image.scrollIntoViewIfNeeded();
      await expect(image).toBeInViewport({ratio: 0.1});
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture(page, compareDir, 'mobile-08-owner-artwork');
    }

    const blocked = await page.evaluate(async (origin) => {
      const r = await fetch(`${origin}/private/image-registry/registry.json`);
      return r.status;
    }, url);
    expect(blocked).toBe(404);
  } finally {
    await vite?.close();
    await api?.stop();
    await db.drop();
  }
});
