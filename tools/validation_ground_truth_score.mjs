#!/usr/bin/env node
/**
 * Incremental ground-truth scorer for RC1 validation campaign.
 * Reads private/validation-rc1/ground-truth/ and garage-validation-vehicles.csv/json.
 * Does not re-run provider acquisition.
 *
 * Ground-truth JSON shape (preferred):
 * {
 *   "car_id": "lotus-e-r9",
 *   "observation_date": "2026-12-09",
 *   "game_version": "…",
 *   "source_type": "in_game_screenshot_or_manual",
 *   "owned_stars": 6,
 *   "installed_upgrade_stars": 0,
 *   "current_rank": 1234,
 *   "top_speed_mph": 200.5,
 *   "acceleration": 80.1,
 *   "handling": 70.2,
 *   "nitro": 60.3,
 *   "evo": false,
 *   "overclock": false,
 *   "notes": ""
 * }
 *
 * CSV rows matching ground-truth-template.csv are also accepted if named *.csv
 * under ground-truth/ (excluding the template itself).
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1');
const GT_DIR = path.join(OUT, 'ground-truth');
const VEHICLES = path.join(OUT, 'garage-validation-vehicles.json');
const SUMMARY = path.join(OUT, 'garage-validation-summary.json');

const COMPARE = [
  ['current_rank', 'calculated_rank', 'manual_rank_imported'],
  ['top_speed_mph', 'calculated_top_speed_mph', null],
  ['acceleration', 'calculated_acceleration', null],
  ['handling', 'calculated_handling', null],
  ['nitro', 'calculated_nitro', null],
];

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!lines.length) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).filter(Boolean).map((line) => {
    const cols = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (q && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (ch === ',' && !q) {
        cols.push(cur);
        cur = '';
      } else cur += ch;
    }
    cols.push(cur);
    const row = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? '';
    });
    return row;
  });
}

function num(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function loadObservations() {
  const out = [];
  if (!fs.existsSync(GT_DIR)) return out;
  for (const name of fs.readdirSync(GT_DIR)) {
    if (name.startsWith('.')) continue;
    const full = path.join(GT_DIR, name);
    if (name.endsWith('.json')) {
      const doc = readJson(full);
      if (doc.car_id || doc.carId) {
        out.push({
          ...doc,
          car_id: doc.car_id || doc.carId,
          _file: name,
          _kind: 'json',
        });
      }
    } else if (name.endsWith('.csv') && name !== 'ground-truth-template.csv') {
      for (const row of parseCsv(fs.readFileSync(full, 'utf8'))) {
        if (!row.car_id) continue;
        if (!row.current_rank && !row.top_speed_mph && !row.acceleration) continue;
        out.push({...row, _file: name, _kind: 'csv'});
      }
    }
  }
  return out;
}

function exactMatch(obs, calc, attr) {
  if (obs == null || calc == null) return null;
  if (attr === 'current_rank' || attr === 'rank') return Math.round(obs) === Math.round(calc);
  // displayed precision: compare to 2 decimal places for floats
  return Math.abs(Number(obs) - Number(calc)) < 0.005 || Number(obs).toFixed(2) === Number(calc).toFixed(2);
}

function main() {
  if (!fs.existsSync(VEHICLES)) {
    console.error('Run tools/validation_campaign_rc1.mjs first');
    process.exit(1);
  }
  const vehicles = readJson(VEHICLES);
  const byId = new Map(vehicles.map((v) => [v.car_id, v]));
  const observations = loadObservations();

  const rows = [];
  let compared = 0;
  let exact = 0;
  let fullyMatching = 0;

  for (const obs of observations) {
    if (obs.source_type && /tracker/i.test(obs.source_type)) {
      rows.push({
        car_id: obs.car_id,
        status: 'rejected_tracker_as_ground_truth',
        compared_fields: 0,
        exact_matches: 0,
        abs_errors: '',
        notes: 'Tracker-displayed values are not independent in-game observations',
      });
      continue;
    }
    const v = byId.get(obs.car_id);
    if (!v) {
      rows.push({
        car_id: obs.car_id,
        status: 'unknown_car_id',
        compared_fields: 0,
        exact_matches: 0,
        abs_errors: '',
        notes: obs._file,
      });
      continue;
    }

    const errors = [];
    let rowCompared = 0;
    let rowExact = 0;
    for (const [obsKey, calcKey, manualKey] of COMPARE) {
      const ov = num(obs[obsKey]);
      let cv = num(v[calcKey]);
      // For rank: compare against imported manual rank when performance-only
      if (obsKey === 'current_rank' && v.performance_only && manualKey) {
        cv = num(v[manualKey]);
      }
      if (ov == null) continue;
      if (cv == null) {
        errors.push(`${obsKey}:obs_present_calc_missing`);
        continue;
      }
      rowCompared++;
      compared++;
      const match = exactMatch(ov, cv, obsKey);
      if (match) {
        rowExact++;
        exact++;
      } else {
        errors.push(`${obsKey}:obs=${ov};ref=${cv};abs=${Math.abs(ov - cv)}`);
      }
    }

    const full = rowCompared > 0 && rowExact === rowCompared && errors.length === 0;
    if (full) fullyMatching++;
    rows.push({
      car_id: obs.car_id,
      status: rowCompared === 0 ? 'observation_incomplete' : (full ? 'full_match' : 'partial_or_mismatch'),
      compared_fields: rowCompared,
      exact_matches: rowExact,
      abs_errors: errors.join('|'),
      notes: obs._file || '',
    });
  }

  if (!rows.length) {
    rows.push({
      car_id: '',
      status: 'empty_corpus',
      compared_fields: 0,
      exact_matches: 0,
      abs_errors: '',
      notes: 'No independent in-game observations yet',
    });
  }

  const headers = ['car_id', 'status', 'compared_fields', 'exact_matches', 'abs_errors', 'notes'];
  const csv = [headers.join(',')].concat(rows.map((r) => headers.map((h) => {
    const s = r[h] == null ? '' : String(r[h]);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(','))).join('\n');
  fs.writeFileSync(path.join(OUT, 'ground-truth-validation.csv'), `${csv}\n`);

  if (fs.existsSync(SUMMARY)) {
    const summary = readJson(SUMMARY);
    summary.denominators.independently_observed_in_game_vehicles = observations.filter((o) => !/tracker/i.test(o.source_type || '')).length;
    summary.denominators.compared_numeric_fields = compared;
    summary.denominators.exact_field_matches = exact;
    summary.denominators.fully_matching_vehicles = fullyMatching;
    summary.ground_truth_scored_at = new Date().toISOString();
    fs.writeFileSync(SUMMARY, JSON.stringify(summary, null, 2));
  }

  console.log(JSON.stringify({
    ok: true,
    observations: observations.length,
    independently_observed: observations.filter((o) => !/tracker/i.test(o.source_type || '')).length,
    compared_numeric_fields: compared,
    exact_field_matches: exact,
    fully_matching_vehicles: fullyMatching,
  }, null, 2));
}

main();
