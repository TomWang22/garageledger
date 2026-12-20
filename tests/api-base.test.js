import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveApiBase} from '../src/api-base.js';
import {ownerArtworkAssetUrl} from '../src/artwork-import.js';

test('resolveApiBase keeps an explicit Vite API URL', () => {
  assert.equal(
    resolveApiBase({VITE_GL_API_URL: 'http://127.0.0.1:8791/', PROD: true}),
    'http://127.0.0.1:8791',
  );
});

test('resolveApiBase uses same-origin paths in a production build', () => {
  assert.equal(resolveApiBase({PROD: true}), '');
  assert.equal(ownerArtworkAssetUrl('', 'bmw-i8-roadster'), '/artwork/bmw-i8-roadster');
});

test('resolveApiBase keeps the Compose default during Vite dev', () => {
  assert.equal(resolveApiBase({PROD: false}), 'http://127.0.0.1:8787');
});
