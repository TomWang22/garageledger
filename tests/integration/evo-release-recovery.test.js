/**
 * Disposable PG 5556 (isolated schema, dropped afterwards): Stage G recovery
 * snapshot over published EVO releases and two accounts' saved selections.
 * Read-only: row counts and workspace revisions are unchanged; no pointer is
 * activated. Synthetic Shelby fixtures only.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildEvoReferenceDocument, normalizeA9EvoDocument, normalizeAsecEvoDocument} from '../../src/evo-reference.js';
import {buildEvoReleases} from '../../src/evo-catalog-release.js';
import {publishEvoReleases} from '../../server/evo-catalog-store.mjs';
import {compareSnapshots, resolveRecoveryPlan, takeRecoverySnapshot} from '../../tools/evo-release-recovery.mjs';
import {CAST_IRON_EQUIPPED, SHELBY_ID, shelbyCar, shelbyEvoConfiguration, shelbyRaw} from '../helpers/evo-shelby-fixture.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const V1 = '2026-12-13T06:00:00.000Z';
const V2 = '2026-12-20T06:00:00.000Z';

function fixtureDoc(acquiredAt) {
  return buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt})],
    a9Vehicles: [normalizeA9EvoDocument(shelbyRaw(), {displayName: 'Ford Shelby GT350R', acquiredAt})],
    acquiredAt,
  });
}

function car(carId, releaseId, version, overrides = {}) {
  const config = shelbyEvoConfiguration();
  return shelbyCar({
    raw: {carId},
    evoConfiguration: {
      ...config,
      car_id: carId,
      reference_selection: {...config.reference_selection, car_id: carId, release_id: releaseId, version},
      ...overrides,
    },
  });
}

async function counts(pool) {
  const {rows: [row]} = await pool.query(`
    SELECT (SELECT count(*)::int FROM catalog_releases) AS releases,
           (SELECT count(*)::int FROM evo_parts) AS parts,
           (SELECT count(*)::int FROM evo_reference_pointers) AS pointers,
           (SELECT count(*)::int FROM evo_reference_pointer_events) AS events,
           (SELECT string_agg(id || '@' || revision || ':' || md5(state::text), ',' ORDER BY id) FROM workspaces) AS workspaces`);
  return row;
}

test('recovery snapshot captures releases, pins, and per-account component checks read-only', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(readFileSync(new URL('../../db/006_evo_catalog_publication.sql', import.meta.url), 'utf8'));
    const client = await db.pool.connect();
    let v1;
    let v2;
    try {
      const options = {publishedBy: 'stage-g-test', reuseAttestation: true};
      v1 = await publishEvoReleases(client, buildEvoReleases(fixtureDoc(V1)), options);
      v2 = await publishEvoReleases(client, buildEvoReleases(fixtureDoc(V2)), options);
    } finally {
      client.release();
    }
    const asecV1 = v1.find((r) => r.provider === 'asec-evo').release_id;
    const asecV2 = v2.find((r) => r.provider === 'asec-evo').release_id;
    const a9V1 = v1.find((r) => r.provider === 'a9garage-evo').release_id;

    const {rows: accounts} = await db.pool.query(
      `INSERT INTO accounts (username, password_hash) VALUES ('stage_g_a', 'synthetic'), ('stage_g_b', 'synthetic')
       RETURNING id::text AS id, username::text AS username`,
    );
    const [a, b] = accounts.sort((x, y) => x.username.localeCompare(y.username));
    const stateA = {schema: 'garageledger-1', cars: [
      car(SHELBY_ID, asecV1, V1),
      car('stage-g-retired-pin', '999999', V1),
    ]};
    const stateB = {schema: 'garageledger-1', cars: [
      car(SHELBY_ID, asecV2, V2, {equipped: {...CAST_IRON_EQUIPPED, engine: 'engine_retired'}}),
      car('stage-g-unpinned', null, V2),
      car('stage-g-cross-provider', a9V1, V1),
    ]};
    await db.pool.query(`INSERT INTO workspaces (id, revision, state) VALUES ($1, 2, $2), ($3, 5, $4)`,
      [`account:${a.id}`, stateA, `account:${b.id}`, stateB]);
    const before = await counts(db.pool);

    const plan = resolveRecoveryPlan(['--snapshot', `--schema=${db.schema}`], process.env);
    const {snapshot, contents} = await takeRecoverySnapshot(plan);

    assert.equal(snapshot.read_only.transaction_read_only, 'on');
    assert.equal(snapshot.post_check.unchanged, true);
    assert.deepEqual(await counts(db.pool), before, 'snapshot wrote nothing');

    assert.equal(snapshot.catalog.status, 'ok');
    assert.equal(snapshot.catalog.releases.length, 4);
    assert.ok(snapshot.catalog.releases.every((r) => r.sha256_verified), 'every release fingerprint recomputes');
    assert.equal(contents.length, 4);
    assert.deepEqual(snapshot.catalog.pointers, []);
    assert.equal(snapshot.pins.pointer_activated, false);

    const pins = Object.fromEntries(snapshot.pins.pinned.map((p) => [`${p.provider}:${p.release_id}`, p]));
    assert.equal(pins[`asec-evo:${asecV1}`].exists, true);
    assert.equal(pins[`asec-evo:${asecV1}`].version_matches, true);
    assert.equal(pins[`asec-evo:${asecV2}`].exists, true);
    assert.equal(pins['asec-evo:999999'].exists, false);
    assert.equal(pins[`asec-evo:${a9V1}`].provider_mismatch, true);
    assert.equal(snapshot.pins.unpinned_selections, 1);

    const status = (workspace, carId) => snapshot.recovery_checks.rows
      .find((row) => row.workspace_id === workspace && row.car_id === carId)?.status;
    assert.equal(status(`account:${a.id}`, SHELBY_ID), 'recoverable');
    assert.equal(status(`account:${a.id}`, 'stage-g-retired-pin'), 'release_unavailable');
    assert.equal(status(`account:${b.id}`, SHELBY_ID), 'component_missing');
    assert.equal(status(`account:${b.id}`, 'stage-g-unpinned'), 'pointer_inactive');
    assert.equal(status(`account:${b.id}`, 'stage-g-cross-provider'), 'release_unavailable');

    assert.equal(snapshot.isolation.ok, true);
    assert.deepEqual(snapshot.isolation.by_account.map((r) => [r.username, r.evo_configurations]), [['stage_g_a', 2], ['stage_g_b', 3]]);

    // A second snapshot is identical; a changed pin is reported.
    const again = await takeRecoverySnapshot(plan);
    assert.equal(compareSnapshots(snapshot, again.snapshot).ok, true);
    stateA.cars[0].evo_configuration.reference_selection.release_id = asecV2;
    await db.pool.query(`UPDATE workspaces SET revision = 3, state = $2 WHERE id = $1`, [`account:${a.id}`, stateA]);
    const drift = compareSnapshots(snapshot, (await takeRecoverySnapshot(plan)).snapshot);
    assert.equal(drift.ok, false);
    assert.deepEqual([...new Set(drift.differences.map((d) => d.section))].sort(),
      ['evo_configurations', 'pins', 'recovery_checks', 'workspaces']);
  } finally {
    await db.drop();
  }
});

test('pre-006 databases report catalog_not_migrated without aborting the read', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(`INSERT INTO workspaces (id, revision, state) VALUES ('stage-g-legacy', 1, $1)`,
      [{schema: 'garageledger-1', cars: [car(SHELBY_ID, '41', V1)]}]);
    const {snapshot} = await takeRecoverySnapshot(resolveRecoveryPlan(['--snapshot', `--schema=${db.schema}`], process.env));
    assert.equal(snapshot.catalog.status, 'not_migrated');
    assert.equal(snapshot.pins.catalog_status, 'not_migrated');
    assert.deepEqual(snapshot.recovery_checks.rows.map((r) => r.status), ['catalog_not_migrated']);
    assert.equal(snapshot.isolation.legacy_workspaces, 1);
  } finally {
    await db.drop();
  }
});
