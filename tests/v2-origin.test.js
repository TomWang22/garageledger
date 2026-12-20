import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('v2 Caddy origin terminates HTTP/2 and compresses responses', async () => {
  const src = await readFile(new URL('../infra/Caddyfile.v2', import.meta.url), 'utf8');
  assert.match(src, /protocols h1 h2/);
  assert.match(src, /encode zstd gzip/);
  assert.match(src, /reverse_proxy 127\.0\.0\.1:\{\$GL_V2_API_PORT:8792\}/);
  assert.match(src, /Cache-Control "public, max-age=31536000, immutable"/);
});

test('v2 API stays loopback development with Secure cookies', async () => {
  const src = await readFile(new URL('../scripts/gl-v2-origin.sh', import.meta.url), 'utf8');
  assert.match(src, /export GL_ENV=development/);
  assert.match(src, /export GL_COOKIE_SECURE=true/);
  assert.doesNotMatch(src, /GL_ENV="\$\{GL_ENV:-production\}"/);
});

test('v2 origin prefers a locally trusted mkcert certificate', async () => {
  const src = await readFile(new URL('../scripts/gl-v2-origin.sh', import.meta.url), 'utf8');
  assert.match(src, /mkcert -cert-file/);
  assert.match(src, /127\.0\.0\.1 localhost/);
  assert.match(src, /cert_is_mkcert/);
});

test('v2 ensure restarts a healthy API when server code is stale', async () => {
  const src = await readFile(new URL('../scripts/gl-v2-origin.sh', import.meta.url), 'utf8');
  assert.match(src, /api_code_id/);
  assert.match(src, /api_is_stale/);
  assert.match(src, /stop_pidfile "\$API_PID_FILE"/);
  assert.match(src, /if ! api_healthy \|\| api_is_stale; then/);
});

test('JSON replies omit bodies for HEAD probes', async () => {
  const src = await readFile(new URL('../server/local.mjs', import.meta.url), 'utf8');
  assert.match(src, /res\.glOmitBody = req\.method === 'HEAD'/);
  assert.match(src, /if \(res\.glOmitBody\) req\.method = 'GET'/);
  assert.match(src, /if \(res\.glOmitBody\)/);
  assert.match(src, /res\.end\(\);/);
});

test('ADR records HTTP/2 at Caddy and HTTP/1.1 on the API upstream', async () => {
  const src = await readFile(new URL('../docs/adr/0001-http2-at-the-v2-origin.md', import.meta.url), 'utf8');
  assert.match(src, /HTTP\/2 is terminated at Caddy/);
  assert.match(src, /HTTP\/1\.1 on \*\*8792\*\* is the upstream protocol/);
  assert.match(src, /Status: Accepted/);
});
