/**
 * Opt-in (GL_EVO_REFERENCE_VERIFY=1): publish the private normalized EVO
 * reference through the CLI into an isolated schema on disposable PG 5556,
 * verify every vehicle reassembles losslessly, then drop the schema. Never runs
 * in CI; the private payload is read from $HOME and never written to the repo.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {resolveEvoBundle} from '../../src/evo-reference.js';
import {
  activateEvoRelease,
  listEvoReleases,
  loadEvoVehicleRowFromCatalog,
  rollbackEvoRelease,
} from '../../server/evo-catalog-store.mjs';
import {DEFAULT_REFERENCE} from '../../tools/evo-catalog-publish.mjs';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const reference = process.env.GL_EVO_REFERENCE || DEFAULT_REFERENCE;
const enabled = process.env.GL_EVO_REFERENCE_VERIFY === '1'
  && !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556 && existsSync(reference);
const tool = fileURLToPath(new URL('../../tools/evo-catalog-publish.mjs', import.meta.url));

function publishViaCli(schema) {
  const env = {...process.env, GL_DB_PORT: '5556', GL_EVO_REFERENCE: reference};
  const args = [tool, '--publish', '--confirm-publish', '--attest-reuse', `--schema=${schema}`, '--actor=stage-e-verify'];
  return JSON.parse(execFileSync(process.execPath, args, {env}).toString());
}

function withoutReleaseIdentity(bundle) {
  if (!bundle) return bundle;
  const {release_id, release_provider, release_version, release_sha256, ...acquisition} = bundle.acquisition;
  return {...bundle, acquisition};
}

test('private EVO reference publishes losslessly into a disposable schema', {skip: !enabled && 'Set GL_EVO_REFERENCE_VERIFY=1 with GL_DB_PORT=5556'}, async (t) => {
  const db = await createIsolatedSchema();
  try {
    const migration = readFileSync(new URL('../../db/006_evo_catalog_publication.sql', import.meta.url), 'utf8');
    await db.pool.query(migration);
    await db.pool.query(migration);

    const started = Date.now();
    const published = publishViaCli(db.schema);
    t.diagnostic(`publish_ms=${Date.now() - started}`);
    assert.equal(published.pointer_changed, false);
    assert.deepEqual(published.results.map((r) => r.status), ['published', 'published']);
    assert.deepEqual(publishViaCli(db.schema).results.map((r) => r.status), ['already_published', 'already_published']);
    assert.equal((await listEvoReleases(db.pool)).activated, false);

    const doc = JSON.parse(readFileSync(reference));
    const pins = Object.fromEntries(published.results.map((r) => [r.provider === 'asec-evo' ? 'asec' : 'a9garage', r.release_id]));
    const sizes = [];
    for (const vehicle of doc.vehicles) {
      const loadStarted = Date.now();
      const loaded = await loadEvoVehicleRowFromCatalog(db.pool, vehicle.car_id, pins);
      sizes.push({bytes: Buffer.byteLength(JSON.stringify(loaded)), ms: Date.now() - loadStarted});
      for (const source of ['asec', 'a9garage']) {
        const expected = vehicle.bundles[source];
        if (!expected) {
          assert.equal(loaded.row.bundles[source], null);
          assert.equal(loaded.row.unavailable[source].reason, 'evo_reference_release_vehicle_missing');
          continue;
        }
        assert.deepEqual(withoutReleaseIdentity(loaded.row.bundles[source]), JSON.parse(JSON.stringify(expected)),
          `${vehicle.car_id} ${source}`);
      }
      assert.equal(loaded.row.compatibility.status, vehicle.compatibility.status, vehicle.car_id);
      assert.equal(resolveEvoBundle(loaded.row, 'merged_strict').status, resolveEvoBundle(vehicle, 'merged_strict').status);
    }
    const bytes = sizes.map((s) => s.bytes);
    t.diagnostic(`vehicles=${doc.vehicles.length} per_car_bytes max=${Math.max(...bytes)} min=${Math.min(...bytes)} `
      + `mean=${Math.round(bytes.reduce((a, b) => a + b, 0) / bytes.length)} load_ms_max=${Math.max(...sizes.map((s) => s.ms))}`);
    const {rows: [size]} = await db.pool.query(
      `SELECT pg_total_relation_size('${db.schema}.evo_parts') AS parts, pg_total_relation_size('${db.schema}.car_versions') AS versions`);
    t.diagnostic(`table_bytes evo_parts=${size.parts} car_versions=${size.versions}`);

    const client = await db.pool.connect();
    try {
      await activateEvoRelease(client, {provider: 'asec-evo', releaseId: pins.asec, actor: 'stage-e-verify'});
      await assert.rejects(rollbackEvoRelease(client, {provider: 'asec-evo', actor: 'stage-e-verify'}),
        (error) => error.code === 'no_previous_release');
    } finally {
      client.release();
    }
    await assert.rejects(
      db.pool.query(readFileSync(new URL('../../db/006_evo_catalog_publication_rollback.sql', import.meta.url), 'utf8')),
      /EVO reference releases present/,
    );
  } finally {
    await db.drop();
  }
});
