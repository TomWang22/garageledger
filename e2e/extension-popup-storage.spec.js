import {test, expect} from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');

function contentType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

async function startExtensionStaticServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0].replace(/^\//, '') || 'popup.html');
    const file = path.normalize(path.join(EXT, rel));
    if (!file.startsWith(EXT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('missing');
      return;
    }
    res.writeHead(200, {'content-type': contentType(file)});
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  return {server, base: `http://127.0.0.1:${port}`};
}

test.describe('extension popup storage context', () => {
  /** Demonstrates the operator failure: chrome exists but chrome.storage is undefined. */
  test('popup surfaces explicit error when chrome.storage is missing', async ({browser}) => {
    const {server, base} = await startExtensionStaticServer();
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => {
      // Mimic a broken / non-extension context that still exposes a partial chrome object.
      window.chrome = {
        runtime: {sendMessage: async () => ({ok: false})},
        tabs: {query: async () => []},
        scripting: {executeScript: async () => []},
        // storage intentionally omitted → reading .local throws the demonstrated error
      };
    });
    await page.goto(`${base}/popup.html`);
    await expect(page.locator('#status')).toContainText(/chrome\.storage is undefined|Initialization failed/i);
    await expect(page.locator('#start')).toBeDisabled();
    await page.locator('#start').evaluate((el) => el.disabled = false);
    await page.locator('#start').click();
    await expect(page.locator('#status')).toContainText(/chrome\.storage is undefined|Session not ready|Start Capture failed/i);
    await context.close();
    server.close();
  });

  test('popup enables capture only after successful Load with storage present', async ({browser}) => {
    const {server, base} = await startExtensionStaticServer();
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => {
      const store = new Map();
      window.chrome = {
        runtime: {
          sendMessage: async (msg) => {
            if (msg?.type === 'ping') return {ok: true, hasStorage: true, context: 'mock'};
            if (msg?.type === 'set-live') return {ok: true, live: msg.patch};
            return {ok: true};
          },
        },
        tabs: {query: async () => [{id: 1, url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph'}]},
        scripting: {executeScript: async () => [{result: {installed: true}}]},
        storage: {
          local: {
            get: async (key) => (store.has(key) ? {[key]: store.get(key)} : {}),
            set: async (obj) => { for (const [k, v] of Object.entries(obj)) store.set(k, v); },
            remove: async (key) => { store.delete(key); },
          },
        },
      };
    });
    await page.goto(`${base}/popup.html`);
    await expect(page.locator('#status')).toContainText(/Storage OK/i);
    await expect(page.locator('#start')).toBeDisabled();

    const ownership = {
      a9garage_export: 1,
      exported_at: '2026-12-08T00:00:00.000Z',
      cars: [
        {car: 'A', carId: 'car-a', locked: false},
        {car: 'B', carId: 'car-b', locked: true},
      ],
    };
    await page.locator('#file').setInputFiles({
      name: 'ownership.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(ownership)),
    });
    await page.locator('#load').click();
    await expect(page.locator('#status')).toContainText(/Initialization OK|session started for 1/i);
    await expect(page.locator('#start')).toBeEnabled();
    await expect(page.locator('#add')).toBeEnabled();
    await expect(page.locator('#export')).toBeEnabled();

    // Persistence across popup "closure": re-open page with same mock store is separate;
    // here verify session remains in chrome.storage after load.
    const stored = await page.evaluate(async () => {
      const data = await chrome.storage.local.get('garageledger_capture_session_v1');
      return data.garageledger_capture_session_v1;
    });
    expect(stored.expected_unlocked).toBe(1);
    expect(stored._ownership.cars).toHaveLength(2);

    await context.close();
    server.close();
  });
});
