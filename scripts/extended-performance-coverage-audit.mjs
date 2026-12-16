#!/usr/bin/env node
/**
 * Read-only extended-performance coverage audit for unlocked personal cars.
 * Loads workspace JSON from PG 5556; never writes WC/PG; never prints secrets.
 *
 * Usage:
 *   GL_DB_PASSWORD=… GL_DB_PORT=5556 node scripts/extended-performance-coverage-audit.mjs
 * Optional: GL_AUDIT_OWNER_KEY, GL_AUDIT_API=http://127.0.0.1:8791, GL_AUDIT_OUT=tmp/...
 */
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {clearSavedBuildResolutionCache, evoActiveOnCar} from '../src/saved-build-resolution.js';

const DB_PORT = Number(process.env.GL_DB_PORT || 5556);
const password = process.env.GL_DB_PASSWORD;
const API = process.env.GL_AUDIT_API || 'http://127.0.0.1:8791';
const OUT = process.env.GL_AUDIT_OUT || 'tmp/extended-perf-coverage';
const OWNER = process.env.GL_AUDIT_OWNER_KEY || 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const ENDPOINT_PREF_RAW = process.env.GL_AUDIT_ENDPOINT_PREF || '';
const ENDPOINT_PREF = ENDPOINT_PREF_RAW === 'asec' || ENDPOINT_PREF_RAW === 'a9garage'
  ? ENDPOINT_PREF_RAW
  : null;

const DYN = [
  'ground_acceleration', 'air_acceleration', 'handling', 'steering',
  'nitro_basic', 'nitro_speed_gain', 'weight', 'archetype', 'rank',
];

/** Snapshot dynamics keys for audit metric labels. */
const DYN_SNAPSHOT_KEY = Object.freeze({
  ground_acceleration: 'acceleration_ground',
  air_acceleration: 'acceleration_air',
  handling: 'handling',
  steering: 'handling_steer',
  nitro_basic: 'nitro_basic',
  nitro_speed_gain: 'nitro_speed_gain',
  weight: 'weight',
  archetype: 'archetype',
  rank: 'rank',
});

if (DB_PORT !== 5556) throw new Error('Audit requires GL_DB_PORT=5556');
if (!password) throw new Error('GL_DB_PASSWORD required');

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function nitroAvail(snapshot, mode) {
  const row = (snapshot?.metrics?.nitroModes || []).find((r) => r.mode === mode);
  if (!row) return {availability: 'unavailable', value: null};
  const calculated = row.availability === 'calculated' && finite(row.absoluteMph);
  return {
    availability: row.availability || 'unavailable',
    value: calculated ? row.absoluteMph : (row.availability === 'reference_only' ? null : (finite(row.absoluteMph) ? row.absoluteMph : null)),
    boost: calculated && finite(row.boostOverGroundMph) ? row.boostOverGroundMph : null,
  };
}

function speedAvail(metric) {
  if (!metric) return {availability: 'unavailable', value: null};
  const calculated = metric.availability === 'calculated' && finite(metric.valueMph);
  return {
    availability: metric.availability || 'unavailable',
    value: calculated ? metric.valueMph : null,
    referenceOnly: metric.availability === 'reference_only',
  };
}

function classifyGap(metricKey, availability, car, provider) {
  if (availability === 'calculated' || availability === 'manual' || availability === 'imported' || availability === 'estimated') {
    return null;
  }
  if (availability === 'reference_only') return '3_or_reference_only';
  if (evoActiveOnCar(car) && provider === 'a9garage' && /nitro|corrected_real|air/.test(metricKey)) {
    return '6_unresolved_a9_semantics';
  }
  if (!evoActiveOnCar(car) && /air|nitro_mode|corrected/.test(metricKey)) {
    return '5_or_standard_needs_endpoint_eval';
  }
  return '5_missing_or_unavailable';
}

async function loadWorkspace(pool) {
  const client = await pool.connect();
  try {
    const {rows} = await client.query(
      `SELECT id, revision, state FROM workspaces WHERE id = $1`,
      [OWNER],
    );
    if (!rows.length) throw new Error(`Workspace not found: ${OWNER}`);
    const state = await expandDurableWorkspaceFromClient(client, rows[0].state);
    return {...rows[0], state};
  } finally {
    client.release();
  }
}

/**
 * Warm EVO reference rows for every unlocked car that has a catalog row.
 * When a workspace endpoint preference is set, Standard gold-max cars need the
 * same rows as EVO-active cars — prefer does not silently switch providers.
 */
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
    } catch {
      /* skip */
    }
  }
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  return Object.keys(index).length;
}

function unlockedCars(state) {
  return (state.cars || []).filter((c) => c?.active !== false && c?.raw?.locked !== true);
}

