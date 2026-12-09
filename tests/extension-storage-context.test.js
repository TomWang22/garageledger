import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');

function read(name) {
  return fs.readFileSync(path.join(EXT, name), 'utf8');
}

test('page-injected scripts never reference chrome.storage (demonstrated failure class)', () => {
  const collector = read('page-collector.js');
  const live = read('live-runner.js');
  assert.equal(/chrome\.storage/.test(collector), false);
  assert.equal(/chrome\.storage/.test(live), false);
  assert.match(live, /chrome\.runtime\.sendMessage/);
  assert.match(collector, /__garageledgerCollectVisible/);
});

test('trusted contexts own chrome.storage.local', () => {
  const bg = read('background.js');
  const popup = read('popup.js');
  const manifest = JSON.parse(read('manifest.json'));
  assert.match(bg, /chrome\.storage\.local/);
  assert.match(popup, /chrome\.storage\.local/);
  assert.match(popup, /requireExtensionStorage/);
  assert.ok(manifest.permissions.includes('storage'));
  assert.equal(manifest.background?.service_worker, 'background.js');
  assert.match(manifest.version, /^0\.10\./);
});

test('requireExtensionStorage reproduces the operator error when storage is missing', async () => {
  // Evaluate the guard in isolation with a fake chrome object.
  const popup = read('popup.js');
  const fnMatch = popup.match(/function requireExtensionStorage\(\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'requireExtensionStorage present');
  const requireExtensionStorage = new Function(`${fnMatch[0]}; return requireExtensionStorage;`)();

  globalThis.chrome = undefined;
  assert.throws(() => requireExtensionStorage(), /chrome API missing/);

  globalThis.chrome = {runtime: {}};
  assert.throws(() => requireExtensionStorage(), /chrome\.storage is undefined/);

  globalThis.chrome = {storage: {}};
  assert.throws(() => requireExtensionStorage(), /chrome\.storage\.local is unavailable/);

  const store = new Map();
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => (store.has(key) ? {[key]: store.get(key)} : {}),
        set: async (obj) => { for (const [k, v] of Object.entries(obj)) store.set(k, v); },
        remove: async (key) => { store.delete(key); },
      },
    },
  };
  assert.equal(typeof requireExtensionStorage().get, 'function');
  delete globalThis.chrome;
});
