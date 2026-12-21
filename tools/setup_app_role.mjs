#!/usr/bin/env node
/**
 * Create/update non-owner runtime role garageledger_app for RLS.
 * Migrations remain on garageledger (owner). API should use GL_DB_APP_USER.
 *
 *   node --env-file=.env tools/setup_app_role.mjs
 */
import pg from 'pg';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const adminPassword = process.env.GL_DB_PASSWORD;
const appPassword = process.env.GL_DB_APP_PASSWORD || adminPassword;
if (!adminPassword) {
  console.error('GL_DB_PASSWORD required');
  process.exit(1);
}

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: adminPassword,
});

const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
        CREATE ROLE garageledger_app LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}';
      ELSE
        ALTER ROLE garageledger_app WITH LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}';
      END IF;
    END $$;
  `);
  await client.query(`GRANT CONNECT ON DATABASE garageledger TO garageledger_app`);
  await client.query(`GRANT USAGE ON SCHEMA public TO garageledger_app`);
  await client.query(`
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      workspaces, personal_garages, owned_vehicles, configuration_revisions,
      metric_observations, upgrade_slot_states, acquisition_candidates,
      evidence_records, reference_release_links, personal_migration_runs
    TO garageledger_app
  `);
  await client.query(`
    GRANT SELECT ON catalog_releases, cars, car_versions, upgrade_costs, evo_parts, schema_migrations
    TO garageledger_app
  `);
  const {rows: authTables} = await client.query(`SELECT to_regclass('public.accounts') IS NOT NULL AS present`);
  if (authTables[0].present) {
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, sessions, login_attempts TO garageledger_app`);
  }
  const {rows: evoTables} = await client.query(`SELECT to_regclass('public.evo_reference_pointers') IS NOT NULL AS present`);
  if (evoTables[0].present) {
    // Runtime reads EVO pointers only; activation/rollback run as the owner role.
    await client.query(`GRANT SELECT ON evo_reference_pointers, evo_reference_pointer_events TO garageledger_app`);
  }
  const {rows: perfTables} = await client.query(
    `SELECT to_regclass('public.performance_catalog_payloads') IS NOT NULL AS present`,
  );
  if (perfTables[0].present) {
    // I3a: app may read performance payloads/holds; registration remains owner/operator.
    await client.query(
      `GRANT SELECT ON performance_catalog_payloads, performance_catalog_retention_holds TO garageledger_app`,
    );
  }
  await client.query(`
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO garageledger_app
  `);
  await client.query('COMMIT');
  console.log(JSON.stringify({ok: true, role: 'garageledger_app', note: 'Set GL_DB_APP_USER=garageledger_app for API runtime'}, null, 2));
} catch (e) {
  await client.query('ROLLBACK');
  console.error(e.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
