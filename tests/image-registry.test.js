import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  artworkDisplayStatus,
  artworkUsesPlaceholder,
  createArtworkQueue,
  handleArtworkError,
  loadImageRegistry,
  resolveVehicleImage,
} from '../src/image-registry.js';
import {buildPrivateImageMap} from '../tools/build_private_image_map.mjs';

const ASPECT = '16 / 9';

function registryFrom(files, env = {}) {
  return loadImageRegistry({
    env,
    state: undefined,
    readText(name) {
      return Object.prototype.hasOwnProperty.call(files, name) ? files[name] : null;
    },
  });
}

test('unauthorized registry resolves to a placeholder and does not read the map', () => {
  let mapReads = 0;
  const registry = loadImageRegistry({
    env: {},
    readText(name) {
      if (name === 'a9-lite-map.json') mapReads += 1;
      if (name === 'reuse_authorized.json') return JSON.stringify({reuse_authorized: false});
      return null;
    },
  });
  const resolved = resolveVehicleImage('lotus-e-r9', registry);
  assert.equal(registry.authorized, false);
  assert.deepEqual(registry.byCarId, {});
  assert.equal(mapReads, 0);
  assert.equal(resolved.status, 'unauthorized');
  assert.equal(resolved.url, undefined);
  assert.equal(resolved.sizeHint, ASPECT);
  assert.equal(artworkUsesPlaceholder(resolved), true);
});

test('missing auth file and a non-1 env stay unauthorized', () => {
  const missing = registryFrom({}, {GL_IMAGE_REUSE_AUTHORIZED: 'true'});
  assert.equal(missing.authorized, false);
  assert.equal(resolveVehicleImage('any-car', missing).status, 'unauthorized');
  const word = registryFrom(
    {reuse_authorized: JSON.stringify({reuse_authorized: 'true'})},
    {},
  );
  assert.equal(word.authorized, false);
});

test('reuse_authorized.json true loads only the map and resolves a url', () => {
  const seen = [];
  const registry = loadImageRegistry({
    env: {},
    readText(name) {
      seen.push(name);
      if (name === 'reuse_authorized.json') return JSON.stringify({reuse_authorized: true});
      if (name === 'a9-lite-map.json') {
        return JSON.stringify({
          schema: 'garageledger-image-registry/1',
          byCarId: {'lotus-e-r9': {remoteUrl: 'https://example.invalid/lotus.jpg'}},
        });
      }
      return null;
    },
  });
  assert.deepEqual(seen, ['reuse_authorized.json', 'a9-lite-map.json']);
  const resolved = resolveVehicleImage('lotus-e-r9', registry);
  assert.equal(registry.authorized, true);
  assert.equal(resolved.status, 'ready');
  assert.equal(resolved.url, 'https://example.invalid/lotus.jpg');
  assert.equal(resolved.sizeHint, ASPECT);
  assert.equal(artworkUsesPlaceholder(resolved), false);
});

test('GL_IMAGE_REUSE_AUTHORIZED=1 authorizes even when the flag file is false', () => {
  const registry = registryFrom({
    'reuse_authorized.json': JSON.stringify({reuse_authorized: false}),
    'a9-lite-map.json': JSON.stringify({
      byCarId: {a: {remoteUrl: 'https://example.invalid/a.jpg'}},
    }),
  }, {GL_IMAGE_REUSE_AUTHORIZED: '1'});
  assert.equal(registry.authorized, true);
  assert.equal(resolveVehicleImage('a', registry).status, 'ready');
});

test('authorized missing id resolves to a placeholder', () => {
  const registry = {authorized: true, byCarId: {}};
  const resolved = resolveVehicleImage('missing-car', registry);
  assert.equal(resolved.status, 'placeholder');
  assert.equal(resolved.url, undefined);
  assert.equal(artworkUsesPlaceholder(resolved), true);
});

test('authorized entry with an explicit false stays a placeholder', () => {
  const registry = {
    authorized: true,
    byCarId: {a: {remoteUrl: 'https://example.invalid/a.jpg', authorized: false}},
  };
  const resolved = resolveVehicleImage('a', registry);
  assert.equal(resolved.status, 'placeholder');
  assert.equal(resolved.url, undefined);
});

