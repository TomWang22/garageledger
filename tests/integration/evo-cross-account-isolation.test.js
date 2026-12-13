/**
 * Disposable PG 5556 (isolated schema, dropped afterwards): Stage G
 * cross-account isolation for saved EVO configurations and release pins.
 *
 * Two accounts save garages whose evo_configuration pins different EVO
 * releases. Through the real local_account API each account sees only its own
 * pointers; a foreign workspace id, swapped session/CSRF, or anonymous call
 * cannot read or overwrite the other garage; the shared EVO catalog endpoint
 * serves reference data only (no owner, workspace, or selection data); and the
 * recovery snapshot attributes every pointer to its owning account.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildEvoReferenceDocument, normalizeAsecEvoDocument} from '../../src/evo-reference.js';
import {buildEvoReleases} from '../../src/evo-catalog-release.js';
import {publishEvoReleases} from '../../server/evo-catalog-store.mjs';
import {hashPassword} from '../../server/password-auth.mjs';
import {resolveRecoveryPlan, takeRecoverySnapshot} from '../../tools/evo-release-recovery.mjs';
import {empty, ingest} from '../../src/model.js';
import {SHELBY_ID, shelbyEvoConfiguration, shelbyRaw} from '../helpers/evo-shelby-fixture.js';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const OWNER_PASSWORD = 'stage g owner passphrase';
const OTHER_PASSWORD = 'stage g second passphrase';

function doc(acquiredAt) {
  return buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt})],
    a9Vehicles: [],
    acquiredAt,
  });
}

function garage(carId, releaseId, version) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId, car: `Synthetic ${carId}`, star: 5, upgStar: 5, locked: false, evo: true}],
  });
  const config = shelbyEvoConfiguration();
  state.cars[0].evo_configuration = {
    ...config,
    car_id: carId,
    reference_selection: {...config.reference_selection, car_id: carId, release_id: releaseId, version},
  };
  return state;
}

function client(base) {
  let cookie = null;
  let csrf = null;
  return {
    async call(path, {method = 'GET', body, withCsrf = true} = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (withCsrf && csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
      const response = await fetch(base + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* empty */ }
      return {status: response.status, body: json, text, setCookie: response.headers.get('set-cookie')};
    },
    adopt(response) {
      cookie = `gl_session=${/gl_session=([^;]*)/.exec(response.setCookie ?? '')?.[1] ?? ''}`;
      if (response.body?.csrfToken) csrf = response.body.csrfToken;
    },
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
    get csrf() { return csrf; },
    set csrf(value) { csrf = value; },
  };
}

function savedPins(state) {
  return (state?.cars ?? []).map((car) => [car.raw.carId, car.evo_configuration?.reference_selection?.release_id ?? null]);
}

