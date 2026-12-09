import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {empty, ingest, save} from '../../src/model.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT || 5545);

function pool() {
  if (!password) throw new Error('GL_DB_PASSWORD is required for integration tests');
  return new pg.Pool({
    host: '127.0.0.1',
    port,
    database: 'garageledger',
    user: 'garageledger',
    password,
  });
}

function syntheticState() {
  const imported = ingest(empty(), {
    a9garage_export: 1,
    cars: [{car: 'Fixture Car', carId: 'fixture-car', star: 3, upgStar: 2, locked: false}],
  });
  return save(imported, 'fixture-car', {
    rank: 1000,
    top_speed_mph: 150,
    acceleration: 60,
    handling: 50,
    nitro: 70,
    stars: 3,
    maxStars: 4,
    class: 'D',
  }, true);
}

test('migrations create expected GarageLedger schema', async () => {
  const p = pool();
  try {
    await p.query(readFileSync(join(root, 'db/001.sql'), 'utf8'));
    const {rows} = await p.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])
      ORDER BY table_name
    `, [['cars', 'car_versions', 'catalog_releases', 'evo_parts', 'upgrade_costs', 'workspaces']]);
    assert.deepEqual(rows.map((r) => r.table_name), [
      'car_versions',
      'cars',
      'catalog_releases',
      'evo_parts',
      'upgrade_costs',
      'workspaces',
    ]);
    const {rows: db} = await p.query('SELECT current_database() AS db, current_user AS usr');
    assert.equal(db[0].db, 'garageledger');
    assert.equal(db[0].usr, 'garageledger');
  } finally {
    await p.end();
  }
});

test('catalog release and workspace snapshot persist with revision checks', async () => {
  const p = pool();
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    await client.query(readFileSync(join(root, 'db/001.sql'), 'utf8'));
    const {rows: [release]} = await client.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256)
       VALUES('fixture','0.0.1','https://example.invalid/fixture',$1)
       ON CONFLICT(provider, version) DO UPDATE SET source_url = EXCLUDED.source_url
       RETURNING id`,
      ['a'.repeat(64)],
    );
    await client.query(`INSERT INTO cars(car_id, name) VALUES('fixture-car','Fixture Car') ON CONFLICT DO NOTHING`);
    await client.query(
      `INSERT INTO car_versions(release_id, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw)
       VALUES($1,'fixture-car','D',3,'{}'::jsonb,'{}'::jsonb,false,'{}'::jsonb)
       ON CONFLICT DO NOTHING`,
      [release.id],
    );

    const state = syntheticState();
    assert.equal(state.schema, 'garageledger-1');
    ingest(empty(), state);

    await client.query(`DELETE FROM workspaces WHERE id = 'integration-workspace'`);
    const inserted = await client.query(
      `INSERT INTO workspaces(id, revision, state) VALUES('integration-workspace', 1, $1::jsonb)
       RETURNING revision::text`,
      [JSON.stringify(state)],
    );
    assert.equal(inserted.rows[0].revision, '1');

    const updated = await client.query(
      `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb, updated_at = now()
       WHERE id = $1 AND revision = 1::bigint
       RETURNING revision::text`,
      ['integration-workspace', JSON.stringify(state)],
    );
    assert.equal(updated.rows[0].revision, '2');

    const conflict = await client.query(
      `UPDATE workspaces SET revision = revision + 1
       WHERE id = $1 AND revision = 999999::bigint
       RETURNING revision::text`,
      ['integration-workspace'],
    );
    assert.equal(conflict.rows.length, 0);

    const {rows: [ws]} = await client.query(
      `SELECT revision::text, state FROM workspaces WHERE id = 'integration-workspace'`,
    );
    assert.equal(ws.revision, '2');
    assert.equal(ws.state.schema, 'garageledger-1');
    assert.equal(ws.state.cars[0].raw.carId, 'fixture-car');

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await p.end();
  }
});
