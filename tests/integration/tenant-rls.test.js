import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {empty, ingest} from '../../src/model.js';
import {upsertNormalizedGarage} from '../../server/personal-store.mjs';
import {withTenant} from '../../server/tenant-db.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT);
if (port !== 5556) throw new Error(`tenant RLS requires GL_DB_PORT=5556; got ${process.env.GL_DB_PORT || 'unset'}`);
const appPassword = process.env.GL_DB_APP_PASSWORD || password;

function adminPool() {
  return new pg.Pool({host: '127.0.0.1', port, database: 'garageledger', user: 'garageledger', password});
}

function appPool() {
  return new pg.Pool({
    host: '127.0.0.1',
    port,
    database: 'garageledger',
    user: 'garageledger_app',
    password: appPassword,
  });
}

async function migrate(client) {
  for (const f of [
    'db/001.sql',
    'db/002_personal_normalized.sql',
    'db/003_persistence_hardening.sql',
    'db/004_tenant_rls.sql',
  ]) {
    await client.query(readFileSync(join(root, f), 'utf8'));
  }
}

async function ensureAppRole(admin) {
  await admin.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
        CREATE ROLE garageledger_app LOGIN PASSWORD '${String(appPassword).replace(/'/g, "''")}';
      ELSE
        ALTER ROLE garageledger_app WITH LOGIN PASSWORD '${String(appPassword).replace(/'/g, "''")}';
      END IF;
    END $$;
  `);
  await admin.query(`GRANT USAGE ON SCHEMA public TO garageledger_app`);
  await admin.query(`
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      workspaces, personal_garages, owned_vehicles, configuration_revisions,
      metric_observations, upgrade_slot_states, acquisition_candidates,
      evidence_records, reference_release_links, personal_migration_runs
    TO garageledger_app
  `);
  await admin.query(`GRANT SELECT ON catalog_releases, cars, car_versions, upgrade_costs, evo_parts TO garageledger_app`);
  await admin.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO garageledger_app`);
}

function miniState(id, name) {
  return ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: id, car: name, locked: false, star: 1, upgStar: 0, evo: false, oc: false}],
  });
}

test('RLS under garageledger_app isolates two accounts and fails closed without tenant', async () => {
  if (!password) throw new Error('GL_DB_PASSWORD required');
  const admin = adminPool();
  const ac = await admin.connect();
  try {
    await migrate(ac);
    await ensureAppRole(ac);
  } finally {
    ac.release();
  }

  // Seed as table owner (bypasses RLS) with explicit tenant context for clarity.
  const seed = await admin.connect();
  try {
    await seed.query(`DELETE FROM personal_garages WHERE owner_key = ANY($1::text[])`, [['account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']]);
    await seed.query(`DELETE FROM workspaces WHERE id = ANY($1::text[])`, [['account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']]);
    await seed.query('BEGIN');
    await seed.query(`SELECT set_config('app.owner_key', $1, true)`, ['account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa']);
    await upsertNormalizedGarage(seed, 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', miniState('car-a', 'Car A'), 1);
    await seed.query(`INSERT INTO workspaces(id,revision,state) VALUES ($1,1,$2::jsonb) ON CONFLICT(id) DO UPDATE SET revision=1, state=EXCLUDED.state`, [
      'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', JSON.stringify(miniState('car-a', 'Car A')),
    ]);
    await seed.query('COMMIT');

    await seed.query('BEGIN');
    await seed.query(`SELECT set_config('app.owner_key', $1, true)`, ['account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']);
    await upsertNormalizedGarage(seed, 'account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', miniState('car-b', 'Car B'), 1);
    await seed.query(`INSERT INTO workspaces(id,revision,state) VALUES ($1,1,$2::jsonb) ON CONFLICT(id) DO UPDATE SET revision=1, state=EXCLUDED.state`, [
      'account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', JSON.stringify(miniState('car-b', 'Car B')),
    ]);
    await seed.query('COMMIT');
  } finally {
    seed.release();
  }

  const app = appPool();
  try {
    // Missing tenant context → fail closed (no rows).
    const bare = await app.connect();
    try {
      await bare.query(`SELECT set_config('app.owner_key', '', true)`);
      const {rows} = await bare.query(`SELECT owner_key FROM personal_garages`);
      assert.equal(rows.length, 0);
    } finally {
      bare.release();
    }

    const aRows = await withTenant(app, 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', async (client) => {
      const {rows} = await client.query(`SELECT owner_key FROM personal_garages`);
      return rows;
    });
    assert.deepEqual(aRows.map((r) => r.owner_key), ['account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa']);

    const bPeek = await withTenant(app, 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', async (client) => {
      const {rows} = await client.query(`SELECT owner_key FROM personal_garages WHERE owner_key=$1`, ['account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']);
      return rows;
    });
    assert.equal(bPeek.length, 0);

    // Cross-account write attempt blocked by WITH CHECK.
    await assert.rejects(async () => {
      await withTenant(app, 'account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', async (client) => {
        await client.query(
          `INSERT INTO personal_garages(owner_key, revision) VALUES ($1, 1)`,
          ['account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'],
        );
      });
    });
  } finally {
    await app.end();
    await admin.end();
  }
});
