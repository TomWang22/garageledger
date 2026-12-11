import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {collectionImageRegistry} from '../src/collection-page.js';
import {resolveVehicleImage} from '../src/image-registry.js';
import {operatorArtworkRegistry} from '../src/use-operator-artwork.js';

const workspace = fs.readFileSync(new URL('../src/CompareWorkspace.jsx', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../src/ComparePage.jsx', import.meta.url), 'utf8');
const selector = fs.readFileSync(new URL('../src/VehicleSelector.jsx', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
const hook = fs.readFileSync(new URL('../src/use-operator-artwork.js', import.meta.url), 'utf8');

test('compare registry applies local dev artwork and drops unauthorized remotes', () => {
  const base = collectionImageRegistry(() => ({
    authorized: false,
    byCarId: {
      'bmw-i8-roadster': {
        source: 'a9garage',
        remoteUrl: 'https://example.invalid/bmw.webp',
        authorized: false,
      },
      'ferrari-f80': {
        source: 'operator_local',
        authorized: true,
        localOverride: 'file://stale/ferrari.webp',
      },
      leaked: {remoteUrl: 'https://example.invalid/leak.webp'},
    },
  }));
  const closed = operatorArtworkRegistry(base, undefined, {carIds: ['bmw-i8-roadster', 'ferrari-f80']});
  assert.equal(resolveVehicleImage('bmw-i8-roadster', closed).status, 'silhouette');
  assert.equal(closed.byCarId['bmw-i8-roadster'], undefined);
  assert.equal(JSON.stringify(closed).includes('/dev/artwork'), false);
  assert.equal(JSON.stringify(closed).includes('example.invalid'), false);

  const registry = operatorArtworkRegistry(
    base,
    'http://127.0.0.1:8787',
    {carIds: ['bmw-i8-roadster', 'ferrari-f80', '../evil']},
  );
  const bmw = resolveVehicleImage('bmw-i8-roadster', registry);
  const ferrari = resolveVehicleImage('ferrari-f80', registry);
  assert.equal(bmw.status, 'ready');
  assert.equal(bmw.source, 'operator_local');
  assert.equal(bmw.url, 'http://127.0.0.1:8787/dev/artwork/bmw-i8-roadster');
  assert.equal(ferrari.url, 'http://127.0.0.1:8787/dev/artwork/ferrari-f80');
  assert.equal(registry.byCarId['bmw-i8-roadster'].remoteUrl, undefined);
  assert.equal(registry.byCarId['ferrari-f80'].remoteUrl, undefined);
  assert.equal(registry.byCarId['../evil'], undefined);
  assert.equal(registry.byCarId.leaked, undefined);
  assert.equal(resolveVehicleImage('leaked', registry).status, 'silhouette');
  assert.equal(JSON.stringify(registry).includes('example.invalid'), false);
  assert.equal(registry.authorized, false);
});

test('compare cards, selector thumbs and selected strip receive the operator artwork registry', () => {
  assert.match(main, /const artworkMode=localSession\?'owner':session\?null:'dev'/);
  assert.match(main, /const artworkApi=artworkMode\?API:undefined/);
  assert.equal(main.match(/artworkApi=\{artworkApi\}/g).length, 2);
  assert.match(main, /<CompareWorkspace artworkApi=\{artworkApi\} artworkMode=\{artworkMode\|\|'dev'\}/);
  assert.match(workspace, /useOperatorArtwork\(props\.artworkApi,\s*\{mode: props\.artworkMode === 'owner' \? 'owner' : 'dev'\}\)/);
  assert.match(workspace, /<ComparePage[\s\S]*registry=\{registry\}/);
  assert.match(workspace, /<VehicleArtwork carId=\{c\.raw\.carId\} size="compare" alt=\{c\.raw\.car\} registry=\{registry\}/);
  assert.match(workspace, /data-vehicles=\{selected\.length\}/);
  assert.match(page, /<VehicleSelector[\s\S]*registry=\{registry\}/);
  assert.match(page, /<VehicleArtwork carId=\{id\} size="thumb" alt="" registry=\{registry\}/);
  assert.match(selector, /<VehicleArtwork carId=\{option\.id\} size="thumb" alt="" registry=\{registry\}/);
  assert.match(hook, /collectionImageRegistry/);
  assert.match(hook, /applyArtworkManifest/);
  assert.match(hook, /\/dev\/artwork-manifest/);
  assert.match(hook, /\/artwork-manifest/);
  assert.equal(hook.includes('personal-garage'), false);
  assert.equal(workspace.includes('personal-garage'), false);
});

test('owner mode applyArtworkManifest uses /artwork URLs', () => {
  const base = collectionImageRegistry(() => ({authorized: false, byCarId: {}}));
  const registry = operatorArtworkRegistry(
    base,
    'http://127.0.0.1:8791',
    {carIds: ['bmw-i8-roadster']},
    {mode: 'owner'},
  );
  const bmw = resolveVehicleImage('bmw-i8-roadster', registry);
  assert.equal(bmw.url, 'http://127.0.0.1:8791/artwork/bmw-i8-roadster');
  assert.equal(JSON.stringify(registry).includes('/dev/artwork'), false);
});
