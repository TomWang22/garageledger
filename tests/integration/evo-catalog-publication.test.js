/**
 * Disposable PG 5556 (isolated schema, dropped afterwards): Stage E EVO catalog
 * publication, retained releases, pointer activation/rollback, pinned lazy
 * loads, and withhold when a saved release is unavailable. Fixture bundles only.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  buildEvoReferenceDocument,
  normalizeA9EvoDocument,
  normalizeAsecEvoDocument,
} from '../../src/evo-reference.js';
import {EVO_RELEASE_UNAVAILABLE, buildEvoReleases} from '../../src/evo-catalog-release.js';
import {
  EvoCatalogError,
  activateEvoRelease,
  deactivateEvoRelease,
  evoReleaseSha256,
  listEvoReleases,
  loadEvoVehicleRowFromCatalog,
  publishEvoReleases,
  rollbackEvoRelease,
} from '../../server/evo-catalog-store.mjs';
import {evoReferenceForCar} from '../../src/saved-build-resolution.js';
import {SHELBY_ID, shelbyRaw} from '../helpers/evo-shelby-fixture.js';
import {createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const V1 = '2026-12-13T06:00:00.000Z';
const V2 = '2026-12-20T06:00:00.000Z';

function fixtureDoc(acquiredAt, {engineRank = 200} = {}) {
  const raw = () => {
    const doc = shelbyRaw();
    doc.parts.engine[1].effects.rank = engineRank;
    return doc;
  };
  return buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(raw(), {asecId: 21, acquiredAt})],
    a9Vehicles: [
      normalizeA9EvoDocument(raw(), {displayName: 'Ford Shelby GT350R', acquiredAt}),
      normalizeA9EvoDocument(raw(), {displayName: 'McLaren P1', acquiredAt}),
    ],
    acquiredAt,
  });
}

async function counts(db) {
  const {rows: [row]} = await db.query(`
    SELECT (SELECT count(*)::int FROM catalog_releases WHERE kind = 'evo_reference') AS releases,
           (SELECT count(*)::int FROM evo_parts) AS parts,
           (SELECT count(*)::int FROM car_versions) AS versions`);
  return row;
}

async function withSchema(fn) {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(readFileSync(new URL('../../db/006_evo_catalog_publication.sql', import.meta.url), 'utf8'));
    await db.pool.query(readFileSync(new URL('../../db/007_evo_pointer_deactivate.sql', import.meta.url), 'utf8'));
    await fn(db);
  } finally {
    await db.drop();
  }
}

const publishOptions = {publishedBy: 'stage-e-test', reuseAttestation: true};

test('EVO releases publish atomically, stay retained, and roll back by pointer', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  await withSchema(async ({pool}) => {
    const client = await pool.connect();
    try {
      const v1 = buildEvoReleases(fixtureDoc(V1));
      const first = await publishEvoReleases(client, v1, publishOptions);
      assert.deepEqual(first.map((r) => [r.provider, r.status]), [['asec-evo', 'published'], ['a9garage-evo', 'published']]);
      assert.equal(first[0].sha256, evoReleaseSha256(v1[0]));
      const [asecV1, a9V1] = first.map((r) => r.release_id);

      const {rows: [stored]} = await client.query(
        `SELECT kind, sha256, provenance FROM catalog_releases WHERE id = $1`, [asecV1]);
      assert.equal(stored.kind, 'evo_reference');
      assert.equal(stored.provenance.sha256, stored.sha256);
      assert.equal(stored.provenance.published_by, 'stage-e-test');
      assert.equal(stored.provenance.redistribution_authorized, false);
      const {rows: versions} = await client.query(
        `SELECT evo_supported, class FROM car_versions WHERE release_id = $1`, [asecV1]);
      assert.ok(versions.every((row) => row.evo_supported === null && row.class === null));

      // Publication alone does not activate anything.
      assert.equal((await listEvoReleases(client)).activated, false);
      assert.equal((await loadEvoVehicleRowFromCatalog(client, SHELBY_ID)).row, null);

      const before = await counts(client);
      const again = await publishEvoReleases(client, v1, publishOptions);
      assert.deepEqual(again.map((r) => r.status), ['already_published', 'already_published']);
      assert.deepEqual(await counts(client), before);

      // Same version, different content: refused, and the whole call rolls back.
      const v2 = buildEvoReleases(fixtureDoc(V2, {engineRank: 260}));
      const conflicting = buildEvoReleases(fixtureDoc(V1, {engineRank: 999}));
      await assert.rejects(
        publishEvoReleases(client, [v2[0], conflicting[0]], publishOptions),
        (error) => error instanceof EvoCatalogError && error.code === 'version_conflict',
      );
      assert.deepEqual(await counts(client), before, 'no partial rows after failed publish');

      const second = await publishEvoReleases(client, v2, publishOptions);
      const [asecV2] = second.map((r) => r.release_id);
      assert.notEqual(asecV2, asecV1);
      assert.equal((await listEvoReleases(client)).releases.length, 4);

      await activateEvoRelease(client, {provider: 'asec-evo', releaseId: asecV1, actor: 'stage-e-test'});
      let loaded = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID);
      assert.equal(loaded.row.releases.asec.release_id, asecV1);
      assert.equal(loaded.row.bundles.a9garage, null, 'A9 pointer never activated');
      assert.equal(loaded.row.bundles.asec.parts.engine[1].effects.rank, 200);

      const moved = await activateEvoRelease(client, {provider: 'asec-evo', releaseId: asecV2, actor: 'stage-e-test'});
      assert.equal(moved.previous_release_id, asecV1);
      loaded = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID);
      assert.equal(loaded.row.bundles.asec.parts.engine[1].effects.rank, 260);

      // A saved selection pinned to v1 keeps resolving v1 while v2 is current.
      const pinned = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID, {asec: asecV1});
      assert.equal(pinned.row.releases.asec.release_id, asecV1);
      assert.equal(pinned.row.bundles.asec.parts.engine[1].effects.rank, 200);

      const rolled = await rollbackEvoRelease(client, {provider: 'asec-evo', actor: 'stage-e-test', note: 'test'});
      assert.equal(rolled.status, 'rolled_back');
      assert.equal(rolled.release.release_id, asecV1);
      loaded = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID);
      assert.equal(loaded.row.releases.asec.release_id, asecV1);
      const {rows: events} = await client.query(
        `SELECT action, from_release_id::text AS from_id, to_release_id::text AS to_id
         FROM evo_reference_pointer_events ORDER BY id`);
      assert.deepEqual(events.map((e) => e.action), ['activate', 'activate', 'rollback']);
      assert.deepEqual([events[2].from_id, events[2].to_id], [asecV2, asecV1]);

      // Retained releases referenced by the pointer cannot be dropped.
      await assert.rejects(client.query('DELETE FROM catalog_releases WHERE id = $1', [asecV2]));
      // The pointer cannot name another provider's release.
      await assert.rejects(activateEvoRelease(client, {provider: 'asec-evo', releaseId: a9V1, actor: 'stage-e-test'}),
        (error) => error.code === 'release_not_found');
      await assert.rejects(client.query(
        `UPDATE evo_reference_pointers SET release_id = $1 WHERE provider = 'asec-evo'`, [a9V1]));
    } finally {
      client.release();
    }
  });
});

test('pinned releases that are unavailable are withheld without remapping', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  await withSchema(async ({pool}) => {
    const client = await pool.connect();
    try {
      const [asec, a9] = (await publishEvoReleases(client, buildEvoReleases(fixtureDoc(V1)), publishOptions))
        .map((r) => r.release_id);
      await activateEvoRelease(client, {provider: 'asec-evo', releaseId: asec, actor: 'stage-e-test'});

      const missing = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID, {asec: '999999'});
      assert.equal(missing.row.bundles.asec, null, 'no fallback to the activated pointer');
      assert.deepEqual(missing.row.unavailable.asec, {release_id: '999999', reason: EVO_RELEASE_UNAVAILABLE});

      const crossProvider = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID, {asec: a9});
      assert.equal(crossProvider.row.bundles.asec, null, 'an A9 release id never serves ASEC');
      assert.equal(crossProvider.row.unavailable.asec.reason, EVO_RELEASE_UNAVAILABLE);

      const notInRelease = await loadEvoVehicleRowFromCatalog(client, 'mclaren-p1', {asec});
      assert.equal(notInRelease.row.unavailable.asec.reason, 'evo_reference_release_vehicle_missing');

      const car = {
        raw: {carId: SHELBY_ID},
        evo_configuration: {reference_selection: {provider: 'asec', release_id: '999999'}},
      };
      assert.deepEqual(evoReferenceForCar(car, () => missing.row), {bundle: null, reason: EVO_RELEASE_UNAVAILABLE});

      await assert.rejects(loadEvoVehicleRowFromCatalog(client, SHELBY_ID, {asec: '1; DROP'}),
        (error) => error.code === 'invalid_release_id');

      // Legacy CHECK retained; source categories must map 1:1.
      await assert.rejects(client.query(
        `INSERT INTO evo_parts(release_id, car_id, part_id, category, source_category, name)
         VALUES ($1, $2, 'asec:drivetrain:x', 'nitro', 'drivetrain', 'x')`, [asec, SHELBY_ID]));
      await assert.rejects(client.query(
        `INSERT INTO evo_parts(release_id, car_id, part_id, category, name)
         VALUES ($1, $2, 'asec:drivetrain:y', 'drivetrain', 'y')`, [asec, SHELBY_ID]));
      // EVO provider ids are reserved for EVO reference releases.
      await assert.rejects(client.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256)
         VALUES ('asec-evo', 'sneaky', 'https://asec.tools/x', $1)`, ['0'.repeat(64)]));
    } finally {
      client.release();
    }
  });
});

test('API serves EVO rows per car and keeps them out of /catalog', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  await withSchema(async ({schema, pool}) => {
    const client = await pool.connect();
    let asec;
    try {
      [asec] = (await publishEvoReleases(client, buildEvoReleases(fixtureDoc(V1)), publishOptions))
        .map((r) => r.release_id);
      const {rows: [standard]} = await client.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256)
         VALUES ('asec', 'stage-e-standard', 'https://asec.tools/cars.json', $1) RETURNING id`, ['b'.repeat(64)]);
      await client.query(`INSERT INTO cars(car_id, name) VALUES ('plain-car', 'Plain Car') ON CONFLICT DO NOTHING`);
      await client.query(
        `INSERT INTO car_versions(release_id, car_id, class, max_stars) VALUES ($1, 'plain-car', 'D', 3)`, [standard.id]);
    } finally {
      client.release();
    }
    const api = await startApi(schema);
    try {
      const catalog = await (await fetch(`${api.base}/catalog`)).json();
      assert.deepEqual(catalog.map((row) => row.car_id), ['plain-car']);

      const listed = await (await fetch(`${api.base}/catalog/evo-reference`)).json();
      assert.equal(listed.status, 'ok');
      assert.equal(listed.activated, false);
      assert.deepEqual(listed.releases.map((r) => r.provider).sort(), ['a9garage-evo', 'asec-evo']);

      const unpinned = await (await fetch(`${api.base}/catalog/evo-reference/${SHELBY_ID}`)).json();
      assert.equal(unpinned.row, null, 'nothing served until a pointer is activated');

      const pinnedResponse = await fetch(`${api.base}/catalog/evo-reference/${SHELBY_ID}?asec_release=${asec}`);
      const pinned = await pinnedResponse.json();
      assert.equal(pinned.row.releases.asec.release_id, asec);
      assert.ok(Buffer.byteLength(JSON.stringify(pinned)) < 200_000, 'per-car payload stays small');

      assert.equal((await fetch(`${api.base}/catalog/evo-reference/${SHELBY_ID}?asec_release=x`)).status, 400);
      assert.equal((await fetch(`${api.base}/catalog/evo-reference/${SHELBY_ID}`, {method: 'POST'})).status, 405);
    } finally {
      await api.stop();
    }
  });
});

test('deactivate clears default pointers for each provider without erasing releases or pins', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  await withSchema(async ({pool}) => {
    const client = await pool.connect();
    try {
      const published = await publishEvoReleases(client, buildEvoReleases(fixtureDoc(V1)), publishOptions);
      const byProvider = Object.fromEntries(published.map((row) => [row.provider, row.release_id]));
      assert.equal((await listEvoReleases(client)).activated, false);

      for (const provider of ['asec-evo', 'a9garage-evo']) {
        const releaseId = byProvider[provider];
        const source = provider === 'asec-evo' ? 'asec' : 'a9garage';

        // Missing pointer: safe idempotent no-op.
        const idle = await deactivateEvoRelease(client, {provider, actor: 'stage-preact'});
        assert.equal(idle.status, 'already_inactive');

        await activateEvoRelease(client, {provider, releaseId, actor: 'stage-preact'});
        let loaded = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID);
        assert.equal(loaded.row.releases[source].release_id, releaseId);

        const deactivated = await deactivateEvoRelease(client, {provider, actor: 'stage-preact', note: 'lifecycle'});
        assert.equal(deactivated.status, 'deactivated');
        assert.equal(deactivated.from_release_id, releaseId);
        assert.equal((await listEvoReleases(client)).pointers.find((p) => p.provider === provider), undefined);

        const unpinned = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID);
        assert.equal(unpinned.row?.bundles?.[source] ?? null, null, 'no default active reference');

        // Immutable release still serves via explicit pin.
        const pinned = await loadEvoVehicleRowFromCatalog(client, SHELBY_ID, {[source]: releaseId});
        assert.equal(pinned.row.releases[source].release_id, releaseId);

        // Reactivate then deactivate again (idempotent second deactivate).
        await activateEvoRelease(client, {provider, releaseId, actor: 'stage-preact'});
        assert.equal((await deactivateEvoRelease(client, {provider, actor: 'stage-preact'})).status, 'deactivated');
        assert.equal((await deactivateEvoRelease(client, {provider, actor: 'stage-preact'})).status, 'already_inactive');
      }

      // Rollback between retained releases still works after a deactivate cycle.
      const asec = byProvider['asec-evo'];
      const v2 = buildEvoReleases(fixtureDoc(V2, {engineRank: 260}), ['asec']);
      const [{release_id: asecV2}] = await publishEvoReleases(client, v2, publishOptions);
      await activateEvoRelease(client, {provider: 'asec-evo', releaseId: asec, actor: 'stage-preact'});
      await activateEvoRelease(client, {provider: 'asec-evo', releaseId: asecV2, actor: 'stage-preact'});
      const rolled = await rollbackEvoRelease(client, {provider: 'asec-evo', actor: 'stage-preact'});
      assert.equal(rolled.release.release_id, asec);

      const {rows: events} = await client.query(
        `SELECT action, from_release_id::text AS from_id, to_release_id::text AS to_id
         FROM evo_reference_pointer_events WHERE provider = 'asec-evo' ORDER BY id`);
      assert.ok(events.some((e) => e.action === 'deactivate' && e.from_id === asec && e.to_id == null));
      assert.ok(events.some((e) => e.action === 'rollback'));

      // Releases retained.
      assert.equal((await counts(client)).releases >= 3, true);
    } finally {
      client.release();
    }
  });
});
