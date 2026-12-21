#!/usr/bin/env node
/**
 * Acceptance: stock installed-configuration confirmation on validation-rc1-276.
 * Confirms a small subset first, then the remaining eligible cohort under ASEC-only.
 * Does not touch local. Provenance is acceptance tooling confirmation on the validation slot —
 * not a claim of independent in-game operator verification.
 *
 *   node --env-file=.env tools/accept_stock_confirm_276.mjs
 *   node --env-file=.env tools/accept_stock_confirm_276.mjs --subset-only
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  expandDurableWorkspaceFromClient,
  projectDurableWorkspacePersistence,
} from '../server/expand-durable-workspace.mjs';
import {selectCatalog} from '../src/catalog-policy.js';
import {planStockConfigurationConfirmations} from '../src/garage-completion.js';
import {
  confirmStockConfigurations,
  isStockPartsConfirmedZero,
  STOCK_ACCEPTANCE_PROVENANCE,
} from '../src/stock-config.js';
import {investmentCoverage, investmentBreakdown} from '../src/analytics.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/stock-confirm-acceptance-276.json');
const OWNER = 'validation-rc1-276';
const SUBSET_ONLY = process.argv.includes('--subset-only');
const SUBSET_N = 5;

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

function measure(cars, catalog) {
  const plan = planStockConfigurationConfirmations(cars, catalog);
  const cov = investmentCoverage(cars, catalog);
  return {plan, cov};
}

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const localBefore = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  const cur = await client.query(
    `SELECT revision::text AS revision, state FROM workspaces WHERE id=$1 FOR UPDATE`,
    [OWNER],
  );
  const stored = cur.rows[0].state;
  let state = await expandDurableWorkspaceFromClient(client, stored);
  const asec = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  const merged = selectCatalog(state.catalog, state.catalogViews, 'merged_strict');
  const a9 = selectCatalog(state.catalog, state.catalogViews, 'a9_only');

  let cars = state.cars.filter((c) => c.active && c.raw?.locked === false);
  const before = measure(cars, asec);
  const eligibleIds = before.plan.eligible.map((r) => r.id).sort();
  const subset = eligibleIds.slice(0, SUBSET_N);

  const subsetResult = confirmStockConfigurations(state, subset, asec, {provenanceKind: STOCK_ACCEPTANCE_PROVENANCE});
  state = subsetResult.state;
  cars = state.cars.filter((c) => c.active && c.raw?.locked === false);
  const afterSubset = measure(cars, asec);

  let fullResult = {confirmed: [], rejected: [], idempotent: []};
  if (!SUBSET_ONLY) {
    const remaining = planStockConfigurationConfirmations(cars, asec).eligible.map((r) => r.id);
    fullResult = confirmStockConfigurations(state, remaining, asec, {provenanceKind: STOCK_ACCEPTANCE_PROVENANCE});
    state = fullResult.state;
    cars = state.cars.filter((c) => c.active && c.raw?.locked === false);
  }

  // Idempotent re-run on all confirmed
  const confirmedIds = cars
    .filter((c) => c.configurationConfirmation?.kind === STOCK_ACCEPTANCE_PROVENANCE
    || c.configurationConfirmation?.kind === 'user_confirmed_stock_configuration')
    .map((c) => c.raw.carId);
  const idem = confirmStockConfigurations(state, confirmedIds, asec, {
    provenanceKind: STOCK_ACCEPTANCE_PROVENANCE,
  });
  state = idem.state;

  // Policy switch recalculation (parts must remain)
  const afterAsec = measure(state.cars.filter((c) => c.active && !c.raw.locked), asec);
  const afterMerged = measure(state.cars.filter((c) => c.active && !c.raw.locked), merged);
  const afterA9 = measure(state.cars.filter((c) => c.active && !c.raw.locked), a9);
  const partsStillConfirmed = state.cars.filter((c) => c.active && !c.raw.locked
    && (c.configurationConfirmation?.kind === STOCK_ACCEPTANCE_PROVENANCE
      || c.configurationConfirmation?.kind === 'user_confirmed_stock_configuration')
    && isStockPartsConfirmedZero(c.parts)).length;

  // Sample breakdown
  const sampleId = confirmedIds[0];
  const sampleCar = state.cars.find((c) => c.raw.carId === sampleId);
  const sampleBreakdown = sampleCar ? investmentBreakdown(sampleCar, asec[sampleId]) : null;

  state.meta = {
    ...(state.meta || {}),
    stock_confirm_acceptance_at: new Date().toISOString(),
    stock_confirm_subset: subset,
    stock_confirm_note: 'Validation-slot acceptance confirmations with acceptance_tooling_stock_configuration provenance. Not personal operator approval or independent in-game verification.',
  };

  state = projectDurableWorkspacePersistence(stored, state);
  await client.query(
    `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
    [OWNER, JSON.stringify(state)],
  );
  const after = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id=$1`, [OWNER]);
  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  await client.query('COMMIT');

  const report = {
    validation_revision_before: cur.rows[0].revision,
    validation_revision_after: after.rows[0].revision,
    local_untouched: localBefore.rows[0]?.revision === localAfter.rows[0]?.revision,
    local_revision: localAfter.rows[0]?.revision,
    eligible_before: eligibleIds.length,
    subset: {
      ids: subset,
      confirmed: subsetResult.confirmed,
      rejected: subsetResult.rejected,
      coverage: afterSubset.cov,
    },
    full: SUBSET_ONLY ? null : {
      confirmed: fullResult.confirmed,
      rejected: fullResult.rejected,
      idempotent_pass: idem.idempotent.length,
      coverage_asec: afterAsec.cov,
      coverage_merged: afterMerged.cov,
      coverage_a9: afterA9.cov,
    },
    parts_still_confirmed_after_policy_views: partsStillConfirmed,
    sample_breakdown: sampleBreakdown,
    theoretical_exact_if_all_70: '70/276',
    actual_exact_asec: `${afterAsec.cov.exact_installed_remaining_complete}/${afterAsec.cov.cars}`,
    independently_verified_current: 0,
  };
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    eligible_before: eligibleIds.length,
    subset_confirmed: subsetResult.confirmed.length,
    full_confirmed: fullResult.confirmed?.length ?? 0,
    exact_asec: report.actual_exact_asec,
    stock_confirmed: afterAsec.cov.stock_configuration_confirmed,
    local_untouched: report.local_untouched,
    validation_revision: after.rows[0].revision,
    out: OUT,
  }, null, 2));
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
