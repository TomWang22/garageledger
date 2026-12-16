#!/usr/bin/env node
/**
 * Read-only Standard provider-guidance + extended-metric coverage matrix.
 * PG 5556 only. Never writes WC/PG.
 *
 *   GL_DB_PASSWORD=… GL_DB_PORT=5556 node scripts/standard-guidance-coverage-audit.mjs
 */
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {performanceGuidance, resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {clearSavedBuildResolutionCache, evoActiveOnCar} from '../src/saved-build-resolution.js';

const DB_PORT = Number(process.env.GL_DB_PORT || 5556);
const password = process.env.GL_DB_PASSWORD;
const API = process.env.GL_AUDIT_API || 'http://127.0.0.1:8791';
const OUT = process.env.GL_AUDIT_OUT || 'tmp/standard-guidance-coverage';
const OWNER = process.env.GL_AUDIT_OWNER_KEY || 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';

const METRICS = [
  'ground_top_speed', 'maximum_air_speed', 'corrected_real_air',
  'nitro_mode_nitro', 'nitro_mode_explosive', 'nitro_mode_perfect', 'nitro_mode_shock',
  'ground_acceleration', 'air_acceleration', 'handling', 'steering', 'nitro_basic', 'rank',
];

if (DB_PORT !== 5556) throw new Error('Audit requires GL_DB_PORT=5556');
if (!password) throw new Error('GL_DB_PASSWORD required');

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

async function warmEvoIndex(cars) {
  const index = {};
  for (const car of cars) {
    const id = car.raw?.carId;
    if (!id || index[id]) continue;
    try {
      const res = await fetch(`${API}/catalog/evo-reference/${encodeURIComponent(id)}`);
      if (!res.ok) continue;
      const body = await res.json();
      if (body?.status === 'ok' && body.row) index[id] = body.row;
    } catch { /* skip */ }
  }
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  return Object.keys(index).length;
}

function snapshotMetric(snap, key) {
  if (key === 'ground_top_speed') {
    const m = snap.metrics?.groundTopSpeed;
    return {availability: m?.availability || 'unavailable', value: finite(m?.valueMph) ? m.valueMph : null};
  }
  if (key === 'maximum_air_speed' || key === 'corrected_real_air') {
    const m = key === 'maximum_air_speed' ? snap.metrics?.maximumAirSpeed : snap.metrics?.correctedRealAir;
    return {availability: m?.availability || 'unavailable', value: finite(m?.valueMph) ? m.valueMph : null};
  }
  if (key.startsWith('nitro_mode_')) {
    const mode = key.slice('nitro_mode_'.length);
    const row = (snap.metrics?.nitroModes || []).find((r) => r.mode === mode);
    return {availability: row?.availability || 'unavailable', value: finite(row?.absoluteMph) ? row.absoluteMph : null};
  }
  const dynKey = {
    ground_acceleration: 'acceleration_ground',
    air_acceleration: 'acceleration_air',
    handling: 'handling',
    steering: 'handling_steer',
    nitro_basic: 'nitro_basic',
    rank: 'rank',
  }[key];
  const row = (snap.metrics?.dynamics || []).find((r) => r.key === dynKey);
  return {availability: row?.availability || 'unavailable', value: row?.value ?? null};
}

async function main() {
  const pool = new pg.Pool({
    host: '127.0.0.1', port: DB_PORT, database: 'garageledger',
    user: 'garageledger', password,
  });
  try {
    await pool.query('BEGIN READ ONLY');
    const client = await pool.connect();
    let state;
    let revision;
    try {
      const {rows} = await client.query(`SELECT id, revision, state FROM workspaces WHERE id = $1`, [OWNER]);
      if (!rows.length) throw new Error(`Workspace not found: ${OWNER}`);
      revision = rows[0].revision;
      state = await expandDurableWorkspaceFromClient(client, rows[0].state);
    } finally {
      client.release();
    }
    const cars = (state.cars || []).filter((c) => c?.active !== false && c?.raw?.locked !== true);
    const catalog = state.catalog || {};
    const catalogViews = state.catalogViews || null;
    const evoRows = await warmEvoIndex(cars);
    console.error(`unlocked=${cars.length} evo_index=${evoRows} revision=${revision}`);

    const snapshotCounts = Object.fromEntries(METRICS.map((m) => [m, {
      calculated: 0, estimated: 0, imported: 0, manual: 0, reference_only: 0, unavailable: 0,
    }]));
    const matrix = Object.fromEntries(METRICS.map((m) => [m, {
      asec_enabled: 0, a9garage_enabled: 0, both_enabled: 0, neither: 0,
    }]));

    for (const car of cars) {
      const snap = resolvePerformanceSnapshot(car, catalog, {
        surface: 'collection', estimateEnabled: false, workspaceEndpointPref: null,
      });
      const guidance = performanceGuidance(car, catalog, {catalogViews});
      for (const key of METRICS) {
        const m = snapshotMetric(snap, key);
        const bucket = snapshotCounts[key][m.availability] != null ? m.availability : 'unavailable';
        snapshotCounts[key][bucket] += 1;
        const asec = finite(guidance.asec?.values?.[key]);
        const a9 = finite(guidance.a9garage?.values?.[key]);
        if (asec) matrix[key].asec_enabled += 1;
        if (a9) matrix[key].a9garage_enabled += 1;
        if (asec && a9) matrix[key].both_enabled += 1;
        if (!asec && !a9) matrix[key].neither += 1;
      }
    }

    // Package kind via guidance referencePackage on gold-max/stock
    const kinds = {stock: 0, 'gold-max': 0, partial_or_evo_without_primary_pkg: 0, evo_active: 0};
    for (const car of cars) {
      if (evoActiveOnCar(car)) {
        kinds.evo_active += 1;
        continue;
      }
      const g = performanceGuidance(car, catalog, {catalogViews});
      const pkg = g.asec?.referencePackage || g.a9garage?.referencePackage;
      if (pkg === 'stock' || pkg === 'gold-max') kinds[pkg] += 1;
      else kinds.partial_or_evo_without_primary_pkg += 1;
    }

    await mkdir(OUT, {recursive: true});
    const payload = {
      audited_at: new Date().toISOString(),
      unlocked: cars.length,
      revision,
      evo_index_rows: evoRows,
      package_kinds: kinds,
      snapshot_availability: snapshotCounts,
      provider_guidance_enabled: matrix,
      notes: {
        standard_primary: 'ASEC/A9Garage stock or gold-max catalogViews stats — no EVO eligibility required',
        standard_extended: 'Air/nitro-mode leaves are not present in retained Standard catalogs; only the 17-vehicle EVO reference set carries those fields',
        missing_dataset: 'Full-garage Standard topSpeed.air / nitro-mode / correctedRealAir provider leaves (ASEC + A9Garage) for non-EVO vehicles',
      },
    };
    await writeFile(join(OUT, 'guidance-coverage.json'), JSON.stringify(payload, null, 2));
    const lines = ['metric,asec_enabled,a9garage_enabled,both_enabled,neither,snapshot_calculated,snapshot_unavailable'];
    for (const key of METRICS) {
      lines.push([
        key,
        matrix[key].asec_enabled,
        matrix[key].a9garage_enabled,
        matrix[key].both_enabled,
        matrix[key].neither,
        snapshotCounts[key].calculated,
        snapshotCounts[key].unavailable,
      ].join(','));
    }
    await writeFile(join(OUT, 'guidance-coverage.csv'), `${lines.join('\n')}\n`);
    console.log(JSON.stringify({unlocked: cars.length, out: OUT, kinds, sample: matrix.ground_top_speed}, null, 2));
    await pool.query('ROLLBACK');
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