test('local override wins over the remote url without mutating the entry', () => {
  const entry = {
    remoteUrl: 'https://example.invalid/remote.jpg',
    localOverride: 'https://example.invalid/local.jpg',
  };
  const registry = {authorized: true, byCarId: {a: entry}};
  const resolved = resolveVehicleImage('a', registry);
  assert.equal(resolved.status, 'ready');
  assert.equal(resolved.url, 'https://example.invalid/local.jpg');
  assert.deepEqual(entry, {
    remoteUrl: 'https://example.invalid/remote.jpg',
    localOverride: 'https://example.invalid/local.jpg',
  });
});

test('broken-image callback drops the url and does not ask for a retry', () => {
  const ready = {
    status: 'ready',
    url: 'https://example.invalid/broken.jpg',
    sizeHint: ASPECT,
  };
  const next = handleArtworkError(ready);
  assert.equal(next.status, 'placeholder');
  assert.equal(next.url, undefined);
  assert.equal(next.sizeHint, ASPECT);
  assert.equal(next.retry, undefined);
  assert.equal(artworkUsesPlaceholder(next), true);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.url, 'https://example.invalid/broken.jpg');
});

test('load and resolve never mutate a workspace state object', () => {
  const state = {
    cars: [{raw: {carId: 'lotus-e-r9'}, current: {rank: 1}}],
    catalog: {provider: 'test'},
  };
  const before = structuredClone(state);
  Object.freeze(state);
  Object.freeze(state.cars);
  Object.freeze(state.cars[0]);
  Object.freeze(state.cars[0].raw);
  Object.freeze(state.cars[0].current);
  Object.freeze(state.catalog);
  const registry = loadImageRegistry({
    state,
    env: {GL_IMAGE_REUSE_AUTHORIZED: '1'},
    readText(name) {
      if (name === 'a9-lite-map.json') {
        return JSON.stringify({
          byCarId: {'lotus-e-r9': {remoteUrl: 'https://example.invalid/lotus.jpg'}},
        });
      }
      return null;
    },
  });
  resolveVehicleImage(state.cars[0].raw.carId, registry);
  handleArtworkError(resolveVehicleImage(state.cars[0].raw.carId, registry));
  assert.deepEqual(state, before);
  assert.equal(state.cars[0].raw.image, undefined);
  assert.equal(state.imageRegistry, undefined);
});

test('a missing or broken map does not throw when the gate is open', () => {
  const missing = registryFrom({'reuse_authorized.json': JSON.stringify({reuse_authorized: true})});
  assert.equal(missing.authorized, true);
  assert.deepEqual(missing.byCarId, {});
  assert.equal(resolveVehicleImage('a', missing).status, 'placeholder');
  const broken = registryFrom({
    'reuse_authorized.json': JSON.stringify({reuse_authorized: true}),
    'a9-lite-map.json': '{',
  });
  assert.equal(broken.authorized, true);
  assert.deepEqual(broken.byCarId, {});
});

test('default reader uses the private registry directory and stays unauthorized without the flag', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-image-registry-'));
  try {
    const unauthorized = loadImageRegistry({env: {}, directory, state: {cars: []}});
    assert.equal(unauthorized.authorized, false);
    assert.deepEqual(unauthorized.byCarId, {});
    fs.writeFileSync(path.join(directory, 'reuse_authorized.json'), JSON.stringify({reuse_authorized: true}));
    fs.writeFileSync(path.join(directory, 'a9-lite-map.json'), JSON.stringify({
      byCarId: {a: {remoteUrl: 'https://example.invalid/from-disk.jpg'}},
    }));
    fs.writeFileSync(path.join(directory, 'other.json'), JSON.stringify({
      byCarId: {a: {remoteUrl: 'https://example.invalid/ignored.jpg'}},
    }));
    const authorized = loadImageRegistry({env: {}, directory});
    assert.equal(resolveVehicleImage('a', authorized).url, 'https://example.invalid/from-disk.jpg');
    assert.equal(fs.readdirSync(directory).includes('other.json'), true);
  } finally {
    fs.rmSync(directory, {recursive: true, force: true});
  }
});

test('artwork queue reuses a released slot so later acquires proceed', async () => {
  const queue = createArtworkQueue(6);
  const held = [];
  for (let i = 0; i < 6; i++) held.push(queue.acquire());
  await Promise.all(held);
  assert.equal(queue.active, 6);
  let seventhGranted = false;
  const seventh = queue.acquire().then(() => {
    seventhGranted = true;
  });
  await Promise.resolve();
  assert.equal(seventhGranted, false);
  assert.equal(queue.waiting, 1);
  queue.release();
  await seventh;
  assert.equal(seventhGranted, true);
  assert.equal(queue.active, 6);
  assert.equal(queue.waiting, 0);
  for (let i = 0; i < 6; i++) queue.release();
  assert.equal(queue.active, 0);
  const again = [];
  for (let i = 0; i < 6; i++) again.push(queue.acquire());
  await Promise.all(again);
  assert.equal(queue.active, 6);
  assert.equal(queue.waiting, 0);
  for (let i = 0; i < 6; i++) queue.release();
  assert.equal(queue.active, 0);
});

