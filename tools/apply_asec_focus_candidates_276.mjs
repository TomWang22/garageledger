#!/usr/bin/env node
/**
 * Apply ASEC-only calculation candidates for the four merge-blocked focus cars.
 * Writes quickCandidate only — never parts, current observations, or local workspace.
 *
 *   node --env-file=.env tools/apply_asec_focus_candidates_276.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  expandDurableWorkspaceFromClient,
  projectDurableWorkspacePersistence,
} from '../server/expand-durable-workspace.mjs';
import {planBatch, applyBatch} from '../src/batch-config.js';
import {investmentCoverage} from '../src/analytics.js';
import {selectCatalog, measureBatchEligibility} from '../src/catalog-policy.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/asec-focus-apply-276.json');
const OWNER = 'validation-rc1-276';
const FOCUS = [
  'ferrari-12-cilindri',
  'lamborghini-aventador-svj-roadster',
  'mercedes-benz-clk-gtr',
  'mosler-super-gt',
];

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
  if (!cur.rows.length) throw new Error('validation workspace missing');
  const stored = cur.rows[0].state;
  let state = await expandDurableWorkspaceFromClient(client, stored);
  const asec = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  const merged = selectCatalog(state.catalog, state.catalogViews, 'merged_strict');
  const cars = state.cars.filter((c) => c.active && c.raw?.locked === false);

  const asecElig = measureBatchEligibility(cars, asec);
  const mergedElig = measureBatchEligibility(cars, merged);
  const plan = planBatch(cars, asec);

  const focus = FOCUS.map((id) => {
    const car = cars.find((c) => c.raw.carId === id);
    const row = plan.find((p) => p.id === id);
    const had = !!car?.quickCandidate;
    const sameRev = had && car.quickCandidate.revision === car.revision;
    const alreadyAsec = sameRev && car.quickCandidate.calculation_policy_provider === 'asec';
    return {
      id,
      reason: row?.reason ?? null,
      had_quick_candidate: had,
      already_asec_same_revision: alreadyAsec,
      apply: !!(row && !row.reason && !alreadyAsec),
      performanceOnly: !!row?.performanceOnly,
      provider: asec[id]?.provider ?? null,
      release_id: asec[id]?.release_id ?? null,
    };
  });

  const toApply = focus.filter((f) => f.apply).map((f) => f.id);
  let next = state;
  if (toApply.length) {
    next = applyBatch(state, toApply, {catalog: asec});
    next.meta = {
      ...(next.meta || {}),
      asec_focus_apply_at: new Date().toISOString(),
      asec_focus_applied_ids: toApply,
      note: 'ASEC-only calculation candidates for merge-blocked cars. Not verified in-game; parts unchanged.',
    };
    next = projectDurableWorkspacePersistence(stored, next);
    await client.query(
      `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
      [OWNER, JSON.stringify(next)],
    );
  }

  const after = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id=$1`, [OWNER]);
  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  await client.query('COMMIT');

  const carsAfter = next.cars.filter((c) => c.active && c.raw?.locked === false);
  const applied = toApply.map((id) => {
    const c = carsAfter.find((x) => x.raw.carId === id);
    return {
      id,
      quickCandidate: !!c?.quickCandidate,
      provider: c?.quickCandidate?.calculation_policy_provider ?? null,
      release: c?.quickCandidate?.calculation_policy_release ?? c?.quickCandidate?.release ?? null,
      revision: c?.revision ?? null,
      has_current: !!c?.current,
      parts_empty: !Object.keys(c?.parts || {}).length,
    };
  });

  const report = {
    validation_revision_before: cur.rows[0].revision,
    validation_revision_after: after.rows[0].revision,
    local_revision_before: localBefore.rows[0]?.revision ?? null,
    local_revision_after: localAfter.rows[0]?.revision ?? null,
    local_untouched: localBefore.rows[0]?.revision === localAfter.rows[0]?.revision,
    eligibility: {
      merged_strict: mergedElig.eligible,
      asec_only: asecElig.eligible,
      asec_reasons: asecElig.reasons,
    },
    investment_asec: investmentCoverage(carsAfter, asec),
    investment_merged: investmentCoverage(carsAfter, merged),
    focus,
    applied_ids: toApply,
    applied,
    quick_candidates_total: carsAfter.filter((c) => c.quickCandidate).length,
  };
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    applied: toApply,
    applied_count: toApply.length,
    eligibility: report.eligibility,
    investment_asec_reference: report.investment_asec.reference_schedule_complete,
    investment_asec_exact: report.investment_asec.exact_installed_remaining_complete,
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
