import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {parseAsecCarSingle} from '../../src/asec-json.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT);
if (port !== 5556) throw new Error(`catalog acquisition requires GL_DB_PORT=5556; got ${process.env.GL_DB_PORT || 'unset'}`);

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

const fixturePayload = [{
  brand: 'Lotus',
  model: 'E-R9',
  car_class: 'B',
  max_stars: 2,
  stock: {rank: 1000, stats: [160.9344, 50, 40, 30]},
  no_eip: {rank: 1100, stats: [160.9344, 51, 41, 31]},
  stars: {
    star_1: {rank: 1050, stats: [160.9344, 50.5, 40.5, 30.5]},
    star_2: {rank: 1100, stats: [160.9344, 51, 41, 31]},
  },
  evo: false,
  upg_patterns: {stars: {star_1: [1, 1, 0, 0, 0, 0, 0], star_2: [2, 1, 1, 0, 0, 0, 0]}},
  upg_cost: {lvl_cost: [10, 20], parts_cost: [5, 15, 30]},
}];

test('acquired-style ASEC record publishes without erasing unrelated cars', async () => {
  const parsed = parseAsecCarSingle(fixturePayload, {asecId: 170});
  assert.equal(parsed.car_id, 'lotus-e-r9');
  assert.equal(parsed.upgrade_costs_complete, true);

  const p = pool();
  const client = await p.connect();
  try {
    await client.query(readFileSync(join(root, 'db/001.sql'), 'utf8'));
    await client.query('BEGIN');
    const before = await client.query('SELECT count(*)::int AS n FROM cars');
    const {rows: [release]} = await client.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256)
       VALUES('asec-fixture','test-acquisition','https://asec.tools/',$1)
       RETURNING id`,
      ['b'.repeat(64)],
    );
    await client.query(`INSERT INTO cars(car_id, name) VALUES($1,$2) ON CONFLICT DO NOTHING`, [parsed.car_id, parsed.name]);
    await client.query(
      `INSERT INTO car_versions(release_id, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw)
       VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8::jsonb)
       ON CONFLICT DO NOTHING`,
      [release.id, parsed.car_id, parsed.class, parsed.max_stars, JSON.stringify(parsed.stock_stats), JSON.stringify(parsed.max_stats), parsed.evo_supported, JSON.stringify(parsed)],
    );
    const after = await client.query('SELECT count(*)::int AS n FROM cars');
    assert.ok(after.rows[0].n >= before.rows[0].n);
    const {rows} = await client.query(
      `SELECT c.car_id, v.class, v.max_stars FROM cars c JOIN car_versions v USING(car_id) WHERE c.car_id=$1 ORDER BY v.release_id DESC LIMIT 1`,
      [parsed.car_id],
    );
    assert.equal(rows[0].class, 'B');
    await client.query('ROLLBACK');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await p.end();
  }
});
