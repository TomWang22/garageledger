import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {loadImageRegistry, resolveVehicleImage} from '../src/image-registry.js';
import {
  MAX_ARTWORK_BYTES,
  applyArtworkManifest,
  artworkAssetUrl,
  artworkRouteAllowed,
  canonicalCarId,
  dispatchArtworkDevRequest,
  dispatchOwnerArtworkRequest,
  importOperatorArtwork,
  ownerArtworkAssetUrl,
  ownerArtworkDirectory,
  listManagedArtworkIds,
  readManagedArtwork,
  removeOperatorArtwork,
} from '../src/artwork-import.js';

const COHORT = [
  ['bmw-i8-roadster', [30, 90, 180]],
  ['acura-2017-nsx', [180, 40, 40]],
  ['apollo-ie', [40, 140, 70]],
  ['bentley-mulliner-batur', [90, 70, 160]],
  ['ferrari-f80', [200, 120, 20]],
];

const TINY_WEBP = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
);
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxMTEhUTExMWFhUXGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGf/9k=',
  'base64',
);

const GLYPH = {
  a: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  b: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  c: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  d: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  e: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  f: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  i: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  l: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  m: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  n: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  o: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  p: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  r: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  s: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  t: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  u: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  w: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  x: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': null,
};

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

/** Solid-color PNG labeled as a test fixture, not vehicle photography. */
export function fixturePng(carId, rgb) {
  const scale = 3;
  const glyphWidth = 6 * scale;
  const width = 320;
  const height = 180;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const index = row + 1 + x * 3;
      raw[index] = rgb[0];
      raw[index + 1] = rgb[1];
      raw[index + 2] = rgb[2];
    }
  }
  function plot(x, y) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * stride + 1 + x * 3;
    raw[index] = 255;
    raw[index + 1] = 255;
    raw[index + 2] = 255;
  }
  const lines = ['test fixture', carId];
  let originY = 46;
  for (const line of lines) {
    let originX = Math.floor((width - line.length * glyphWidth) / 2);
    for (const character of line) {
      const glyph = GLYPH[character];
      if (character !== ' ' && !glyph) throw new Error(`Missing glyph ${character}`);
      if (glyph) {
        for (let gy = 0; gy < 7; gy += 1) {
          for (let gx = 0; gx < 5; gx += 1) {
            if (glyph[gy][gx] !== '1') continue;
            for (let sy = 0; sy < scale; sy += 1) {
              for (let sx = 0; sx < scale; sx += 1) plot(originX + gx * scale + sx, originY + gy * scale + sy);
            }
          }
        }
      }
      originX += glyphWidth;
    }
    originY += 7 * scale + 12;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const text = Buffer.concat([
    Buffer.from('Comment\0'),
    Buffer.from(`TEST FIXTURE ${carId} — not vehicle artwork`),
  ]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', text),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function tempRegistry() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gl-artwork-'));
}

function workspaceFile(directory) {
  const file = path.join(directory, 'personal-garage.json');
  const body = JSON.stringify({schema: 'garageledger-1', cars: [{raw: {carId: 'bmw-i8-roadster'}}]});
  fs.writeFileSync(file, body);
  return file;
}

