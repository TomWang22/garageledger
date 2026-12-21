#!/usr/bin/env node
/**
 * Isolated acceptance for PR #26: stock provenance correction, representative manual
 * configs, workspace copy, operator reconfirm. Does not invent parts on validation-rc1-276
 * beyond optional auditable stock kind correction (separate tool).
 *
 *   node --env-file=.env tools/accept_manual_config_workspace_copy_276.mjs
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
import {correctMislabeledStockAcceptanceProvenance} from '../src/stock-config.js';
import {confirmManualConfigurations, MANUAL_ACCEPTANCE_PROVENANCE} from '../src/manual-config.js';
import {promoteAcceptanceToOperatorConfirmation} from '../src/confirmation-provenance.js';
import {previewWorkspaceCopy, authorizeWorkspaceCopy} from '../src/workspace-copy.js';
import {investmentCoverage} from '../src/analytics.js';
import {applicableEipSlotsThroughProfile, partsThroughProfile} from '../src/selected-profile-config.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/manual-config-workspace-copy-acceptance-276.json');
const SOURCE = 'validation-rc1-276';
const ACCEPT = 'validation-rc1-276-pr26-accept';
const PERSONAL = 'personal-garage-pr26-accept';

const REPRESENTATIVE = {
  with_eip: 'aston-martin-victor',
  zero_eip: 'acura-nsx-gt3-evo',
  partial_eip: 'bmw-m4-gt3',
  unknown_eip: 'ferrari-f50',
  custom_stages: 'porsche-boxster-25th',
  clk: 'mercedes-benz-clk-gtr',
  c7r: 'chevrolet-corvette-c7-r',
};

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

function activeCars(state) {
  return state.cars.filter((c) => c.active && !c.raw?.locked);
}

function cov(state, policy) {
  const cat = selectCatalog(state.catalog, state.catalogViews, policy);
  return investmentCoverage(activeCars(state), cat);
}

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const localBefore = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  const src = await client.query(
    `SELECT revision::text AS revision, state FROM workspaces WHERE id=$1 FOR UPDATE`,
    [SOURCE],
  );
  if (!src.rows.length) throw new Error('validation-rc1-276 missing');
  const storedSource = src.rows[0].state;
  const sourceState = await expandDurableWorkspaceFromClient(client, storedSource);
  const baseline = {
    asec: cov(sourceState, 'asec_only').exact_installed_remaining_complete,
    merged: cov(sourceState, 'merged_strict').exact_installed_remaining_complete,
    a9: cov(sourceState, 'a9_only').exact_installed_remaining_complete,
  };

  // Isolated acceptance copy from source (overwrite accept slot)
  let acceptState = JSON.parse(JSON.stringify(sourceState));
  const stockFix = correctMislabeledStockAcceptanceProvenance(acceptState);
  acceptState = stockFix.state;

  const asec = selectCatalog(acceptState.catalog, acceptState.catalogViews, 'asec_only');
  const selections = [];

  // zero EIP
  selections.push({id: REPRESENTATIVE.zero_eip});

  // with EIP — install one applicable on top_speed if any, else zeros
  {
    const car = activeCars(acceptState).find((c) => c.raw.carId === REPRESENTATIVE.with_eip);
    const applicable = applicableEipSlotsThroughProfile(asec[REPRESENTATIVE.with_eip], car.raw.upgStar);
    const eipCounts = {};
    for (const m of ['top_speed', 'acceleration', 'handling', 'nitro']) {
      eipCounts[m] = (applicable?.[m] || 0) > 0 ? Math.min(1, applicable[m]) : 0;
    }
    selections.push({id: REPRESENTATIVE.with_eip, eipCounts});
  }

  // partial EIP
  {
    const car = activeCars(acceptState).find((c) => c.raw.carId === REPRESENTATIVE.partial_eip);
    const applicable = applicableEipSlotsThroughProfile(asec[REPRESENTATIVE.partial_eip], car.raw.upgStar);
    const eipCounts = {};
    for (const m of ['top_speed', 'acceleration', 'handling', 'nitro']) {
      const a = applicable?.[m] || 0;
      eipCounts[m] = a > 0 ? (m === 'top_speed' ? 1 : 0) : 0;
    }
    selections.push({id: REPRESENTATIVE.partial_eip, eipCounts});
  }

  // unknown EIP
  {
    const car = activeCars(acceptState).find((c) => c.raw.carId === REPRESENTATIVE.unknown_eip);
    const applicable = applicableEipSlotsThroughProfile(asec[REPRESENTATIVE.unknown_eip], car.raw.upgStar);
    const eipCounts = {};
    for (const m of ['top_speed', 'acceleration', 'handling', 'nitro']) {
      eipCounts[m] = (applicable?.[m] || 0) > 0 ? null : 0;
    }
    selections.push({id: REPRESENTATIVE.unknown_eip, eipCounts});
  }

  // custom stages (zero-eip car with reduced nitro stage)
  {
    const car = activeCars(acceptState).find((c) => c.raw.carId === REPRESENTATIVE.custom_stages);
    const ref = asec[REPRESENTATIVE.custom_stages];
    const profile = car.raw.upgStar;
    const base = partsThroughProfile(ref, profile, 'none_installed');
    base.nitro.stage = Math.max(0, (base.nitro.stage || 0) - 1);
    selections.push({id: REPRESENTATIVE.custom_stages, mode: 'custom_parts', parts: base});
  }

  // deferred CLK / C7.R
  for (const id of [REPRESENTATIVE.clk, REPRESENTATIVE.c7r]) {
    const car = activeCars(acceptState).find((c) => c.raw.carId === id);
    const applicable = applicableEipSlotsThroughProfile(asec[id], car.raw.upgStar);
    const sum = applicable ? Object.values(applicable).reduce((s, n) => s + (n || 0), 0) : 0;
    if (sum === 0) selections.push({id});
    else {
      const eipCounts = {};
      for (const m of ['top_speed', 'acceleration', 'handling', 'nitro']) eipCounts[m] = 0;
      selections.push({id, eipCounts});
    }
  }

  const manual = confirmManualConfigurations(acceptState, selections, asec, {
    provenanceKind: MANUAL_ACCEPTANCE_PROVENANCE,
  });
  acceptState = manual.state;

  // Workspace copy preview + authorize to personal accept slot
  const preview = previewWorkspaceCopy(acceptState, {
    sourceId: ACCEPT,
    destId: PERSONAL,
    destExists: false,
    allowOverwrite: true,
  });
  // Force ok for destExists path by allowing overwrite when re-running
  const preview2 = previewWorkspaceCopy(acceptState, {
    sourceId: ACCEPT,
    destId: PERSONAL,
    destExists: false,
    allowOverwrite: false,
  });
  const copy = authorizeWorkspaceCopy(acceptState, preview2.ok ? preview2 : preview, {
    authorized: true,
    destId: PERSONAL,
  });
  if (!copy.ok) throw new Error(`copy failed: ${(copy.reasons || []).join(',')}`);

  // Operator reconfirm one acceptance manual row on the personal copy
  const promoted = promoteAcceptanceToOperatorConfirmation(copy.state, [REPRESENTATIVE.zero_eip]);

  // Persist accept + personal workspaces (keep pins-only storage shape when source is pins-only).
  await client.query(
    `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)
     ON CONFLICT (id) DO UPDATE SET revision = workspaces.revision + 1, state = EXCLUDED.state`,
    [ACCEPT, JSON.stringify(projectDurableWorkspacePersistence(storedSource, acceptState))],
  );
  await client.query(
    `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)
     ON CONFLICT (id) DO UPDATE SET revision = workspaces.revision + 1, state = EXCLUDED.state`,
    [PERSONAL, JSON.stringify(projectDurableWorkspacePersistence(storedSource, promoted.state))],
  );

  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  const srcAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id=$1`, [SOURCE]);

  const acceptCov = {
    asec: cov(acceptState, 'asec_only'),
    merged: cov(acceptState, 'merged_strict'),
    a9: cov(acceptState, 'a9_only'),
  };

  const report = {
    source: SOURCE,
    source_revision: src.rows[0].revision,
    source_revision_after: srcAfter.rows[0].revision,
    source_untouched: src.rows[0].revision === srcAfter.rows[0].revision,
    local_before: localBefore.rows[0]?.revision,
    local_after: localAfter.rows[0]?.revision,
    local_untouched: localBefore.rows[0]?.revision === localAfter.rows[0]?.revision,
    baseline_exact_remaining: baseline,
    stock_provenance_corrected: stockFix.corrected.length,
    manual_confirmed: manual.confirmed,
    manual_rejected: manual.rejected,
    manual_idempotent: manual.idempotent,
    acceptance_workspace: ACCEPT,
    personal_workspace: PERSONAL,
    copy_ok: copy.ok,
    promoted_zero_eip: promoted.promoted,
    measured_exact_on_acceptance_copy: {
      asec: acceptCov.asec.exact_installed_remaining_complete,
      merged: acceptCov.merged.exact_installed_remaining_complete,
      a9: acceptCov.a9.exact_installed_remaining_complete,
      manual_configuration_confirmed: acceptCov.asec.manual_configuration_confirmed,
      acceptance_tooling: acceptCov.asec.acceptance_tooling_configuration_confirmed,
      operator: acceptCov.asec.operator_configuration_confirmed,
    },
    note: 'Invented installed configs only on isolated acceptance/personal copies. Real validation not modified by this tool.',
  };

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
