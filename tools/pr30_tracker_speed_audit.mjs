#!/usr/bin/env node
/**
 * Read-only garage-wide tracker speed remediation audit for PR #30.
 * Does not write workspaces / personal-garage.
 *
 * Usage:
 *   node tools/pr30_tracker_speed_audit.mjs --from-pg personal-garage
 *   node tools/pr30_tracker_speed_audit.mjs --state /path/to/state.json
 */
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {selectCatalog} from '../src/catalog-policy.js';
import {candidateFields, resolveTrackerDisplayedMph, referenceMphFromCatalog} from '../src/display-capture.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

function loadEnv() {
  try {
    const raw = readFileSync(new URL('../.env', import.meta.url), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const i = line.indexOf('=');
      const k = line.slice(0, i).trim();
      if (!(k in process.env)) process.env[k] = line.slice(i + 1).trim();
    }
  } catch {
    /* optional */
  }
}

async function loadState(args) {
  const stateIdx = args.indexOf('--state');
  if (stateIdx >= 0) {
    return JSON.parse(readFileSync(resolve(args[stateIdx + 1]), 'utf8'));
  }
  const fromPg = args.indexOf('--from-pg');
  const id = fromPg >= 0 ? (args[fromPg + 1] || 'personal-garage') : 'personal-garage';
  loadEnv();
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: requireGarageLedgerPort(),
    database: 'garageledger',
    user: 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  });
  const client = await pool.connect();
  try {
    const {rows} = await client.query(
      `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new Error('workspace not found: ' + id);
    const state = await expandDurableWorkspaceFromClient(client, rows[0].state);
    return {...state, __workspace_revision: rows[0].revision, __workspace_id: id};
  } finally {
    client.release();
    await pool.end();
  }
}

function classifyEndpoint(ep, role) {
  if (!ep) return 'missing';
  if (ep.ambiguous) return 'ambiguous';
  if (ep.resolved_unit === 'mph' && (ep.provenance || '').includes('mph')) return 'native_mph';
  if (ep.resolved_unit === 'km/h') return 'genuine_kmh';
  return ep.provenance || 'other';
}

async function main() {
  const args = process.argv.slice(2);
  const state = await loadState(args);
  const cars = (state.cars || []).filter((c) => c.active);
  const catalogViews = state.catalogViews || null;
  const merged = selectCatalog(state.catalog, catalogViews, 'merged_strict');
  const asec = selectCatalog(state.catalog, catalogViews, 'asec_only');

  const rows = [];
  let withCapture = 0;
  let changedFromLegacy = 0;
  const tallies = {
    displayed_native_mph: 0,
    displayed_genuine_kmh: 0,
    displayed_ambiguous: 0,
    contradictory_label: 0,
    additional_present: 0,
    additional_never_used_as_ordinary: 0,
    fully_resolved_ordinary_profile: 0,
  };

  for (const car of cars) {
    const cap = car.displayCapture;
    if (!cap?.parsed?.metrics?.top_speed) continue;
    withCapture++;
    const ref = asec[car.raw.carId] || merged[car.raw.carId];
    const refs = referenceMphFromCatalog(ref);
    const resolved = resolveTrackerDisplayedMph(cap, refs);
    const fields = candidateFields(car, {catalog: asec});
    const legacyDiv = cap.parsed.speed_unit === 'km/h'
      ? Number((cap.parsed.metrics.top_speed.displayed / 1.609344).toFixed(1))
      : Number(Number(cap.parsed.metrics.top_speed.displayed).toFixed(1));
    const changed = fields?.top_speed_mph != null && fields.top_speed_mph !== legacyDiv;
    if (changed) changedFromLegacy++;

    if (cap.parsed.metrics.top_speed.additional != null) {
      tallies.additional_present++;
      tallies.additional_never_used_as_ordinary++;
    }
    if (resolved.provenance === 'identity_mph' || resolved.provenance === 'contradictory_label_identity_mph') {
      tallies.displayed_native_mph++;
    } else if (resolved.provenance && String(resolved.provenance).startsWith('convert_once')) {
      tallies.displayed_genuine_kmh++;
    } else if (resolved.ambiguous) {
      tallies.displayed_ambiguous++;
    }
    if (resolved.reason && String(resolved.reason).includes('contradict')) {
      tallies.contradictory_label++;
    }
    const ordinaryComplete = typeof fields?.top_speed_mph === 'number'
      && typeof fields?.acceleration === 'number'
      && typeof fields?.handling === 'number'
      && typeof fields?.nitro === 'number';
    if (ordinaryComplete) tallies.fully_resolved_ordinary_profile++;

    rows.push({
      carId: car.raw.carId,
      capture_revision: cap.revision,
      car_revision: car.revision,
      displayed_label: cap.parsed.speed_unit,
      native_stock: cap.parsed.metrics.top_speed.stock,
      native_displayed: cap.parsed.metrics.top_speed.displayed,
      native_additional: cap.parsed.metrics.top_speed.additional,
      legacy_label_only_mph: legacyDiv,
      resolved_mph: fields?.top_speed_mph ?? null,
      changed_from_legacy_label_only: changed,
      provenance: resolved.provenance,
      reason: resolved.reason,
      numerical_unit: resolved.numerical_unit,
      ambiguous: resolved.ambiguous,
      catalog_stock_mph: refs.stock ?? null,
      catalog_max_mph: refs.max ?? null,
    });
  }

  function coverage(policy) {
    const catalog = selectCatalog(state.catalog, catalogViews, policy);
    const counts = {calculated: 0, tracker: 0, unavailable: 0, tracker_incomplete_speed: 0};
    for (const car of cars) {
      const r = resolveCollectionStats(car, {mode: 'Auto', catalog});
      counts[r.source] = (counts[r.source] || 0) + 1;
      if (r.source === 'tracker' && r.stats?.top_speed_mph == null) counts.tracker_incomplete_speed++;
    }
    return counts;
  }

  const report = {
    generated_at: new Date().toISOString(),
    workspace_id: state.__workspace_id || null,
    workspace_revision: state.__workspace_revision || null,
    active_cars: cars.length,
    cars_with_parsed_capture: withCapture,
    note: 'Endpoint-level outcomes for ordinary displayed top speed. Additional/modifier endpoints are counted but never used as ordinary top speed. Do not treat corroborating captures as fully resolved performance profiles unless ordinary accel/handling/nitro/speed are all numeric.',
    tallies: {
      ...tallies,
      changed_rendered_vs_legacy_label_only: changedFromLegacy,
    },
    auto_coverage: {
      merged_strict: coverage('merged_strict'),
      asec_only: coverage('asec_only'),
    },
    sample_changed: rows.filter((r) => r.changed_from_legacy_label_only).slice(0, 20),
    sample_ambiguous: rows.filter((r) => r.ambiguous).slice(0, 20),
    rows,
  };

  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0
    ? resolve(args[outIdx + 1])
    : resolve('private/hci-audit-2026-12-10/pr30-speed-remediation/report.json');
  mkdirSync(dirname(outPath), {recursive: true});
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    out: outPath,
    workspace_revision: report.workspace_revision,
    tallies: report.tallies,
    auto_coverage: report.auto_coverage,
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
