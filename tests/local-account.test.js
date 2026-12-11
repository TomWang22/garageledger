import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createLocalAccountClient,
  isMutatingMethod,
  localAccountRequestInit,
  sessionFromAuthBody,
} from '../src/local-account.js';

test('cookie-session requests are credentialed and carry CSRF only on mutations', () => {
  assert.deepEqual(localAccountRequestInit(), {headers: {}, credentials: 'include'});
  assert.deepEqual(localAccountRequestInit({method: 'GET'}, 'csrf'), {method: 'GET', headers: {}, credentials: 'include'});
  const put = localAccountRequestInit({method: 'PUT', headers: {'Content-Type': 'application/json'}}, 'csrf');
  assert.deepEqual(put.headers, {'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf'});
  assert.equal(put.credentials, 'include');
  assert.equal(localAccountRequestInit({method: 'DELETE'}, 'c').headers['X-CSRF-Token'], 'c');
  assert.deepEqual(['GET', 'post', 'DELETE'].map(isMutatingMethod), [false, true, true]);
});

test('session is built from auth bodies without passwords or session tokens', () => {
  const body = {authenticated: true, account: {id: 'id-1', username: 'owner'}, ownerKey: 'account:id-1', csrfToken: 'c', sessionToken: 'never'};
  assert.deepEqual(sessionFromAuthBody(body), {accountId: 'id-1', username: 'owner', ownerKey: 'account:id-1', csrfToken: 'c'});
  assert.equal(sessionFromAuthBody({authenticated: false, bootstrapRequired: true}), null);
  assert.equal(sessionFromAuthBody(null), null);
});

test('client posts JSON with credentials and sends CSRF for logout and password change', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({url, init});
    return {ok: true, status: 200, json: async () => ({ok: true})};
  };
  const client = createLocalAccountClient('http://127.0.0.1:8787', fetcher);
  await client.login({username: 'u', password: 'p'});
  await client.logout('csrf-1');
  await client.changePassword({currentPassword: 'a', newPassword: 'b'}, 'csrf-2');
  await client.me();
  assert.deepEqual(calls.map((c) => c.url), [
    'http://127.0.0.1:8787/auth/login',
    'http://127.0.0.1:8787/auth/logout',
    'http://127.0.0.1:8787/auth/password',
    'http://127.0.0.1:8787/auth/me',
  ]);
  assert.ok(calls.every((c) => c.init.credentials === 'include'));
  assert.equal(calls[0].init.headers['X-CSRF-Token'], undefined);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[1].init.headers['X-CSRF-Token'], 'csrf-1');
  assert.equal(calls[2].init.headers['X-CSRF-Token'], 'csrf-2');
});

test('app shell routes local_account mode through the login gate and ignores ?workspace=', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /if\(apiMode===LOCAL_ACCOUNT_MODE\)/);
  assert.match(main, /<LocalAccountForm /);
  assert.match(main, /localSession=\{local\.session\}[^>]*workspaceId=\{null\}/);
  const panel = fs.readFileSync(new URL('../src/DatabasePanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /localAccountRequestInit\(\{\.\.\.options,\s*headers\},\s*localSession\.csrfToken\)/);
  assert.doesNotMatch(main, /localStorage\.setItem\([^)]*csrf/i);
});
