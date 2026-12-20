import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HTTP1_REQUEST_CONCURRENCY,
  HTTP2_REQUEST_CONCURRENCY,
  browserHopProtocol,
  createLazyRequestQueue,
  createRequestQueue,
  requestConcurrencyLimit,
} from '../src/request-concurrency.js';
import {artworkQueue} from '../src/image-registry.js';

test('HTTP/1.1 and unknown hops keep the 6-request budget', () => {
  assert.equal(requestConcurrencyLimit('http/1.1'), HTTP1_REQUEST_CONCURRENCY);
  assert.equal(requestConcurrencyLimit(''), HTTP1_REQUEST_CONCURRENCY);
  assert.equal(requestConcurrencyLimit('http/1.0'), HTTP1_REQUEST_CONCURRENCY);
});

test('HTTP/2 and HTTP/3 hops raise the small-request budget', () => {
  assert.equal(requestConcurrencyLimit('h2'), HTTP2_REQUEST_CONCURRENCY);
  assert.equal(requestConcurrencyLimit('h3'), HTTP2_REQUEST_CONCURRENCY);
});

test('browserHopProtocol reads navigation timing when present', () => {
  const protocol = browserHopProtocol({
    getEntriesByType(type) {
      if (type === 'navigation') return [{nextHopProtocol: 'h2'}];
      return [];
    },
  });
  assert.equal(protocol, 'h2');
});

test('lazy queue waits until first acquire to read the hop protocol', async () => {
  let reads = 0;
  const queue = createLazyRequestQueue(() => {
    reads += 1;
    return 2;
  });
  assert.equal(reads, 0);
  await queue.acquire();
  await queue.acquire();
  assert.equal(reads, 1);
  assert.equal(queue.max, 2);
  assert.equal(queue.active, 2);
  let third = false;
  const pending = queue.acquire().then(() => {
    third = true;
  });
  await Promise.resolve();
  assert.equal(third, false);
  queue.release();
  await pending;
  assert.equal(third, true);
  queue.release();
  queue.release();
});

test('shared artwork queue stays lazy and usable', async () => {
  await artworkQueue.acquire();
  assert.equal(artworkQueue.active, 1);
  artworkQueue.release();
  assert.equal(artworkQueue.active, 0);
});

test('request queue still grants at most the configured slots', async () => {
  const queue = createRequestQueue(6);
  let granted = 0;
  const slots = [];
  for (let i = 0; i < 7; i++) slots.push(queue.acquire().then(() => { granted += 1; }));
  await Promise.resolve();
  assert.equal(granted, 6);
  queue.release();
  await slots[6];
  assert.equal(granted, 7);
});
