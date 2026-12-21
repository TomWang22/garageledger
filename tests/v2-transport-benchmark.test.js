import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('product-wide transport benchmark records the three-protocol walk', async () => {
  const doc = await readFile(new URL('../docs/V2-TRANSPORT-BENCHMARK.md', import.meta.url), 'utf8');
  const json = JSON.parse(
    await readFile(new URL('../docs/v2-transport-benchmark.json', import.meta.url), 'utf8'),
  );

  assert.match(doc, /75 GETs: 25 paths/);
  assert.match(doc, /HTTP\/1.1, HTTP\/2, HTTP\/3/);
  assert.match(doc, /44059e26a0e3808a36258d0cec642feb680c9655b4234177cf2a96a2647368ce/);
  assert.match(doc, /80e3d59fb5fa0441dabbea52581eeade4168292e2d7752b08a5d7fc7c5457b08/);
  assert.match(doc, /nearest-rank|Nearest-rank/);
  assert.match(doc, /tw5126/);
  assert.match(doc, /\/catalog\/performance-release\/asec\/44/);
  assert.match(doc, /\/app\/garage/);
  assert.equal(json.route_count, 25);
  assert.equal(json.walk.gets, 75);
  assert.equal(json.walk.http1, '25/25');
  assert.equal(json.walk.http2, '25/25');
  assert.equal(json.walk.http3, '25/25');
  assert.equal(json.summary.fails, 0);
  assert.equal(json.summary.n, 1575);
  assert.equal(json.mux.http2.fails, 0);
  assert.equal(json.mux.http3.fails, 0);
  assert.equal(
    json.walk.pcap_sha256,
    '44059e26a0e3808a36258d0cec642feb680c9655b4234177cf2a96a2647368ce',
  );
});

test('transport benchmark runner stays on the v2 origin', async () => {
  const src = await readFile(new URL('../tools/run_transport_benchmark.mjs', import.meta.url), 'utf8');
  assert.match(src, /https:\/\/127\.0\.0\.1:8444/);
  assert.match(src, /--http3-only/);
  assert.match(src, /nearest-rank|nearestRank/);
  assert.match(src, /tw5126 credential freeze/);
  assert.doesNotMatch(src, /5544|5545|8501|8521|5191/);
});
