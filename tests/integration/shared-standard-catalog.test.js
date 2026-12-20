/**
 * Disposable 5556: GET /catalog serves verified performance trees when present.
 * Never touches 5545, 5544, or the isolated public fixture row except through a throwaway schema.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  DISPOSABLE_PG_PORT,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';
import {VENOM_ID, venomTree} from '../fixtures/performance-catalog/venom-provider-row.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');

function disposableTarget(schema) {
  return {
    port: DISPOSABLE_PG_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    schema,
    allowDisposableWrite: true,
  };
}

async function seedLegacyCatalog(pool) {
  const {rows: [standard]} = await pool.query(
    `INSERT INTO catalog_releases(provider, version, source_url, sha256)
     VALUES ('fixture', '0.0.1', 'fixture://legacy', $1) RETURNING id`,
    ['c'.repeat(64)],
  );
  await pool.query(`INSERT INTO cars(car_id, name) VALUES ('fixture-car', 'Fixture Car') ON CONFLICT DO NOTHING`);
  await pool.query(
    `INSERT INTO car_versions(release_id, car_id, class, max_stars) VALUES ($1, 'fixture-car', 'D', 3)`,
    [standard.id],
  );
}

async function registerTree(pool, schema, provider, version, body) {
  const client = await pool.connect();
  try {
    return await registerPerformanceCatalogRelease(client, {
      provider,
      version,
      sourceUrl: `fixture://shared-catalog/${provider}/${version}`,
      body,
    }, disposableTarget(schema));
  } finally {
    client.release();
  }
}

test('GET /catalog stays on car_versions when no performance releases exist', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  const db = await createIsolatedSchema();
  try {
    await seedLegacyCatalog(db.pool);
    const api = await startApi(db.schema);
    try {
      const catalog = await (await fetch(`${api.base}/catalog`)).json();
      assert.deepEqual(catalog.map((row) => row.car_id), ['fixture-car']);
    } finally {
      await api.stop();
    }
  } finally {
    await db.drop();
  }
});

test('GET /catalog serves merged performance trees instead of the fixture table', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  const db = await createIsolatedSchema();
  try {
    for (const name of ['006_evo_catalog_publication.sql', '007_evo_pointer_deactivate.sql', '008_performance_catalog_releases.sql']) {
      await db.pool.query(sql(name));
    }
    await seedLegacyCatalog(db.pool);
    await registerTree(db.pool, db.schema, 'asec', 'shared-asec', venomTree('asec', 41.77));
    await registerTree(db.pool, db.schema, 'a9garage', 'shared-a9', venomTree('a9garage', 41.77));
    const api = await startApi(db.schema);
    try {
      const response = await fetch(`${api.base}/catalog`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control') || '', /max-age=60/);
      const catalog = await response.json();
      assert.deepEqual(catalog.map((row) => row.car_id), [VENOM_ID]);
      assert.equal(catalog[0].provider, 'merged');
      assert.equal(catalog.some((row) => row.car_id === 'fixture-car'), false);
    } finally {
      await api.stop();
    }
  } finally {
    await db.drop();
  }
});
