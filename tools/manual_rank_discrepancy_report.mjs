#!/usr/bin/env node
/**
 * Private manual-rank discrepancy report for performance-only / manual-rank cases.
 *
 *   node tools/manual_rank_discrepancy_report.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1');

function loadCatalog() {
  const docs = [
    JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8')),
  ];
  const rows = docs.flatMap((d) => (d.cars || []).map((c) => ({
    ...c,
    raw: c,
    provider: d.provider,
    version: d.version,
    release_id: `${d.provider}:${d.version}`,
    source_url: d.source_url,
  })));
  return Object.fromEntries(mergeReferences(rows).map((r) => [r.car_id, r]));
}

function csvEscape(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function main() {
  const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
  const state = ingest(empty(), garage);
  const catalog = loadCatalog();
  const unlocked = state.cars.filter((c) => c.active);
  const plans = planBatch(unlocked, catalog);
  const byId = new Map(plans.map((p) => [p.id, p]));

  const rows = [];
  for (const car of unlocked) {
    if (car.raw.manualRank == null) continue;
    const id = car.raw.carId;
    const ref = catalog[id] || null;
    const plan = byId.get(id);
    const profile = car.raw.upgStar;
    const selected = ref?.raw?.star_profiles?.[profile] || ref?.star_profiles?.[profile] || null;
    const result = plan?.result || preview(car, ref, profile, {});
    const refRank = result?.rankReview?.calculatedRank ?? result?.stats?.rank ?? null;
    const manual = car.raw.manualRank;
    const abs = (refRank != null && manual != null) ? Math.abs(manual - refRank) : null;
    const rel = (refRank != null && manual != null && refRank !== 0) ? abs / Math.abs(refRank) : null;
    const epic = selected?.epic || null;
    const eipSlots = epic
      ? Object.entries(epic).map(([k, v]) => `${k}:${v}`).join('|')
      : '';
    const assumptions = [];
    if (plan?.performanceOnly) assumptions.push('performance_only_candidate');
    if (car.raw.noEip) assumptions.push('noEip_flag');
    if (car.raw.evo) assumptions.push('evo');
    if (car.raw.oc) assumptions.push('oc');
    assumptions.push('eip_effects_unvalidated');
    assumptions.push('do_not_infer_installed_parts_from_rank_alone');
    if (profile > 0 && selected?.stage != null) assumptions.push(`stage_req=${selected.stage}`);

    rows.push({
      car_id: id,
      name: car.raw.car,
      owned_stars: car.raw.star,
      upgrade_profile: profile,
      imported_manual_rank: manual,
      reference_rank: refRank,
      absolute_rank_residual: abs,
      relative_rank_residual: rel == null ? '' : Number(rel.toFixed(6)),
      known_eip_slot_counts: eipSlots,
      eip_effects_validated: false,
      evo: !!car.raw.evo,
      oc: !!car.raw.oc,
      no_eip: !!car.raw.noEip,
      performance_only: !!plan?.performanceOnly,
      batch_reason: plan?.reason || '',
      performance_candidate_top_speed_mph: result?.stats?.top_speed_mph ?? null,
      performance_candidate_acceleration: result?.stats?.acceleration ?? null,
      performance_candidate_handling: result?.stats?.handling ?? null,
      performance_candidate_nitro: result?.stats?.nitro ?? null,
      part_stage: selected?.stage ?? null,
      part_common: selected?.common ? JSON.stringify(selected.common) : '',
      part_rare: selected?.rare ? JSON.stringify(selected.rare) : '',
      part_epic: selected?.epic ? JSON.stringify(selected.epic) : '',
      configuration_assumptions: assumptions.join('|'),
      review_requirements: [
        abs != null && abs >= 200 ? 'large_rank_discrepancy' : null,
        plan?.performanceOnly ? 'confirm_manual_rank_vs_game' : 'manual_rank_blocked_or_incomplete',
        'independent_in_game_observation',
        car.raw.evo || car.raw.oc ? 'modifier_configuration' : null,
      ].filter(Boolean).join('|'),
      not_verified_current_performance: true,
    });
  }

  rows.sort((a, b) => (b.absolute_rank_residual ?? -1) - (a.absolute_rank_residual ?? -1));

  const headers = Object.keys(rows[0] || {car_id: ''});
  const csv = [headers.join(',')].concat(rows.map((r) => headers.map((h) => csvEscape(r[h])).join(','))).join('\n');
  fs.mkdirSync(OUT, {recursive: true});
  fs.writeFileSync(path.join(OUT, 'manual-rank-discrepancies.csv'), `${csv}\n`);
  fs.writeFileSync(path.join(OUT, 'manual-rank-discrepancies.json'), JSON.stringify({
    generated_at: new Date().toISOString(),
    count: rows.length,
    performance_only: rows.filter((r) => r.performance_only).length,
    note: 'Performance-only candidates are not independently verified current performance. Rank residuals do not identify installed parts.',
    rows,
  }, null, 2));

  console.log(JSON.stringify({
    count: rows.length,
    performance_only: rows.filter((r) => r.performance_only).length,
    top5: rows.slice(0, 5).map((r) => ({
      id: r.car_id,
      manual: r.imported_manual_rank,
      ref: r.reference_rank,
      abs: r.absolute_rank_residual,
    })),
  }, null, 2));
}

main();
