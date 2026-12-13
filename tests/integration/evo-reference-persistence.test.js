/**
 * Disposable PG 5556: Stage A normalized EVO parts round-trip into evo_parts.
 * Rolls back — never publishes to personal catalogs or mutates tw5126.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {
  normalizeAsecEvoDocument,
  toLegacyEvoPartsRows,
} from '../../src/evo-reference.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT || 0);

function pool() {
  if (!password) throw new Error('GL_DB_PASSWORD required');
  if (port !== 5556) throw new Error('Disposable persistence requires GL_DB_PORT=5556');
  return new pg.Pool({
    host: process.env.GL_DB_HOST || '127.0.0.1',
    port,
    database: process.env.GL_DB_NAME || 'garageledger',
    user: process.env.GL_DB_USER || 'garageledger',
    password,
  });
}

const shelbyDoc = {
  info: {name: 'Ford Shelby GT350R', stars: 4, class: 'D'},
  stock: {
    weight: 1781,
    rank: 2548,
    topSpeed: {ground: 334.5},
    accel: {ground: 68.4},
    handling: {main: 58.97},
    nitro: {basic: 40.5},
  },
  archetypes: [{id: 'heavy', minWeight: 1781, maxWeight: 1960, handling: -7, rank: -50}],
  parts: {
    engine: [
      {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
      {id: 'engine_overload', type: 'overload', name: 'Cast Iron', effects: {weight: 120, rank: 200}},
    ],
    drivetrain: [{id: 'drivetrain_stock', type: 'stock', name: 'Standard', effects: {}}],
    nitroSys: [{id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}}],
    nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
    specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
  },
};

test('normalized EVO parts persist under disposable release and roll back', async (t) => {
  if (!password || port !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }

  const vehicle = normalizeAsecEvoDocument(shelbyDoc, {asecId: 21, acquiredAt: '2026-12-13T00:00:00.000Z'});
  const rows = toLegacyEvoPartsRows(vehicle);
  assert.ok(rows.length >= 6);

  const p = pool();
  const client = await p.connect();
  try {
    await client.query(readFileSync(join(root, 'db/001.sql'), 'utf8'));
    await client.query('BEGIN');
    const beforeParts = await client.query('SELECT count(*)::int AS n FROM evo_parts');
    const beforeTw = await client.query(
      `SELECT revision::text AS revision FROM workspaces
       WHERE id = (SELECT 'account:' || id::text FROM accounts WHERE lower(username)='tw5126')`,
    );

    const {rows: [release]} = await client.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256)
       VALUES('asec-evo-fixture','stage-a-persistence','https://asec.tools/data/evo/21_evo.json',$1)
       RETURNING id`,
      ['c'.repeat(64)],
    );
    await client.query(
      `INSERT INTO cars(car_id, name) VALUES($1,$2) ON CONFLICT (car_id) DO NOTHING`,
      [vehicle.car_id, vehicle.name],
    );
    await client.query(
      `INSERT INTO car_versions(release_id, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw)
       VALUES($1,$2,'D',4,$3::jsonb,NULL,TRUE,$4::jsonb)`,
      [
        release.id,
        vehicle.car_id,
        JSON.stringify({rank: vehicle.stock.rank, weight: vehicle.stock.weight}),
        JSON.stringify({schema: vehicle.schema, provider: vehicle.provider}),
      ],
    );
    for (const row of rows) {
      await client.query(
        `INSERT INTO evo_parts(release_id, car_id, part_id, category, name, effects, raw)
         VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
        [
          release.id,
          row.car_id,
          row.part_id,
          row.category,
          row.name,
          JSON.stringify(row.effects),
          JSON.stringify(row.raw),
        ],
      );
    }

    const {rows: stored} = await client.query(
      `SELECT part_id, category, raw->>'stock' AS stock
       FROM evo_parts WHERE release_id=$1 AND car_id=$2 ORDER BY part_id`,
      [release.id, vehicle.car_id],
    );
    assert.ok(stored.some((row) => row.category === 'transmission'));
    assert.ok(stored.some((row) => row.stock === 'true'));
    assert.ok(stored.some((row) => row.stock === 'false'));

    const afterTw = await client.query(
      `SELECT revision::text AS revision FROM workspaces
       WHERE id = (SELECT 'account:' || id::text FROM accounts WHERE lower(username)='tw5126')`,
    );
    if (beforeTw.rows[0] && afterTw.rows[0]) {
      assert.equal(afterTw.rows[0].revision, beforeTw.rows[0].revision);
    }

    await client.query('ROLLBACK');
    const afterParts = await client.query('SELECT count(*)::int AS n FROM evo_parts');
    assert.equal(afterParts.rows[0].n, beforeParts.rows[0].n);
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw error;
  } finally {
    client.release();
    await p.end();
  }
});
