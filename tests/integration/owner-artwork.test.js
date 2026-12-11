/**
 * Authenticated owner artwork HTTP acceptance on disposable accounts (PG 5556).
 * Never touches live personal-garage / tw5126.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';
import {hashPassword} from '../../server/password-auth.mjs';
import {MAX_ARTWORK_BYTES} from '../../src/artwork-import.js';

const OWNER_PASSWORD = 'artwork owner passphrase 2026';
const OTHER_PASSWORD = 'artwork other passphrase 2026';

/** Synthetic fixtures — not vehicle photography. */
const WEBP_A = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
);
const JPEG_B = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxMTEhUTExMWFhUXGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGf/9k=',
  'base64',
);

function client(base) {
  let cookie = null;
  let csrf = null;
  async function call(path, {method = 'GET', body, headers = {}, withCsrf = true, raw = false, contentType} = {}) {
    const h = {...headers};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined && contentType) h['Content-Type'] = contentType;
    else if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
    if (withCsrf && csrf && method !== 'GET') h['X-CSRF-Token'] = csrf;
    const payload = body === undefined ? undefined : (raw || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    const r = await fetch(base + path, {method, headers: h, body: payload});
    const setCookie = r.headers.get('set-cookie');
    const buf = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }
    return {status: r.status, body: json, bytes: buf, setCookie, headers: r.headers};
  }
  return {
    call,
    adopt(res) {
      const match = /gl_session=([^;]*)/.exec(res.setCookie || '');
      cookie = match && match[1] ? `gl_session=${match[1]}` : null;
      if (res.body?.csrfToken) csrf = res.body.csrfToken;
    },
    get csrf() { return csrf; },
  };
}

test('owner artwork upload, replace, remove, isolation, and validation', async () => {
  if (!process.env.GL_DB_PASSWORD) {
    test.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }
  const db = await createIsolatedSchema();
  const api = await startApi(db.schema);
  try {
    const owner = client(api.base);
    const boot = await owner.call('/auth/bootstrap', {
      method: 'POST',
      body: {username: 'art_owner', password: OWNER_PASSWORD, bootstrapToken: BOOTSTRAP_TOKEN},
    });
    assert.equal(boot.status, 201);
    owner.adopt(boot);

    const put = await owner.call('/artwork/bmw-i8-roadster', {
      method: 'PUT',
      body: WEBP_A,
      raw: true,
      contentType: 'image/webp',
      headers: {'X-Artwork-Rights': 'affirmed'},
    });
    assert.equal(put.status, 200);
    assert.equal(put.body.localOverride, '/artwork/bmw-i8-roadster');

    const got = await owner.call('/artwork/bmw-i8-roadster');
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/webp');
    assert.deepEqual(got.bytes, WEBP_A);

    const manifest = await owner.call('/artwork-manifest');
    assert.deepEqual(manifest.body.carIds, ['bmw-i8-roadster']);

    const tooBig = await owner.call('/artwork/bmw-i8-roadster', {
      method: 'PUT',
      body: Buffer.alloc(MAX_ARTWORK_BYTES + 1, 1),
      raw: true,
      contentType: 'image/webp',
      headers: {'X-Artwork-Rights': 'affirmed'},
    });
    assert.equal(tooBig.status, 413);
    assert.deepEqual((await owner.call('/artwork/bmw-i8-roadster')).bytes, WEBP_A);

    const bad = await owner.call('/artwork/bmw-i8-roadster', {
      method: 'PUT',
      body: Buffer.from('not-an-image'),
      raw: true,
      contentType: 'text/plain',
      headers: {'X-Artwork-Rights': 'affirmed'},
    });
    assert.equal(bad.status, 400);
    assert.deepEqual((await owner.call('/artwork/bmw-i8-roadster')).bytes, WEBP_A);

    const noRights = await owner.call('/artwork/ferrari-f80', {
      method: 'PUT',
      body: JPEG_B,
      raw: true,
      contentType: 'image/jpeg',
    });
    assert.equal(noRights.status, 400);

    const replaced = await owner.call('/artwork/bmw-i8-roadster', {
      method: 'PUT',
      body: JPEG_B,
      raw: true,
      contentType: 'image/jpeg',
      headers: {'X-Artwork-Rights': 'affirmed'},
    });
    assert.equal(replaced.status, 200);
    const afterReplace = await owner.call('/artwork/bmw-i8-roadster');
    assert.equal(afterReplace.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(afterReplace.bytes, JPEG_B);

    await db.pool.query(`INSERT INTO accounts(username, password_hash) VALUES ('art_other', $1)`, [
      await hashPassword(OTHER_PASSWORD),
    ]);
    const other = client(api.base);
    const login = await other.call('/auth/login', {
      method: 'POST',
      body: {username: 'art_other', password: OTHER_PASSWORD},
    });
    assert.equal(login.status, 200);
    other.adopt(login);
    assert.equal((await other.call('/artwork/bmw-i8-roadster')).status, 404);
    assert.deepEqual((await other.call('/artwork-manifest')).body.carIds, []);
    assert.equal((await other.call('/artwork/bmw-i8-roadster', {
      method: 'PUT',
      body: WEBP_A,
      raw: true,
      contentType: 'image/webp',
      headers: {'X-Artwork-Rights': 'affirmed'},
    })).status, 200);
    assert.deepEqual((await owner.call('/artwork/bmw-i8-roadster')).bytes, JPEG_B);

    const removed = await owner.call('/artwork/bmw-i8-roadster', {method: 'DELETE'});
    assert.equal(removed.status, 200);
    assert.equal((await owner.call('/artwork/bmw-i8-roadster')).status, 404);
    assert.deepEqual((await owner.call('/artwork-manifest')).body.carIds, []);
  } finally {
    await api.stop();
    await db.drop();
  }
});
