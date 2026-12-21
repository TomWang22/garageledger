#!/usr/bin/env node
/**
 * Acceptance: No-EIP installed-configuration confirmation on validation-rc1-276.
 * Confirms a small subset first, then remaining eligible under ASEC-only.
 * Uses acceptance_tooling_no_eip_configuration — not personal operator approval.
 * C7.R remains deferred. Does not touch local.
 *
 *   node --env-file=.env tools/accept_no_eip_confirm_276.mjs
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
import {planNoEipConfigurationConfirmations} from '../src/garage-completion.js';
import {
  confirmNoEipConfigurations,
  isNoEipPartsMatch,
  NO_EIP_ACCEPTANCE_PROVENANCE,
  NO_EIP_BULK_DEFERRED_IDS,
} from '../src/no-eip-config.js';
import {investmentCoverage, investmentBreakdown} from '../src/analytics.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/no-eip-confirm-acceptance-276.json');
const OWNER = 'validation-rc1-276';
const SUBSET_N = 3;

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

function measure(cars, catalog) {
  return {
    plan: planNoEipConfigurationConfirmations(cars, catalog),
    cov: investmentCoverage(cars, catalog),
  };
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
  const beforeKinds = cars.reduce((a, c) => {
    const k = c.configurationConfirmation?.kind || 'none';
    a[k] = (a[k] || 0) + 1;
    return a;
  }, {});
  const before = measure(cars, asec);
  const eligibleIds = before.plan.eligible.map((r) => r.id).sort();
  const subset = eligibleIds.slice(0, SUBSET_N);

  const subsetResult = confirmNoEipConfigurations(state, subset, asec, {
    provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE,
  });
  state = subsetResult.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);
  const afterSubset = measure(cars, asec);

  const remaining = planNoEipConfigurationConfirmations(cars, asec).eligible.map((r) => r.id);
  const fullResult = confirmNoEipConfigurations(state, remaining, asec, {
    provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE,
  });
  state = fullResult.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  const confirmedIds = cars
    .filter((c) => c.configurationConfirmation?.kind === NO_EIP_ACCEPTANCE_PROVENANCE)
    .map((c) => c.raw.carId);
  const idem = confirmNoEipConfigurations(state, confirmedIds, asec, {
    provenanceKind: NO_EIP_ACCEPTANCE_PROVENANCE,
  });
  state = idem.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  const afterAsec = measure(cars, asec);
  const afterMerged = measure(cars, merged);
  const afterA9 = measure(cars, a9);

  const sampleId = confirmedIds[0];
  const sampleCar = state.cars.find((c) => c.raw.carId === sampleId);
  const sampleBreakdown = sampleCar ? investmentBreakdown(sampleCar, asec[sampleId]) : null;

  state.meta = {
    ...(state.meta || {}),
    no_eip_confirm_acceptance_at: new Date().toISOString(),
    no_eip_confirm_note: 'Acceptance-tooling No-EIP confirmations. Not personal operator approval or verified-current.',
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
    kinds_before: beforeKinds,
    eligible_before: eligibleIds.length,
    deferred_excluded: [...NO_EIP_BULK_DEFERRED_IDS],
    subset: {ids: subset, confirmed: subsetResult.confirmed, rejected: subsetResult.rejected, coverage: afterSubset.cov},
    full: {
      confirmed: fullResult.confirmed,
      rejected: fullResult.rejected,
      idempotent_pass: idem.idempotent.length,
      coverage_asec: afterAsec.cov,
      coverage_merged: afterMerged.cov,
      coverage_a9: afterA9.cov,
    },
    sample_breakdown: sampleBreakdown,
    conditional_if_eight: '216/276',
    conditional_if_nine: '217/276',
    actual_exact_asec: `${afterAsec.cov.exact_installed_remaining_complete}/${afterAsec.cov.cars}`,
    independently_verified_current: cars.filter((c) => c.status === 'verified').length,
    note: 'Acceptance-tooling provenance only — not personal operator approval',
  };
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    eligible: eligibleIds.length,
    subset: subsetResult.confirmed.length,
    full: fullResult.confirmed.length,
    rejected: fullResult.rejected.length,
    exact_asec: report.actual_exact_asec,
    no_eip: afterAsec.cov.no_eip_configuration_confirmed,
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