async function main() {
  const pool = new pg.Pool({
    host: '127.0.0.1', port: DB_PORT, database: 'garageledger',
    user: 'garageledger', password,
  });
  try {
    const ws = await loadWorkspace(pool);
    const state = ws.state;
    const cars = unlockedCars(state);
    const catalog = state.catalog || {};
    console.error(`workspace=${ws.id} revision=${ws.revision} unlocked=${cars.length}`);
    console.error(`workspaceEndpointPref=${ENDPOINT_PREF ?? 'null'}`);
    const evoRows = await warmEvoIndex(cars);
    console.error(`evo_index_rows=${evoRows}`);

    const perVehicle = [];
    const aggregates = {};
    const bump = (metric, availability, klass, provider, config) => {
      const key = metric;
      if (!aggregates[key]) aggregates[key] = {calculated: 0, reference_only: 0, unavailable: 0, manual: 0, imported: 0, estimated: 0, byClass: {}, byProvider: {}, byConfig: {}};
      const bucket = availability === 'calculated' ? 'calculated'
        : availability === 'reference_only' ? 'reference_only'
          : availability === 'manual' ? 'manual'
            : availability === 'imported' ? 'imported'
              : availability === 'estimated' ? 'estimated'
                : 'unavailable';
      aggregates[key][bucket] += 1;
      aggregates[key].byClass[klass || '?'] = (aggregates[key].byClass[klass || '?'] || 0) + 1;
      aggregates[key].byProvider[provider || 'none'] = (aggregates[key].byProvider[provider || 'none'] || 0) + 1;
      aggregates[key].byConfig[config] = (aggregates[key].byConfig[config] || 0) + 1;
    };

    for (const car of cars) {
      const snap = resolvePerformanceSnapshot(car, catalog, {
        surface: 'collection',
        estimateEnabled: false,
        workspaceEndpointPref: ENDPOINT_PREF,
      });
      const config = snap.configuration || (evoActiveOnCar(car) ? 'evo' : 'standard');
      const provider = snap.provider || null;
      const klass = car.class || car.raw?.class || '?';
      const row = {
        car_id: car.raw?.carId,
        name: car.raw?.car,
        class: klass,
        configuration: config,
        provider,
        reference_package: snap.referencePackage || null,
        encoding: snap.encoding || null,
        metrics: {},
        gap_classes: {},
      };
      const g = speedAvail(snap.metrics?.groundTopSpeed);
      row.metrics.ground_top_speed = g;
      bump('ground_top_speed', g.availability, klass, provider, config);
      row.gap_classes.ground_top_speed = classifyGap('ground_top_speed', g.availability, car, provider);

      const airAvail = snap.metrics?.maximumAirSpeed?.availability || 'unavailable';
      const air = speedAvail(snap.metrics?.maximumAirSpeed);
      row.metrics.maximum_air_speed = {availability: airAvail, value: air.value};
      bump('maximum_air_speed', airAvail, klass, provider, config);
      row.gap_classes.maximum_air_speed = classifyGap('maximum_air_speed', airAvail, car, provider);

      const real = speedAvail(snap.metrics?.correctedRealAir);
      row.metrics.corrected_real_air = {
        availability: snap.metrics?.correctedRealAir?.availability || 'unavailable',
        value: finite(real.value) ? real.value : null,
      };
      bump('corrected_real_air', snap.metrics?.correctedRealAir?.availability || 'unavailable', klass, provider, config);
      row.gap_classes.corrected_real_air = classifyGap('corrected_real_air', snap.metrics?.correctedRealAir?.availability, car, provider);

      for (const mode of ['nitro', 'explosive', 'perfect', 'shock']) {
        const n = nitroAvail(snap, mode);
        const slug = mode === 'nitro' ? 'nitro_normal' : mode === 'explosive' ? 'nitro_triple_tap' : mode === 'perfect' ? 'nitro_perfect' : 'nitro_shockwave';
        row.metrics[slug] = n;
        bump(slug, n.availability, klass, provider, config);
        row.gap_classes[slug] = classifyGap(slug, n.availability, car, provider);
      }

      for (const key of DYN) {
        const snapKey = DYN_SNAPSHOT_KEY[key] || key;
        const dynRow = (snap.metrics?.dynamics || []).find((r) => r.key === snapKey);
        const availability = dynRow?.availability || 'unavailable';
        const value = ['calculated', 'manual', 'imported', 'estimated'].includes(availability) && dynRow?.value != null
          ? dynRow.value
          : null;
        row.metrics[key] = {availability, value};
        bump(key, availability, klass, provider, config);
        row.gap_classes[key] = classifyGap(key, availability, car, provider);
      }

      perVehicle.push(row);
    }

    await mkdir(OUT, {recursive: true});
    await writeFile(join(OUT, 'coverage-vehicles.json'), JSON.stringify({
      audited_at: new Date().toISOString(),
      workspace_id_suffix: OWNER.slice(-12),
      revision: ws.revision,
      unlocked: cars.length,
      workspace_endpoint_pref: ENDPOINT_PREF,
      evo_index_rows: evoRows,
      vehicles: perVehicle,
    }, null, 2));
    await writeFile(join(OUT, 'coverage-aggregates.json'), JSON.stringify({
      audited_at: new Date().toISOString(),
      unlocked: cars.length,
      workspace_endpoint_pref: ENDPOINT_PREF,
      evo_index_rows: evoRows,
      metrics: aggregates,
    }, null, 2));

    // Compact summary CSV
    const lines = ['metric,calculated,reference_only,manual,imported,estimated,unavailable'];
    for (const [metric, counts] of Object.entries(aggregates)) {
      lines.push([
        metric, counts.calculated, counts.reference_only, counts.manual,
        counts.imported, counts.estimated, counts.unavailable,
      ].join(','));
    }
    await writeFile(join(OUT, 'coverage-summary.csv'), `${lines.join('\n')}\n`);
    console.log(JSON.stringify({unlocked: cars.length, out: OUT, metrics: Object.keys(aggregates).length}, null, 2));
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