test('saved EVO pins stay inside their account; the shared catalog leaks no personal data', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  const db = await createIsolatedSchema();
  let api = null;
  try {
    await db.pool.query(readFileSync(new URL('../../db/006_evo_catalog_publication.sql', import.meta.url), 'utf8'));
    await db.pool.query(readFileSync(new URL('../../db/007_evo_pointer_deactivate.sql', import.meta.url), 'utf8'));
    const pg = await db.pool.connect();
    let v1;
    let v2;
    try {
      const options = {publishedBy: 'stage-g-isolation', reuseAttestation: true};
      [v1] = await publishEvoReleases(pg, buildEvoReleases(doc('2026-12-13T06:00:00.000Z'), ['asec']), options);
      [v2] = await publishEvoReleases(pg, buildEvoReleases(doc('2026-12-20T06:00:00.000Z'), ['asec']), options);
    } finally {
      pg.release();
    }
    api = await startApi(db.schema);
    const owner = client(api.base);
    const boot = await owner.call('/auth/bootstrap', {
      method: 'POST', body: {username: 'stage_g_owner', password: OWNER_PASSWORD, bootstrapToken: BOOTSTRAP_TOKEN},
    });
    assert.equal(boot.status, 201);
    owner.adopt(boot);
    await db.pool.query(`INSERT INTO accounts (username, password_hash) VALUES ('stage_g_second', $1)`, [await hashPassword(OTHER_PASSWORD)]);
    const other = client(api.base);
    const login = await other.call('/auth/login', {method: 'POST', body: {username: 'stage_g_second', password: OTHER_PASSWORD}});
    assert.equal(login.status, 200);
    other.adopt(login);

    const ownerState = garage(SHELBY_ID, v1.release_id, v1.version);
    const otherState = garage('stage-g-second-car', v2.release_id, v2.version);
    assert.equal((await owner.call('/workspace', {method: 'PUT', body: {revision: 0, state: ownerState}})).status, 200);
    assert.equal((await other.call('/workspace', {method: 'PUT', body: {revision: 0, state: otherState}})).status, 200);

    const ownerRead = await owner.call('/workspace');
    const otherRead = await other.call('/workspace');
    assert.deepEqual(savedPins(ownerRead.body.state), [[SHELBY_ID, v1.release_id]]);
    assert.deepEqual(savedPins(otherRead.body.state), [['stage-g-second-car', v2.release_id]]);
    assert.ok(!ownerRead.text.includes('stage-g-second-car'));
    assert.ok(!otherRead.text.includes(SHELBY_ID));

    // A foreign workspace id is ignored: the owner key comes from the session.
    const otherOwnerKey = login.body.ownerKey;
    const foreign = await owner.call(`/workspace?workspace=${encodeURIComponent(otherOwnerKey)}`);
    assert.deepEqual(savedPins(foreign.body.state), [[SHELBY_ID, v1.release_id]]);

    // Swapped session/CSRF and anonymous writes cannot overwrite the other garage.
    const swapped = client(api.base);
    swapped.cookie = other.cookie;
    swapped.csrf = owner.csrf;
    assert.equal((await swapped.call('/workspace', {method: 'PUT', body: {revision: 1, state: ownerState}})).status, 403);
    assert.equal((await client(api.base).call('/workspace')).status, 401);
    assert.equal((await client(api.base).call('/workspace', {method: 'PUT', body: {revision: 1, state: ownerState}})).status, 401);
    assert.equal((await owner.call('/workspace', {method: 'PUT', body: {revision: 1, state: ownerState, ownerKey: otherOwnerKey}})).status, 400);
    assert.deepEqual(savedPins((await other.call('/workspace')).body.state), [['stage-g-second-car', v2.release_id]]);

    // Shared catalog: same reference rows for anyone, with no personal data attached.
    const anon = await client(api.base).call(`/catalog/evo-reference/${SHELBY_ID}?asec_release=${v2.release_id}`);
    const asOwner = await owner.call(`/catalog/evo-reference/${SHELBY_ID}?asec_release=${v2.release_id}`);
    assert.equal(anon.status, 200);
    assert.equal(anon.body.row.releases.asec.release_id, v2.release_id);
    assert.equal(asOwner.text, anon.text, 'catalog response does not depend on the session');
    for (const secret of ['account:', 'stage_g_owner', 'stage_g_second', 'evo_configuration', 'reference_selection', 'stage-g-second-car']) {
      assert.ok(!anon.text.includes(secret), `catalog payload must not contain ${secret}`);
    }
    const list = await client(api.base).call('/catalog/evo-reference');
    assert.equal(list.body.activated, false);
    assert.ok(!list.text.includes('account:'));

    // Recovery snapshot attributes each pointer to its owning account only.
    const {snapshot} = await takeRecoverySnapshot(resolveRecoveryPlan(['--snapshot', `--schema=${db.schema}`], process.env));
    assert.equal(snapshot.isolation.ok, true);
    const byWorkspace = Object.fromEntries(snapshot.accounts.rows.map((row) => [row.username, row.workspace_id]));
    const configs = (username) => snapshot.evo_configurations
      .filter((row) => row.workspace_id === byWorkspace[username]).map((row) => [row.car_id, row.release_id]);
    assert.deepEqual(configs('stage_g_owner'), [[SHELBY_ID, v1.release_id]]);
    assert.deepEqual(configs('stage_g_second'), [['stage-g-second-car', v2.release_id]]);
    assert.equal(snapshot.evo_configurations.length, 2);

    // Orphan account:* workspace without an accounts row cannot be reached by
    // ordinary authenticated routes (session owner key wins; no login for orphan).
    const orphanId = 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    await db.pool.query(
      `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)
       ON CONFLICT (id) DO UPDATE SET revision = EXCLUDED.revision, state = EXCLUDED.state`,
      [orphanId, JSON.stringify({cars: [{raw: {carId: 'orphan-secret-car', car: 'Orphan'}}]})],
    );
    const peekOrphan = await owner.call(`/workspace?workspace=${encodeURIComponent(orphanId)}`);
    assert.equal(peekOrphan.status, 200);
    assert.ok(!peekOrphan.text.includes('orphan-secret-car'), 'session cannot read orphan fixture workspace');
    assert.deepEqual(savedPins(peekOrphan.body.state), [[SHELBY_ID, v1.release_id]]);
    const anonOrphan = await client(api.base).call(`/workspace?workspace=${encodeURIComponent(orphanId)}`);
    assert.equal(anonOrphan.status, 401);
  } finally {
    await api?.stop();
    await db.drop();
  }
});