test('artwork display status is ready only while the image is showing', () => {
  assert.equal(artworkDisplayStatus({showing: true, waiting: false, status: 'ready'}), 'ready');
  assert.equal(artworkDisplayStatus({showing: false, waiting: true, status: 'ready'}), 'waiting');
  assert.equal(artworkDisplayStatus({showing: false, waiting: false, status: 'placeholder'}), 'placeholder');
  assert.equal(artworkDisplayStatus({showing: false, waiting: false, status: 'unauthorized'}), 'unauthorized');
});

test('artwork queue grants at most 6 concurrent slots', async () => {
  const queue = createArtworkQueue(6);
  let granted = 0;
  const slots = [];
  for (let i = 0; i < 7; i++) slots.push(queue.acquire().then(() => { granted += 1; }));
  await Promise.resolve();
  assert.equal(granted, 6);
  assert.equal(queue.waiting, 1);
  queue.release();
  await slots[6];
  assert.equal(granted, 7);
  assert.equal(queue.active, 6);
  assert.equal(queue.max, 6);
});

test('map builder keys canonical ids and does not invent urls for misses', () => {
  const lite = {
    v: 1,
    img_base: 'https://example.invalid/base/',
    cars: [
      [1, 'Mitsubishi', 'Lancer X Evolution', 1, 4, 0, 'lancer.jpg', '', 0, [1, 160, 1, 1, 1], null],
      [2, 'Lotus', 'E-R9', 3, 5, 0, 'lotus.jpg', '', 0, [1, 160, 1, 1, 1], null],
    ],
  };
  const garage = [
    {carId: 'mitsubishi-lancer-evolution-x', car: 'Mitsubishi Lancer Evolution X', locked: false},
    {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false},
    {carId: 'ferrari-f80', car: 'Ferrari F80', locked: false},
    {carId: 'locked-car', car: 'Locked Car', locked: true},
  ];
  const before = structuredClone(garage);
  const {map, misses} = buildPrivateImageMap({liteDoc: lite, garageCars: garage});
  assert.deepEqual(garage, before);
  assert.equal(map.schema, 'garageledger-image-registry/1');
  assert.equal(map.byCarId['lotus-e-r9'].remoteUrl, 'https://example.invalid/base/lotus.jpg');
  assert.equal(map.byCarId['mitsubishi-lancer-evolution-x'].remoteUrl, 'https://example.invalid/base/lancer.jpg');
  assert.equal(map.byCarId['mitsubishi-lancer-x-evolution'].remoteUrl, 'https://example.invalid/base/lancer.jpg');
  assert.equal(map.byCarId['ferrari-f80'], undefined);
  assert.equal(misses.unlocked, 3);
  assert.equal(misses.exactSlugMisses, 2);
  assert.equal(misses.resolved[0].carId, 'mitsubishi-lancer-evolution-x');
  assert.equal(misses.resolved[0].liteSlug, 'mitsubishi-lancer-x-evolution');
  assert.equal(misses.resolved[0].remoteUrl, undefined);
  assert.equal(misses.unresolved[0].carId, 'ferrari-f80');
  assert.equal(misses.unresolved[0].remoteUrl, undefined);
  assert.match(misses.unresolved[0].note, /do not invent a URL/i);
  assert.equal(JSON.stringify(misses).includes('example.invalid'), false);
});

test('VehicleArtwork uses lazy loading, a fixed aspect, the error callback, and the shared queue', () => {
  const src = fs.readFileSync(new URL('../src/VehicleArtwork.jsx', import.meta.url), 'utf8');
  assert.match(src, /loading="lazy"/);
  assert.match(src, /handleArtworkError/);
  assert.match(src, /artworkQueue/);
  assert.match(src, /onError/);
  assert.match(src, /onLoad=\{releaseSlot\}/);
  assert.match(src, /releaseSlot\(\)/);
  assert.match(src, /artworkDisplayStatus/);
  assert.match(src, /16 \/ 9/);
  assert.match(src, /thumb/);
  assert.match(src, /card/);
  assert.match(src, /compare/);
});
