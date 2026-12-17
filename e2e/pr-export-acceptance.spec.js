/**
 * Disposable Export acceptance. Never touches the operator stack or tw5126.
 * Requires GL_DB_PASSWORD and GL_DB_PORT=5556. Screenshots go to
 * GL_EXPORT_SCREENSHOTS or the OS temp directory.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {empty, ingest} from '../src/model.js';
import {createServer} from 'vite';

const SCREENSHOTS = process.env.GL_EXPORT_SCREENSHOTS || join(tmpdir(), 'gl-export-screenshots');

function seedGarage() {
  return ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'ex-1', car: 'Export One', locked: false, star: 2, upgStar: 1, class: 'C'},
      {carId: 'ex-2', car: 'Export Two', locked: false, star: 3, upgStar: 2, class: 'B'},
      {carId: 'ex-3', car: 'Export Three', locked: true, star: 1, upgStar: 0, class: 'D'},
    ],
  });
}

test.use({viewport: {width: 1280, height: 900}, trace: 'off'});

test('disposable: Export downloads JSON and CSV, opens print HTML, and does not change the workspace revision', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  const pageErrors = [];
  const puts = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/workspace')) puts.push(request.url());
  });
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-export',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(`ex_${randomBytes(4).toString('hex')}`);
    await page.getByLabel('Password', {exact: true}).fill(randomBytes(20).toString('hex'));
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);

    const seeded = await page.evaluate(async ({apiBase, state}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: 0, state}),
      });
      const body = await put.json();
      return {status: put.status, revision: body.revision};
    }, {apiBase: api.base, state: seedGarage()});
    expect(seeded.status).toBe(200);
    puts.length = 0;

    await page.goto(`${url}/app`, {waitUntil: 'domcontentloaded'});
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await mkdir(SCREENSHOTS, {recursive: true});

    await page.getByRole('button', {name: '↓ Export'}).click();
    await expect(page.getByRole('heading', {name: 'Export'})).toBeVisible();
    await expect(page.getByText('Selected: 2 vehicles')).toBeVisible();
    await expect(page.getByLabel('Simplified garage list')).toBeChecked();
    await expect(page.getByText(/Detail:\s*Simplified garage list/i)).toBeVisible();
    await expect(page.getByText(/1 locked \(inactive\) excluded/i)).toBeVisible();
    await expect(page.getByRole('button', {name: '↓ Backup JSON'})).toBeVisible();
    await expect(page.getByLabel(/Include detailed speed and nitro/i)).toHaveCount(0);
    await page.screenshot({path: join(SCREENSHOTS, '01-export-dialog-desktop.png'), animations: 'disabled'});
    await page.setViewportSize({width: 390, height: 844});
    await page.screenshot({path: join(SCREENSHOTS, '01-export-dialog-mobile.png'), animations: 'disabled'});
    await page.setViewportSize({width: 1280, height: 900});

    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const jsonDownload = await jsonDownloadPromise;
    await expect(page.locator('dialog.export-dialog [role="status"]')).toContainText(/Downloaded garage list JSON for 2 vehicles/i);
    expect(jsonDownload.suggestedFilename()).toMatch(/^garageledger-garage-list-.*\.json$/);
    const jsonText = await readFile(await jsonDownload.path(), 'utf8');
    const json = JSON.parse(jsonText);
    expect(json.schema).toBe('garageledger-garage-list-1');
    expect(json.summary_as_shown.total_cars).toBe(2);
    expect(json.cars).toHaveLength(2);
    expect(json.cars.map((c) => c.car_name_as_visible).sort()).toEqual(['Export One', 'Export Two']);
    expect(jsonText).not.toMatch(/csrf|password|session/i);
    expect(json.notes.join(' ')).toMatch(/owned-star reference/i);
    await page.getByRole('button', {name: 'Close'}).click();

    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel('CSV').click();
    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const csvDownload = await csvDownloadPromise;
    await expect(page.locator('dialog.export-dialog [role="status"]')).toContainText(/Downloaded garage list CSV for 2 vehicles/i);
    expect(csvDownload.suggestedFilename()).toMatch(/^garageledger-garage-list-.*\.csv$/);
    const csvText = await readFile(await csvDownload.path(), 'utf8');
    expect(csvText.split('\n')[0]).toContain('car_name_as_visible');
    expect(csvText.split('\n')[0]).toContain('current_rank');
    expect(csvText).toContain('Export One');
    expect(csvText).not.toContain('Export Three');
    expect(csvText).not.toContain('car_id');
    // Field parity vs simplified JSON
    for (const car of json.cars) {
      expect(csvText).toContain(car.car_name_as_visible);
    }
    await page.getByRole('button', {name: 'Close'}).click();

    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel(/Full analysis export \(garageledger-export-1\)/i).check();
    await expect(page.getByLabel(/Include detailed speed and nitro/i)).toBeVisible();
    const fullJsonPromise = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const fullJsonDownload = await fullJsonPromise;
    await expect(page.locator('dialog.export-dialog [role="status"]')).toContainText(/Downloaded full analysis JSON for 2 vehicles/i);
    expect(fullJsonDownload.suggestedFilename()).toMatch(/^garageledger-export-.*\.json$/);
    const fullJson = JSON.parse(await readFile(await fullJsonDownload.path(), 'utf8'));
    expect(fullJson.schema).toBe('garageledger-export-1');
    expect(fullJson.vehicle_count).toBe(2);
    expect(fullJson.notes.join(' ')).toMatch(/not a full workspace recovery|re-import/i);
    await page.getByRole('button', {name: 'Close'}).click();

    await page.getByRole('button', {name: '↓ Export'}).click();
    await page.getByLabel('Print / Save as PDF').click();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', {name: 'Confirm export'}).click();
    const popup = await popupPromise;
    await expect(page.locator('dialog.export-dialog [role="status"]')).toContainText(/Opened print window for 2 vehicles/i);
    await expect(page.locator('dialog.export-dialog [role="status"]')).toContainText(/did not write a PDF file/i);
    await expect(popup.locator('body')).toContainText('Print / Save as PDF');
    await expect(popup.locator('body')).toContainText('Export One');
    await expect(popup.locator('body')).toContainText('Vehicles 2');
    await popup.screenshot({path: join(SCREENSHOTS, '02-print-report.png'), animations: 'disabled'});
    await popup.close();
    await page.getByRole('button', {name: 'Close'}).click();

    const after = await page.evaluate(async (apiBase) => {
      const response = await fetch(`${apiBase}/workspace`, {credentials: 'include'});
      const body = await response.json();
      return {status: response.status, revision: body.revision};
    }, api.base);
    expect(after.status).toBe(200);
    expect(after.revision).toBe(seeded.revision);
    expect(puts).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await vite?.close().catch(() => {});
    await api?.stop?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
