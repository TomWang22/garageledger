#!/usr/bin/env node
/**
 * Inject catalogViews {merged,asec,a9} into validation-rc1-276 without touching local.
 * Reads private normalized provider docs (gitignored). Does not rewrite cars or capture.
 *
 *   node --env-file=.env tools/inject_catalog_views_276.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  assertNotPinsOnlyConversion,
  expandDurableWorkspaceFromClient,
  stripEphemeralExpandFields,
} from '../server/expand-durable-workspace.mjs';
import {buildCatalogViews} from '../src/catalog-policy.js';
import {investmentCoverage} from '../src/analytics.js';
import {measureBatchEligibility} from '../src/catalog-policy.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'validation-rc1-276';
const ASEC = path.join(ROOT, 'private/asec-cohort-normalized.json');
const A9 = path.join(ROOT, 'private/a9-details-normalized.json');
const OUT = path.join(ROOT, 'private/validation-rc1/source-policy-eligibility-276.json');

const FOCUS = [
  'ferrari-12-cilindri',
  'lamborghini-aventador-svj-roadster',
  'mercedes-benz-clk-gtr',
  'mosler-super-gt',
];

function load(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

const asecDoc = load(ASEC);
const a9Doc = load(A9);
const views = buildCatalogViews(asecDoc, a9Doc);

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
  assertNotPinsOnlyConversion(stored, 'inject_catalog_views_276');
  let state = await expandDurableWorkspaceFromClient(client, stored);
  // Keep state.catalog as the already-persisted strict merge; attach views for calculation policy.
  state.catalogViews = {
    merged: state.catalog,
    asec: views.asec,
    a9: views.a9,
  };
  state.meta = {
    ...(state.meta || {}),
    catalog_views_injected_at: new Date().toISOString(),
    catalog_policy_default: 'merged_strict',
  };
  state = stripEphemeralExpandFields(state, stored);
  await client.query(
    `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
    [OWNER, JSON.stringify(state)],
  );
  const after = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id=$1`, [OWNER]);
  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  await client.query('COMMIT');

  const cars = (state.cars || []).filter((c) => c.active && c.raw?.locked === false);
  const report = {
    workspace: OWNER,
    validation_revision_before: cur.rows[0].revision,
    validation_revision_after: after.rows[0].revision,
    local_revision_before: localBefore.rows[0]?.revision ?? null,
    local_revision_after: localAfter.rows[0]?.revision ?? null,
    local_untouched: localBefore.rows[0]?.revision === localAfter.rows[0]?.revision,
    investment: {
      merged: investmentCoverage(cars, state.catalog),
      asec: investmentCoverage(cars, views.asec),
      a9: investmentCoverage(cars, views.a9),
    },
    batch_eligibility: {
      merged_strict: measureBatchEligibility(cars, state.catalog),
      asec_only: measureBatchEligibility(cars, views.asec),
      a9_only: measureBatchEligibility(cars, views.a9),
    },
    focus_cars: Object.fromEntries(FOCUS.map((id) => {
      const car = cars.find((c) => c.raw.carId === id);
      const row = (cat) => {
        const plan = measureBatchEligibility(car ? [car] : [], cat).rows[0];
        return {
          reason: plan?.reason ?? null,
          provider: cat[id]?.provider ?? null,
          calculation_blocked: !!cat[id]?.raw?.calculation_blocked,
          release_id: cat[id]?.release_id ?? null,
        };
      };
      return [id, {
        merged: row(state.catalog),
        asec: row(views.asec),
        a9: row(views.a9),
      }];
    })),
  };
  // Strip bulky rows arrays from eligibility for the private report
  for (const key of Object.keys(report.batch_eligibility)) {
    const {rows, ...rest} = report.batch_eligibility[key];
    report.batch_eligibility[key] = rest;
  }
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    validation_revision: after.rows[0].revision,
    local_untouched: report.local_untouched,
    eligibility: {
      merged: report.batch_eligibility.merged_strict.eligible,
      asec: report.batch_eligibility.asec_only.eligible,
      a9: report.batch_eligibility.a9_only.eligible,
    },
    investment_reference: {
      merged: report.investment.merged.reference_schedule_complete,
      asec: report.investment.asec.reference_schedule_complete,
      a9: report.investment.a9.reference_schedule_complete,
    },
    out: OUT,
  }, null, 2));
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
