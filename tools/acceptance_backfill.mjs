#!/usr/bin/env node
/**
 * Nonempty garage acceptance: import Dec 8 export via model.ingest, dry-run/backfill, parity.
 * Writes private report only (never commits private data).
 *
 *   node --env-file=.env tools/acceptance_backfill.mjs [garage.json] [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {empty, ingest} from '../src/model.js';
import {
  backfillWorkspace,
  loadNormalizedDump,
  exportGarageledgerState,
  exportParityReport,
  upsertNormalizedGarage,
} from '../server/personal-store.mjs';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const apply = process.argv.includes('--apply');
const garagePath = process.argv.slice(2).find((a) => !a.startsWith('--'))
  || 'private/garage-2026-12-08.json';
const owner = 'acceptance-dec8';

if (!process.env.GL_DB_PASSWORD) {
  console.error('GL_DB_PASSWORD required');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(garagePath, 'utf8'));
const state = ingest(empty(), raw);
const unlocked = state.cars.filter((c) => c.active).length;
const locked = state.cars.length - unlocked;
const evo = state.cars.filter((c) => c.raw.evo).length;
const manualRank = state.cars.filter((c) => c.raw.manualRank != null).length;

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});
const client = await pool.connect();
const report = {
  garagePath,
  owner,
  imported: {total: state.cars.length, unlocked, locked, evo, manualRank},
  note: 'No fabricated current stats — missing observations remain missing',
};

try {
  await client.query('BEGIN');
  await client.query(`DELETE FROM workspaces WHERE id=$1`, [owner]);
  await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
  await client.query(
    `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
    [owner, JSON.stringify(state)],
  );
  await client.query('COMMIT');

  const dry = await backfillWorkspace(client, owner, {dryRun: true});
  report.dryRun = {
    status: dry.status,
    vehicleCount: dry.report.vehicleCount,
    revisionCount: dry.report.revisionCount,
    candidateCount: dry.report.candidateCount,
    unsupportedSample: (dry.report.unsupported || []).slice(0, 20),
    unresolvedIdentities: dry.report.unresolvedIdentities,
    parity: dry.report.parity,
  };

  if (apply) {
    const first = await backfillWorkspace(client, owner, {dryRun: false});
    const second = await backfillWorkspace(client, owner, {dryRun: false});
    const dump = await loadNormalizedDump(client, owner);
    const restored = exportGarageledgerState(dump);
    const parity = exportParityReport(state, restored);
    const ids1 = first.report.result.stableIds?.vehicles || {};
    const ids2 = second.report.result.stableIds?.vehicles || {};
    const stable = Object.keys(ids1).every((k) => ids1[k] === ids2[k]);
    report.apply = {
      firstVehicles: first.report.result.vehicleCount,
      secondVehicles: second.report.result.vehicleCount,
      softRemovedSecond: second.report.result.softRemoved,
      stableVehicleIds: stable,
      parity,
      intentional: parity.intentional,
    };
  }
} catch (e) {
  report.error = e.message;
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}

const out = path.join('private', 'acceptance-backfill-v091.json');
fs.mkdirSync('private', {recursive: true});
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({wrote: out, ...report, dryParityOk: report.dryRun?.parity?.ok, applyParityOk: report.apply?.parity?.ok}, null, 2));