function seedRemote(directory) {
  const doc = {
    schema: 'garageledger-image-registry/2',
    sources: {a9garage: {authorized: false}, asec: {authorized: false}},
    byCarId: {
      'bmw-i8-roadster': {
        source: 'a9garage',
        remoteUrl: 'https://example.invalid/bmw.webp',
        authorized: true,
      },
      'locked-remote': {
        source: 'asec',
        remoteUrl: 'https://example.invalid/locked.webp',
        authorized: false,
      },
    },
  };
  fs.writeFileSync(path.join(directory, 'registry.json'), `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

test('canonical car ids accept the cohort and reject traversal', () => {
  for (const [carId] of COHORT) assert.equal(canonicalCarId(carId), carId);
  for (const bad of [
    '../outside',
    '..',
    '.',
    '/etc/passwd',
    'bmw-i8-roadster/../../etc/passwd',
    'bmw-i8-roadster\\..\\secret',
    'BMW-I8',
    'bmw i8',
    'bmw-i8-roadster.png',
    'a'.repeat(65),
    '',
    null,
    'bmw-i8-roadster\0.png',
  ]) {
    assert.equal(canonicalCarId(bad), null, String(bad));
  }
});

test('import records an authorized operator_local override under the managed asset path', async () => {
  const directory = tempRegistry();
  const bytes = fixturePng('bmw-i8-roadster', [30, 90, 180]);
  const saved = await importOperatorArtwork({
    directory,
    carId: 'bmw-i8-roadster',
    bytes,
    rightsAffirmed: true,
    affirmedAt: '2026-12-10T00:00:00.000Z',
  });
  assert.equal(saved.carId, 'bmw-i8-roadster');
  assert.equal(saved.authorized, true);
  assert.equal(saved.source, 'operator_local');
  assert.equal(saved.localOverride, '/dev/artwork/bmw-i8-roadster');
  assert.equal(saved.mediaType, 'image/png');
  assert.equal(String(saved.absolutePath || ''), '');
  const stored = path.join(directory, 'assets', 'local', 'bmw-i8-roadster.png');
  assert.equal(fs.readFileSync(stored).equals(bytes), true);
  const doc = JSON.parse(fs.readFileSync(path.join(directory, 'registry.json'), 'utf8'));
  assert.equal(doc.schema, 'garageledger-image-registry/2');
  assert.equal(doc.byCarId['bmw-i8-roadster'].authorized, true);
  assert.equal(doc.byCarId['bmw-i8-roadster'].source, 'operator_local');
  assert.equal(doc.byCarId['bmw-i8-roadster'].localOverride, '/dev/artwork/bmw-i8-roadster');
  assert.equal(doc.byCarId['bmw-i8-roadster'].rights.declaration, 'operator_affirms_rights');
  assert.equal(doc.byCarId['bmw-i8-roadster'].rights.affirmedAt, '2026-12-10T00:00:00.000Z');
  const registry = loadImageRegistry({directory, env: {}});
  const resolved = resolveVehicleImage('bmw-i8-roadster', registry);
  assert.equal(resolved.status, 'ready');
  assert.equal(resolved.url, '/dev/artwork/bmw-i8-roadster');
  assert.equal(resolved.source, 'operator_local');
});

test('import rejects a missing rights declaration and writes nothing', async () => {
  const directory = tempRegistry();
  await assert.rejects(
    () => importOperatorArtwork({
      directory,
      carId: 'apollo-ie',
      bytes: fixturePng('apollo-ie', [40, 140, 70]),
      rightsAffirmed: false,
    }),
    /rights/i,
  );
  assert.equal(fs.existsSync(path.join(directory, 'registry.json')), false);
  assert.equal(fs.existsSync(path.join(directory, 'assets', 'local')), false);
});

test('import checks image content, type, and size', async () => {
  const directory = tempRegistry();
  const cases = [
    [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml'],
    [Buffer.from('<!DOCTYPE html><html></html>'), 'text/html'],
    [Buffer.from('GIF89a'), 'image/gif'],
    [TINY_WEBP.subarray(0, 8), 'image/webp'],
    [Buffer.alloc(MAX_ARTWORK_BYTES + 1, 1), 'image/png'],
  ];
  for (const [bytes, mediaType] of cases) {
    await assert.rejects(
      () => importOperatorArtwork({
        directory,
        carId: 'ferrari-f80',
        bytes,
        mediaType,
        rightsAffirmed: true,
      }),
      /image|type|large|content/i,
    );
  }
  const webp = await importOperatorArtwork({
    directory,
    carId: 'ferrari-f80',
    bytes: TINY_WEBP,
    mediaType: 'image/webp',
    rightsAffirmed: true,
  });
  assert.equal(webp.mediaType, 'image/webp');
  const jpeg = await importOperatorArtwork({
    directory,
    carId: 'ferrari-f80',
    bytes: TINY_JPEG,
    mediaType: 'image/jpeg',
    rightsAffirmed: true,
  });
  assert.equal(jpeg.mediaType, 'image/jpeg');
  assert.equal(fs.existsSync(path.join(directory, 'assets', 'local', 'ferrari-f80.webp')), false);
  assert.equal(fs.existsSync(path.join(directory, 'assets', 'local', 'ferrari-f80.jpg')), true);
  await assert.rejects(
    () => importOperatorArtwork({
      directory,
      carId: 'ferrari-f80',
      bytes: TINY_JPEG,
      mediaType: 'image/png',
      rightsAffirmed: true,
    }),
    /type|content/i,
  );
});

test('import rejects path traversal and does not follow a symlink out of the asset directory', async () => {
  const directory = tempRegistry();
  const outside = path.join(os.tmpdir(), `gl-artwork-outside-${process.pid}.png`);
  fs.writeFileSync(outside, Buffer.from('leave-me'));
  const localDir = path.join(directory, 'assets', 'local');
  fs.mkdirSync(localDir, {recursive: true});
  fs.symlinkSync(outside, path.join(localDir, 'bmw-i8-roadster.png'));
  await importOperatorArtwork({
    directory,
    carId: 'bmw-i8-roadster',
    bytes: fixturePng('bmw-i8-roadster', [30, 90, 180]),
    rightsAffirmed: true,
  });
  assert.equal(fs.readFileSync(outside).toString(), 'leave-me');
  assert.equal(fs.lstatSync(path.join(localDir, 'bmw-i8-roadster.png')).isSymbolicLink(), false);
  for (const carId of ['../outside', 'bmw-i8-roadster/../../etc/passwd', '/tmp/evil']) {
    await assert.rejects(
      () => importOperatorArtwork({
        directory,
        carId,
        bytes: TINY_WEBP,
        rightsAffirmed: true,
      }),
      /car id|path/i,
    );
  }
  const escaped = fs.readdirSync(directory).some((name) => name.includes('passwd') || name === 'outside');
  assert.equal(escaped, false);
  fs.rmSync(outside, {force: true});
});

test('import and remove never modify a workspace snapshot', async () => {
  const directory = tempRegistry();
  const snapshot = workspaceFile(directory);
  const before = fs.readFileSync(snapshot);
  await importOperatorArtwork({
    directory,
    carId: 'acura-2017-nsx',
    bytes: fixturePng('acura-2017-nsx', [180, 40, 40]),
    rightsAffirmed: true,
  });
  await removeOperatorArtwork({directory, carId: 'acura-2017-nsx'});
  assert.equal(fs.readFileSync(snapshot).equals(before), true);
  const registry = fs.readFileSync(path.join(directory, 'registry.json'), 'utf8');
  assert.equal(registry.includes('garageledger-1'), false);
  assert.equal(registry.includes('personal-garage'), false);
});

test('remove does not restore an unauthorized licensed_external remote', async () => {
  const directory = tempRegistry();
  const remoteUrl = 'https://example.invalid/unlicensed.webp';
  fs.writeFileSync(path.join(directory, 'registry.json'), `${JSON.stringify({
    schema: 'garageledger-image-registry/2',
    byCarId: {
      'ferrari-f80': {
        source: 'licensed_external',
        remoteUrl,
        authorized: false,
      },
    },
  }, null, 2)}\n`);
  await importOperatorArtwork({
    directory,
    carId: 'ferrari-f80',
    bytes: TINY_WEBP,
    rightsAffirmed: true,
  });
  const during = fs.readFileSync(path.join(directory, 'registry.json'), 'utf8');
  assert.equal(during.includes(remoteUrl), false);
  await removeOperatorArtwork({directory, carId: 'ferrari-f80'});
  const resolved = resolveVehicleImage('ferrari-f80', loadImageRegistry({directory, env: {}}));
  assert.equal(resolved.status, 'silhouette');
  assert.equal(resolved.url, '/silhouettes/generic-car.svg');
  assert.equal(JSON.stringify(resolved).includes(remoteUrl), false);
});

test('remove clears the local override and falls back to an authorized remote', async () => {
  const directory = tempRegistry();
  fs.writeFileSync(path.join(directory, 'registry.json'), `${JSON.stringify({
    schema: 'garageledger-image-registry/2',
    byCarId: {
      'apollo-ie': {
        source: 'licensed_external',
        remoteUrl: 'https://example.invalid/apollo.webp',
        authorized: true,
      },
    },
  }, null, 2)}\n`);
  await importOperatorArtwork({
    directory,
    carId: 'apollo-ie',
    bytes: TINY_WEBP,
    rightsAffirmed: true,
  });
  const during = resolveVehicleImage('apollo-ie', loadImageRegistry({directory, env: {}}));
  assert.equal(during.url, '/dev/artwork/apollo-ie');
  assert.equal(during.source, 'operator_local');
  const removed = await removeOperatorArtwork({directory, carId: 'apollo-ie'});
  assert.equal(removed.removed, true);
  assert.equal(fs.existsSync(path.join(directory, 'assets', 'local', 'apollo-ie.webp')), false);
  const after = resolveVehicleImage('apollo-ie', loadImageRegistry({directory, env: {}}));
  assert.equal(after.status, 'ready');
  assert.equal(after.url, 'https://example.invalid/apollo.webp');
  assert.equal(after.source, 'licensed_external');
  const doc = JSON.parse(fs.readFileSync(path.join(directory, 'registry.json'), 'utf8'));
  assert.equal(doc.byCarId['apollo-ie'].localOverride, undefined);
  assert.equal(doc.byCarId['apollo-ie'].source, 'licensed_external');
});

test('local artwork resolves when remote families are suppressed and removal falls back to the silhouette', async () => {
  const directory = tempRegistry();
  seedRemote(directory);
  await importOperatorArtwork({
    directory,
    carId: 'bmw-i8-roadster',
    bytes: fixturePng('bmw-i8-roadster', [30, 90, 180]),
    rightsAffirmed: true,
  });
  const registry = loadImageRegistry({directory, env: {}});
  const local = resolveVehicleImage('bmw-i8-roadster', registry);
  assert.equal(registry.authorized, false);
  assert.equal(local.status, 'ready');
  assert.equal(local.url, '/dev/artwork/bmw-i8-roadster');
  assert.equal(local.source, 'operator_local');
  const blocked = resolveVehicleImage('locked-remote', registry);
  assert.equal(blocked.status, 'silhouette');
  assert.equal(blocked.url, '/silhouettes/generic-car.svg');
  assert.equal(JSON.stringify(blocked).includes('example.invalid'), false);
  await removeOperatorArtwork({directory, carId: 'bmw-i8-roadster'});
  const fallen = resolveVehicleImage('bmw-i8-roadster', loadImageRegistry({directory, env: {}}));
  assert.equal(fallen.status, 'silhouette');
  assert.equal(fallen.url, '/silhouettes/generic-car.svg');
  assert.equal(JSON.stringify(fallen).includes('example.invalid'), false);
});

test('five-vehicle cohort fixtures import, replace, render, and remove without remote permission', async () => {
  const directory = tempRegistry();
  seedRemote(directory);
  const snapshot = workspaceFile(directory);
  const before = fs.readFileSync(snapshot);
  const imported = [];
  for (const [carId, rgb] of COHORT) {
    const bytes = fixturePng(carId, rgb);
    assert.match(bytes.toString('latin1'), new RegExp(`TEST FIXTURE ${carId}`));
    const saved = await importOperatorArtwork({
      directory,
      carId,
      bytes,
      rightsAffirmed: true,
      affirmedAt: '2026-12-10T00:00:00.000Z',
    });
    imported.push(saved);
  }
  const registry = loadImageRegistry({directory, env: {}});
  for (const saved of imported) {
    const resolved = resolveVehicleImage(saved.carId, registry);
    assert.equal(resolved.status, 'ready');
    assert.equal(resolved.url, `/dev/artwork/${saved.carId}`);
    assert.equal(resolved.source, 'operator_local');
    const served = readManagedArtwork(directory, saved.carId);
    assert.equal(served.mediaType, 'image/png');
    assert.match(served.bytes.toString('latin1'), new RegExp(`TEST FIXTURE ${saved.carId}`));
  }
  const replacement = fixturePng('ferrari-f80', [10, 10, 10]);
  await importOperatorArtwork({
    directory,
    carId: 'ferrari-f80',
    bytes: replacement,
    rightsAffirmed: true,
  });
  assert.equal(readManagedArtwork(directory, 'ferrari-f80').bytes.equals(replacement), true);
  assert.equal(listManagedArtworkIds(directory).length, 5);
  await removeOperatorArtwork({directory, carId: 'apollo-ie'});
  const afterRemove = loadImageRegistry({directory, env: {}});
  assert.equal(resolveVehicleImage('apollo-ie', afterRemove).status, 'silhouette');
  assert.equal(resolveVehicleImage('bentley-mulliner-batur', afterRemove).status, 'ready');
  assert.deepEqual(listManagedArtworkIds(directory), [
    'acura-2017-nsx',
    'bentley-mulliner-batur',
    'bmw-i8-roadster',
    'ferrari-f80',
  ]);
  assert.equal(fs.readFileSync(snapshot).equals(before), true);
  assert.equal(JSON.stringify(resolveVehicleImage('locked-remote', afterRemove)).includes('example.invalid'), false);
});

test('dev artwork route serves one managed car and rejects listing, traversal, and non-local mode', async () => {
  const directory = tempRegistry();
  const bytes = fixturePng('bentley-mulliner-batur', [90, 70, 160]);
  await importOperatorArtwork({
    directory,
    carId: 'bentley-mulliner-batur',
    bytes,
    rightsAffirmed: true,
  });
  assert.equal(artworkRouteAllowed({mode: 'local', identity: 'local'}), true);
  assert.equal(artworkRouteAllowed({mode: 'account', identity: 'account:abc'}), false);
  assert.equal(artworkRouteAllowed({mode: 'local', identity: null}), false);

  const ok = await dispatchArtworkDevRequest(mockReq({
    method: 'GET',
    url: '/dev/artwork/bentley-mulliner-batur',
  }), {mode: 'local', identity: 'local', directory});
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['Content-Type'], 'image/png');
  assert.equal(ok.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(Buffer.from(ok.body).equals(bytes), true);
  assert.equal(String(ok.headers['Content-Disposition']).includes('..'), false);

  const manifest = await dispatchArtworkDevRequest(mockReq({
    method: 'GET',
    url: '/dev/artwork-manifest',
  }), {mode: 'local', identity: 'local', directory});
  assert.equal(manifest.status, 200);
  const listed = JSON.parse(manifest.body);
  assert.deepEqual(listed, {carIds: ['bentley-mulliner-batur']});
  assert.equal(JSON.stringify(listed).includes('assets'), false);
  assert.equal(JSON.stringify(listed).includes('private'), false);

  for (const url of [
    '/dev/artwork',
    '/dev/artwork/',
    '/dev/artwork/../registry.json',
    '/dev/artwork/%2e%2e/registry.json',
    '/dev/artwork/bentley-mulliner-batur.png',
    '/dev/artwork/bentley-mulliner-batur/extra',
  ]) {
    const denied = await dispatchArtworkDevRequest(mockReq({method: 'GET', url}), {
      mode: 'local',
      identity: 'local',
      directory,
    });
    assert.notEqual(denied.status, 200, url);
    assert.equal(Buffer.from(denied.body).includes(bytes), false, url);
  }

  const foreign = await dispatchArtworkDevRequest(mockReq({
    method: 'GET',
    url: '/dev/artwork/bentley-mulliner-batur',
  }), {mode: 'account', identity: 'account:abc', directory});
  assert.equal(foreign.status, 403);
  assert.equal(Buffer.from(foreign.body).includes(Buffer.from([137, 80, 78, 71])), false);

  const ignored = await dispatchArtworkDevRequest(mockReq({method: 'GET', url: '/health'}), {
    mode: 'local',
    identity: 'local',
    directory,
  });
  assert.equal(ignored, null);
});

test('dev artwork put and delete enforce rights and stay on the canonical car', async () => {
  const directory = tempRegistry();
  const bytes = TINY_WEBP;
  const denied = await dispatchArtworkDevRequest(mockReq({
    method: 'PUT',
    url: '/dev/artwork/acura-2017-nsx',
    headers: {'content-type': 'image/webp'},
    body: bytes,
  }), {mode: 'local', identity: 'local', directory});
  assert.equal(denied.status, 400);
  assert.equal(fs.existsSync(path.join(directory, 'registry.json')), false);

  const saved = await dispatchArtworkDevRequest(mockReq({
    method: 'PUT',
    url: '/dev/artwork/acura-2017-nsx',
    headers: {'content-type': 'image/webp', 'x-artwork-rights': 'affirmed'},
    body: bytes,
  }), {mode: 'local', identity: 'local', directory});
  assert.equal(saved.status, 200);
  const payload = JSON.parse(saved.body);
  assert.equal(payload.localOverride, '/dev/artwork/acura-2017-nsx');
  assert.equal(payload.absolutePath, undefined);
  assert.equal(readManagedArtwork(directory, 'acura-2017-nsx').mediaType, 'image/webp');

  const removed = await dispatchArtworkDevRequest(mockReq({
    method: 'DELETE',
    url: '/dev/artwork/acura-2017-nsx',
  }), {mode: 'local', identity: 'local', directory});
  assert.equal(removed.status, 200);
  assert.equal(readManagedArtwork(directory, 'acura-2017-nsx'), null);
  const resolved = resolveVehicleImage('acura-2017-nsx', loadImageRegistry({directory, env: {}}));
  assert.equal(resolved.status, 'silhouette');
});

test('client manifest overlay points at the dev asset and does not invent remote urls', () => {
  const base = {
    authorized: false,
    byCarId: {
      'bmw-i8-roadster': {
        source: 'a9garage',
        remoteUrl: 'https://example.invalid/bmw.webp',
        authorized: true,
      },
    },
  };
  const next = applyArtworkManifest(base, {carIds: ['bmw-i8-roadster', '../evil']}, 'http://127.0.0.1:8787');
  assert.equal(next.byCarId['bmw-i8-roadster'].localOverride, 'http://127.0.0.1:8787/dev/artwork/bmw-i8-roadster');
  assert.equal(next.byCarId['bmw-i8-roadster'].source, 'operator_local');
  assert.equal(next.byCarId['bmw-i8-roadster'].authorized, true);
  assert.equal(next.byCarId['../evil'], undefined);
  assert.equal(artworkAssetUrl('http://127.0.0.1:8787/', 'ferrari-f80'), 'http://127.0.0.1:8787/dev/artwork/ferrari-f80');
  assert.equal(ownerArtworkAssetUrl('http://127.0.0.1:8791/', 'ferrari-f80'), 'http://127.0.0.1:8791/artwork/ferrari-f80');
  const ownerOverlay = applyArtworkManifest(base, {carIds: ['bmw-i8-roadster']}, 'http://127.0.0.1:8791', {mode: 'owner'});
  assert.equal(ownerOverlay.byCarId['bmw-i8-roadster'].localOverride, 'http://127.0.0.1:8791/artwork/bmw-i8-roadster');
  const cleared = applyArtworkManifest(next, {carIds: []}, 'http://127.0.0.1:8787');
  assert.equal(cleared.byCarId['bmw-i8-roadster'].localOverride, undefined);
  assert.equal(cleared.byCarId['bmw-i8-roadster'].remoteUrl, 'https://example.invalid/bmw.webp');
});

test('collection cards expose artwork import, change, remove, and a rights declaration', () => {
  const card = fs.readFileSync(new URL('../src/VehicleCard.jsx', import.meta.url), 'utf8');
  const page = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  const editor = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  const panel = fs.readFileSync(new URL('../src/ArtworkEditorPanel.jsx', import.meta.url), 'utf8');
  const hook = fs.readFileSync(new URL('../src/use-operator-artwork.js', import.meta.url), 'utf8');
  const server = fs.readFileSync(new URL('../server/local.mjs', import.meta.url), 'utf8');
  const artwork = fs.readFileSync(new URL('../src/VehicleArtwork.jsx', import.meta.url), 'utf8');
  const vite = fs.readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.match(card, /Artwork…/);
  assert.match(card, /I have the rights to use this image/);
  assert.match(card, /X-Artwork-Rights/);
  assert.match(card, /ownerArtworkAssetUrl/);
  assert.match(card, /artworkApi/);
  assert.match(page, /artworkApi/);
  assert.match(page, /useOperatorArtwork/);
  assert.match(page, /artworkRegistry/);
  assert.match(editor, /<ArtworkEditorPanel\b/);
  assert.match(panel, /Drag and drop/);
  assert.match(panel, /Replace artwork|Save artwork/);
  assert.match(panel, /Remove artwork/);
  assert.match(hook, /dev\/artwork-manifest/);
  assert.match(hook, /\/artwork-manifest/);
  assert.match(hook, /applyArtworkManifest/);
  assert.match(server, /dispatchArtworkDevRequest/);
  assert.match(server, /dispatchOwnerArtworkRequest/);
  assert.doesNotMatch(server, /express\.static|serve-static/);
  assert.match(artwork, /loading="lazy"/);
  assert.match(vite, /garageledger-deny-private/);
  assert.equal(card.includes('personal-garage.json'), false);
});

test('owner artwork route is session-scoped and isolated per account', async () => {
  const ownerA = 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const ownerB = 'account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-owner-art-'));
  const dirA = ownerArtworkDirectory(ownerA, root);
  const dirB = ownerArtworkDirectory(ownerB, root);
  assert.equal(dirA, path.join(root, 'private', 'image-registry', 'owners', 'account-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'));
  for (const bad of ['local', 'personal-garage', 'account:../x', undefined]) {
    assert.throws(() => ownerArtworkDirectory(bad, root), bad);
  }

  for (const identity of [null, 'local']) {
    const anon = await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url: '/artwork-manifest'}), {identity, directory: dirA});
    assert.equal(anon.status, 401);
  }

  const saved = await dispatchOwnerArtworkRequest(mockReq({
    method: 'PUT',
    url: '/artwork/acura-2017-nsx',
    headers: {'content-type': 'image/webp', 'x-artwork-rights': 'affirmed'},
    body: TINY_WEBP,
  }), {identity: ownerA, directory: dirA});
  assert.equal(saved.status, 200);
  assert.equal(JSON.parse(saved.body).localOverride, '/artwork/acura-2017-nsx');

  const mine = await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url: '/artwork/acura-2017-nsx'}), {identity: ownerA, directory: dirA});
  assert.equal(mine.status, 200);
  const theirs = await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url: '/artwork/acura-2017-nsx'}), {identity: ownerB, directory: dirB});
  assert.equal(theirs.status, 404);
  const manifestB = await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url: '/artwork-manifest'}), {identity: ownerB, directory: dirB});
  assert.deepEqual(JSON.parse(manifestB.body), {carIds: []});

  for (const url of ['/artwork', '/artwork/', '/artwork/../registry.json', '/artwork/%2e%2e/x', '/artwork/acura-2017-nsx.webp']) {
    const denied = await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url}), {identity: ownerA, directory: dirA});
    assert.equal(denied.status, 400, url);
  }
  assert.equal(await dispatchOwnerArtworkRequest(mockReq({method: 'GET', url: '/dev/artwork/acura-2017-nsx'}), {identity: ownerA}), null);
  assert.equal(await dispatchArtworkDevRequest(mockReq({method: 'GET', url: '/artwork/acura-2017-nsx'}), {mode: 'local', identity: 'local'}), null);
});

test('failed owner upload preserves the previous managed artwork', async () => {
  const owner = 'account:cccccccc-cccc-cccc-cccc-cccccccccccc';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-owner-preserve-'));
  const directory = ownerArtworkDirectory(owner, root);
  const putOk = await dispatchOwnerArtworkRequest(mockReq({
    method: 'PUT',
    url: '/artwork/bmw-i8-roadster',
    headers: {'content-type': 'image/webp', 'x-artwork-rights': 'affirmed'},
    body: TINY_WEBP,
  }), {identity: owner, directory});
  assert.equal(putOk.status, 200);
  const before = readManagedArtwork(directory, 'bmw-i8-roadster');
  assert.ok(before);

  const rejected = await dispatchOwnerArtworkRequest(mockReq({
    method: 'PUT',
    url: '/artwork/bmw-i8-roadster',
    headers: {'content-type': 'text/plain', 'x-artwork-rights': 'affirmed'},
    body: Buffer.from('not-an-image'),
  }), {identity: owner, directory});
  assert.equal(rejected.status, 400);

  const after = readManagedArtwork(directory, 'bmw-i8-roadster');
  assert.deepEqual(after.bytes, before.bytes);
  assert.equal(after.mediaType, before.mediaType);
});

function mockReq({method, url, headers = {}, body = Buffer.alloc(0)}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  return {
    method,
    url,
    headers,
    async *[Symbol.asyncIterator]() {
      if (payload.length) yield payload;
    },
  };
}
