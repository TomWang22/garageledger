#!/usr/bin/env node
/**
 * Idempotent workspace JSONB → normalized personal tables backfill.
 * Usage:
 *   node --env-file=.env tools/workspace_backfill.mjs [--dry-run|--apply] [owner_key]
 * Default owner_key: local
 * Never deletes workspaces rows. Prefer --dry-run first. Backup DB before --apply on real data.
 */
import pg from 'pg';
import {backfillWorkspace} from '../server/personal-store.mjs';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const args = process.argv.slice(2);
const dryRun = !args.includes('--apply');
const owner = args.find((a) => !a.startsWith('--')) || 'local';

if (!process.env.GL_DB_PASSWORD) {
  console.error('GL_DB_PASSWORD required');
  process.exit(1);
}

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

const client = await pool.connect();
try {
  const result = await backfillWorkspace(client, owner, {dryRun});
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'succeeded' || (result.report?.parity && !result.report.parity.ok)) {
    process.exitCode = 2;
  }
} finally {
  client.release();
  await pool.end();
}
