import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {hashPassword, login, resolveSession} from '../../server/password-auth.mjs';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const script = fileURLToPath(new URL('../../scripts/gl-admin-reset-password.sh', import.meta.url));
const secret = () => randomBytes(24).toString('base64url');

function cli(args, env = {}, input = '') {
  const {status, stdout, stderr, error} = spawnSync(script, args, {
    env: {PATH: process.env.PATH, ...env}, input, encoding: 'utf8', timeout: 10000,
  });
  if (error) throw error;
  return {status, stdout, stderr};
}

test('operator gates refuse unsafe ports and frozen usernames before connecting or prompting', () => {
  const cases = [
    [[], {}, /explicit --db-port/],
    [['--db-port', '5544'], {}, /Refusing port 5544/],
    [['--db-port', '5545', '--i-understand-live-5545'], {}, /Refusing live port 5545/],
    [['--db-port', '5545'], {GL_ADMIN_RESET_CONFIRM_LIVE_5545: '1'}, /Refusing live port 5545/],
    [['--db-port', '5556', '--username', ' Tw5126 '], {}, /Refusing frozen account/],
    [['--db-port', '5556', '--username', 'operator_fixture'], {GL_ADMIN_NEW_PASSWORD: secret()}, /terminal is required/],
  ];
  for (const [args, env, message] of cases) {
    const out = cli(args, env);
    assert.equal(out.status, 1);
    assert.equal(out.stdout, '');
    assert.match(out.stderr, message);
  }
});

test('recovery CLI changes only the disposable target and rolls back on session errors', async () => {
  const db = await createIsolatedSchema();
  const original = secret(), replacement = secret(), otherPassword = secret();
  const username = 'recovery_target', other = 'recovery_other';
  const run = (name, input, extraEnv = {}) => {
    const result = cli(['--db-port', '5556', '--username', name], {
      GL_DB_PASSWORD: process.env.GL_DB_PASSWORD, GL_ADMIN_RESET_ALLOW_ENV: '1',
      PGOPTIONS: `-c search_path=${db.schema},public`, ...extraEnv,
    }, JSON.stringify(input));
    const output = result.stdout + result.stderr;
    for (const sensitive of [original, replacement, otherPassword, '$argon2']) {
      assert.ok(!output.includes(sensitive), 'CLI output must not contain credentials');
    }
    return result;
  };
  try {
    for (const [name, password] of [[username, original], [other, otherPassword]]) {
      await db.pool.query('INSERT INTO accounts(username,password_hash) VALUES ($1,$2)', [name, await hashPassword(password)]);
    }
    const signIn = (name, password) => login(db.pool, {username: name, password});
    const target = await signIn(username, original);
    const second = await signIn(username, original);
    const control = await signIn(other, otherPassword);
    await db.pool.query(`INSERT INTO workspaces(id,revision,state) VALUES($1,7,$2),($3,3,$4)`,
      [target.ownerKey, {cars: [{name: 'Target fixture'}]}, control.ownerKey, {cars: []}]);
    const garages = async () => (await db.pool.query('SELECT * FROM workspaces ORDER BY id')).rows;
    const before = await garages();
    const pair = {newPassword: replacement, confirmation: replacement};
    for (const [name, input, message] of [
      [username, {...pair, confirmation: original}, /do not match/],
      [username, {newPassword: 'weak', confirmation: 'weak'}, /12-1024/],
      ['recovery_missing', pair, /Account not found/],
      [username, {}, /Expected test input JSON/],
    ]) {
      const out = run(name, input);
      assert.equal(out.status, 1);
      assert.match(out.stderr, message);
    }
    // Same database and port, but a different effective role: fail on connection identity.
    const wrongIdentity = run(username, pair, {PGOPTIONS: `-c search_path=${db.schema},public -c role=pg_read_all_data`});
    assert.equal(wrongIdentity.status, 1);
    assert.match(wrongIdentity.stderr, /does not match the requested target/);

    // Force failure after the credential UPDATE; no partial change may survive.
    await db.pool.query(`ALTER TABLE sessions ADD CONSTRAINT block_revocation CHECK (revoked_at IS NULL)`);
    const failed = run(username, pair);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Database recovery operation failed/);
    assert.ok(await resolveSession(db.pool, target.sessionToken));
    const retry = await signIn(username, original);
    await db.pool.query(`ALTER TABLE sessions DROP CONSTRAINT block_revocation`);

    const out = run(username, pair);
    assert.equal(out.status, 0);
    assert.deepEqual(JSON.parse(out.stdout), {
      accountId: target.account.id, username, ownerKey: target.ownerKey, revokedSessions: 3,
    });
    for (const session of [target, second, retry]) assert.equal(await resolveSession(db.pool, session.sessionToken), null);
    await assert.rejects(signIn(username, original), {code: 'INVALID_CREDENTIALS'});
    assert.deepEqual((await signIn(username, replacement)).account, target.account);
    assert.equal((await resolveSession(db.pool, control.sessionToken)).ownerKey, control.ownerKey);
    assert.deepEqual((await signIn(other, otherPassword)).account, control.account);
    assert.deepEqual(await garages(), before);
    // Test harnesses may also inject the replacement without putting it into argv.
    assert.equal(run(username, {}, {GL_ADMIN_NEW_PASSWORD: original}).status, 0);
    assert.equal((await signIn(username, original)).ownerKey, target.ownerKey);
  } finally {
    await db.drop();
  }
});
