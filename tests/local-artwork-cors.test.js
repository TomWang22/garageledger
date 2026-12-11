import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {devAllowedOrigins, handleDevCors} from '../server/dev-cors.mjs';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

test('preflight for PUT /dev/artwork/:carId allows X-Artwork-Rights from the vite origin', async () => {
  const carId = 'bmw-i8-roadster';
  const server = http.createServer((req, res) => {
    if (handleDevCors(req, res, devAllowedOrigins({}))) return;
    res.writeHead(404);
    res.end();
  });
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/dev/artwork/${carId}`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type,x-artwork-rights',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
    const allowedHeaders = response.headers.get('access-control-allow-headers') || '';
    assert.equal(
      allowedHeaders.split(',').map((part) => part.trim().toLowerCase()).includes('x-artwork-rights'),
      true,
      allowedHeaders,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('credentialed preflight allows JSON deletion with CSRF for allow-listed origins only', async () => {
  const server = http.createServer((req, res) => {
    if (handleDevCors(req, res, devAllowedOrigins({}))) return;
    res.writeHead(404);
    res.end();
  });
  const port = await listen(server);
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/workspace`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'Access-Control-Request-Method': 'DELETE',
        'Access-Control-Request-Headers': 'content-type,x-csrf-token',
      },
    });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
    const allowedHeaders = (ok.headers.get('access-control-allow-headers') || '').split(',').map((part) => part.trim().toLowerCase());
    assert.ok(allowedHeaders.includes('x-csrf-token'));
    assert.ok(allowedHeaders.includes('content-type'));
    assert.match(ok.headers.get('access-control-allow-methods'), /DELETE/);

    const foreign = await fetch(`http://127.0.0.1:${port}/auth/login`, {
      method: 'OPTIONS',
      headers: {Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST'},
    });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get('access-control-allow-credentials'), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local server preflight uses the shared dev CORS policy', () => {
  const source = fs.readFileSync(new URL('../server/local.mjs', import.meta.url), 'utf8');
  assert.match(source, /handleDevCors\(req, res, allowed\)/);
  assert.doesNotMatch(source, /Access-Control-Allow-Headers/);
});
