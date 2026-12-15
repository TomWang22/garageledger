import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {detectA9DetailsFormat} from '../src/a9-details.js';

const FIX = new URL('./fixtures/a9-packed-v1/', import.meta.url);

function load(name) {
  return JSON.parse(fs.readFileSync(new URL(name, FIX), 'utf8'));
}

test('detects legacy list-shaped A9 details documents', () => {
  assert.equal(detectA9DetailsFormat([load('venom-list-detail.json')]), 'list');
});

test('detects packed v1 A9 details documents', () => {
  assert.equal(detectA9DetailsFormat(load('venom-packed-v1-snippet.json')), 'packed_v1');
});

test('fails closed on unknown packed major version', () => {
  assert.throws(() => detectA9DetailsFormat(load('unknown-format.json')), /unknown A9 details format/i);
});

test('fails closed on null or empty input', () => {
  assert.throws(() => detectA9DetailsFormat(null), /unknown A9 details format/i);
  assert.throws(() => detectA9DetailsFormat({}), /unknown A9 details format/i);
});
