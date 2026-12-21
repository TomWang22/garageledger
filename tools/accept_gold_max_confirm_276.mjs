#!/usr/bin/env node
/**
 * Acceptance: gold-max / standard-max installed-configuration confirmation on validation-rc1-276.
 * Confirms a small subset first, then remaining eligible under ASEC-only.
 * Uses acceptance_tooling_gold_max_configuration provenance — not personal operator approval.
 * Does not touch local. CLK GTR remains deferred from bulk eligibility.
 *
 *   node --env-file=.env tools/accept_gold_max_confirm_276.mjs
 *   node --env-file=.env tools/accept_gold_max_confirm_276.mjs --subset-only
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
import {planGoldMaxConfigurationConfirmations} from '../src/garage-completion.js';
import {
  confirmGoldMaxConfigurations,
  isGoldMaxPartsMatch,
  catalogConfirmedZeroEipSlots,
  GOLD_MAX_ACCEPTANCE_PROVENANCE,
  GOLD_MAX_BULK_DEFERRED_IDS,
} from '../src/gold-max-config.js';
import {investmentCoverage, investmentBreakdown} from '../src/analytics.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/gold-max-confirm-acceptance-276.json');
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
  const plan = planGoldMaxConfigurationConfirmations(cars, catalog);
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
  const stockBefore = cars.filter((c) => c.configurationConfirmation?.kind === 'user_confirmed_stock_configuration'
    || c.configurationConfirmation?.kind === 'acceptance_tooling_stock_configuration').length;
  const before = measure(cars, asec);
  const eligibleIds = before.plan.eligible.map((r) => r.id).sort();
  const zeroEipEligible = eligibleIds.filter((id) => catalogConfirmedZeroEipSlots(asec[id]));
  const subset = eligibleIds.slice(0, SUBSET_N);

  const subsetResult = confirmGoldMaxConfigurations(state, subset, asec, {
    provenanceKind: GOLD_MAX_ACCEPTANCE_PROVENANCE,
  });
  state = subsetResult.state;
  cars = state.cars.filter((c) => c.active && c.raw?.locked === false);
  const afterSubset = measure(cars, asec);

  let fullResult = {confirmed: [], rejected: [], idempotent: []};
  if (!SUBSET_ONLY) {
    const remaining = planGoldMaxConfigurationConfirmations(cars, asec).eligible.map((r) => r.id);
    fullResult = confirmGoldMaxConfigurations(state, remaining, asec, {
      provenanceKind: GOLD_MAX_ACCEPTANCE_PROVENANCE,
    });
    state = fullResult.state;
    cars = state.cars.filter((c) => c.active && c.raw?.locked === false);
  }

  const confirmedIds = cars
    .filter((c) => c.configurationConfirmation?.kind === GOLD_MAX_ACCEPTANCE_PROVENANCE
      || c.configurationConfirmation?.kind === 'user_confirmed_gold_max_configuration')
    .map((c) => c.raw.carId);
  const idem = confirmGoldMaxConfigurations(state, confirmedIds, asec, {
    provenanceKind: GOLD_MAX_ACCEPTANCE_PROVENANCE,
  });
  state = idem.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  const afterAsec = measure(cars, asec);
  const afterMerged = measure(cars, merged);
  const afterA9 = measure(cars, a9);

  const partsStillMatch = cars.filter((c) => (
    (c.configurationConfirmation?.kind === GOLD_MAX_ACCEPTANCE_PROVENANCE
      || c.configurationConfirmation?.kind === 'user_confirmed_gold_max_configuration')
    && isGoldMaxPartsMatch(c.parts, asec[c.raw.carId])
  )).length;

  const historyArchived = cars.filter((c) => (
    c.configurationConfirmation?.kind === GOLD_MAX_ACCEPTANCE_PROVENANCE
    && Array.isArray(c.history) && c.history.length > 0
  )).length;

  const sampleId = confirmedIds[0];
  const sampleCar = state.cars.find((c) => c.raw.carId === sampleId);
  const sampleBreakdown = sampleCar ? investmentBreakdown(sampleCar, asec[sampleId]) : null;

  const verifiedCurrent = cars.filter((c) => c.status === 'verified').length;
  const deferredPresent = [...GOLD_MAX_BULK_DEFERRED_IDS].filter((id) => cars.some((c) => c.raw.carId === id));

  state.meta = {
    ...(state.meta || {}),
    gold_max_confirm_acceptance_at: new Date().toISOString(),
    gold_max_confirm_subset: subset,
    gold_max_confirm_note: 'Validation-slot acceptance confirmations with acceptance_tooling_gold_max_configuration provenance. Not personal operator in-game approval or verified-current performance.',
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
    stock_confirmations_preserved: stockBefore,
    eligible_before: eligibleIds.length,
    zero_eip_slot_eligible_included: zeroEipEligible.length,
    deferred_excluded: deferredPresent,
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
    gold_max_parts_still_match_after_policy_views: partsStillMatch,
    configuration_history_archived: historyArchived,
    sample_breakdown: sampleBreakdown,
    conditional_target_if_70_stock_plus_130_gold: '200/276',
    actual_exact_asec: `${afterAsec.cov.exact_installed_remaining_complete}/${afterAsec.cov.cars}`,
    actual_stock_confirmed: afterAsec.cov.stock_configuration_confirmed,
    actual_gold_max_confirmed: afterAsec.cov.gold_max_configuration_confirmed,
    independently_verified_current: verifiedCurrent,
    note: 'Acceptance-tooling provenance only — not personal operator approval',
  };
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    eligible_before: eligibleIds.length,
    zero_eip_included: zeroEipEligible.length,
    subset_confirmed: subsetResult.confirmed.length,
    full_confirmed: fullResult.confirmed?.length ?? 0,
    rejected: fullResult.rejected?.length ?? subsetResult.rejected.length,
    exact_asec: report.actual_exact_asec,
    gold_max_confirmed: afterAsec.cov.gold_max_configuration_confirmed,
    stock_preserved: stockBefore,
    verified_current: verifiedCurrent,
    local_untouched: report.local_untouched,
    validation_revision: after.rows[0].revision,
    history_archived: historyArchived,
    out: OUT,
  }, null, 2));
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
