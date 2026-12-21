#!/usr/bin/env node
/**
 * Auditable correction: stock acceptance tooling historically wrote operator provenance.
 * Relabels kind only; never rewrites parts. Default: dry-run on validation-rc1-276.
 *
 *   node --env-file=.env tools/correct_stock_acceptance_provenance_276.mjs
 *   node --env-file=.env tools/correct_stock_acceptance_provenance_276.mjs --apply
 *   node --env-file=.env tools/correct_stock_acceptance_provenance_276.mjs --workspace=validation-rc1-276-pr26-accept --apply
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  expandDurableWorkspaceFromClient,
  projectDurableWorkspacePersistence,
} from '../server/expand-durable-workspace.mjs';
import {correctMislabeledStockAcceptanceProvenance} from '../src/stock-config.js';
import {investmentCoverage} from '../src/analytics.js';
import {selectCatalog} from '../src/catalog-policy.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/stock-acceptance-provenance-correction.json');
const apply = process.argv.includes('--apply');
const wsArg = process.argv.find((a) => a.startsWith('--workspace='));
const OWNER = wsArg ? wsArg.slice('--workspace='.length) : 'validation-rc1-276';

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const localBefore = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  const cur = await client.query(
    `SELECT revision::text AS revision, state FROM workspaces WHERE id=$1 FOR UPDATE`,
    [OWNER],
  );
  if (!cur.rows.length) throw new Error(`Workspace ${OWNER} not found`);
  const beforeRev = cur.rows[0].revision;
  const stored = cur.rows[0].state;
  const state = await expandDurableWorkspaceFromClient(client, stored);
  const cars = state.cars.filter((c) => c.active && !c.raw?.locked);
  const asec = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  const beforeCov = investmentCoverage(cars, asec);
  const result = correctMislabeledStockAcceptanceProvenance(state);
  const afterCars = result.state.cars.filter((c) => c.active && !c.raw?.locked);
  const afterCov = investmentCoverage(afterCars, asec);

  const report = {
    workspace: OWNER,
    applied: apply,
    before_revision: beforeRev,
    local_revision_before: localBefore.rows[0]?.revision,
    corrected: result.corrected.length,
    idempotent: result.idempotent.length,
    rejected: result.rejected.length,
    sample_corrected: result.corrected.slice(0, 5),
    coverage_before: {
      exact: beforeCov.exact_installed_remaining_complete,
      acceptance: beforeCov.acceptance_tooling_configuration_confirmed,
      operator: beforeCov.operator_configuration_confirmed,
      stock: beforeCov.stock_configuration_confirmed,
    },
    coverage_after: {
      exact: afterCov.exact_installed_remaining_complete,
      acceptance: afterCov.acceptance_tooling_configuration_confirmed,
      operator: afterCov.operator_configuration_confirmed,
      stock: afterCov.stock_configuration_confirmed,
    },
    note: 'Kind relabel only; parts and observations unchanged. Exact remaining coverage must stay identical.',
  };

  if (apply) {
    const persisted = projectDurableWorkspacePersistence(stored, result.state);
    await client.query(
      `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
      [OWNER, JSON.stringify(persisted)],
    );
  }
  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  report.local_revision_after = localAfter.rows[0]?.revision;
  report.local_untouched = report.local_revision_before === report.local_revision_after;
  await client.query('COMMIT');
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (e) {
  try { await client.query('ROLLBACK'); } catch { /* ignore */ }
  console.error(e);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
