#!/usr/bin/env node
/**
 * Measured batch eligibility audit (private garage + catalogs).
 *   node tools/batch_eligibility_audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/batch-eligibility-audit.json');

function catalogFrom(docs) {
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

function summarize(label, unlocked, catalog) {
  const plans = planBatch(unlocked, catalog);
  const complete = plans.filter((p) => !p.reason && !p.performanceOnly);
  const performanceOnly = plans.filter((p) => !p.reason && p.performanceOnly);
  const modifier = plans.filter((p) => p.reason === 'modifier configuration');
  const other = plans.filter((p) => p.reason && p.reason !== 'modifier configuration');
  const conflictRefs = unlocked.filter((c) => {
    const r = catalog[c.raw.carId];
    return !!(r?.raw?.calculation_blocked || (r?.raw?.conflicts || []).length);
  });
  return {
    label,
    complete_rank_and_performance: complete.length,
    performance_only: performanceOnly.length,
    batch_eligible_total: complete.length + performanceOnly.length,
    unsupported_modifier: modifier.length,
    other_unsupported: other.length,
    other_reasons: other.reduce((m, p) => {
      m[p.reason] = (m[p.reason] || 0) + 1;
      return m;
    }, {}),
    merged_reference_conflict_cars: conflictRefs.length,
    conflict_car_ids: conflictRefs.map((c) => c.raw.carId),
    samples: {
      complete: complete.slice(0, 3).map((p) => p.id),
      performance_only: performanceOnly.slice(0, 3).map((p) => p.id),
      other: other.map((p) => ({id: p.id, reason: p.reason})),
      modifier: modifier.slice(0, 5).map((p) => p.id),
    },
  };
}

const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
const asec = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8'));
const a9 = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8'));
const state = ingest(empty(), garage);
const unlocked = state.cars.filter((c) => c.active);
const theoretical = unlocked.filter((c) => !c.raw.evo && !c.raw.oc).length;

const report = {
  generated_at: new Date().toISOString(),
  unlocked: unlocked.length,
  theoretical_non_modifier_ceiling: theoretical,
  note: 'Theoretical ceiling is non-EVO/OC count. Report measured planBatch results only. Performance-only ≠ verified current performance. Merged catalog conflicts are listed separately and are not silently preferred.',
  catalogs: {
    asec_only: summarize('asec_only', unlocked, catalogFrom([asec])),
    a9_only: summarize('a9_only', unlocked, catalogFrom([a9])),
    merged_asec_a9: summarize('merged_asec_a9', unlocked, catalogFrom([asec, a9])),
  },
};

fs.mkdirSync(path.dirname(OUT), {recursive: true});
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  unlocked: report.unlocked,
  theoretical_non_modifier_ceiling: report.theoretical_non_modifier_ceiling,
  asec_only: {
    complete: report.catalogs.asec_only.complete_rank_and_performance,
    performance_only: report.catalogs.asec_only.performance_only,
    eligible: report.catalogs.asec_only.batch_eligible_total,
    modifier: report.catalogs.asec_only.unsupported_modifier,
    other: report.catalogs.asec_only.other_unsupported,
  },
  a9_only: {
    complete: report.catalogs.a9_only.complete_rank_and_performance,
    performance_only: report.catalogs.a9_only.performance_only,
    eligible: report.catalogs.a9_only.batch_eligible_total,
    other: report.catalogs.a9_only.other_reasons,
  },
  merged: {
    complete: report.catalogs.merged_asec_a9.complete_rank_and_performance,
    performance_only: report.catalogs.merged_asec_a9.performance_only,
    eligible: report.catalogs.merged_asec_a9.batch_eligible_total,
    modifier: report.catalogs.merged_asec_a9.unsupported_modifier,
    other: report.catalogs.merged_asec_a9.other_reasons,
    conflict_cars: report.catalogs.merged_asec_a9.merged_reference_conflict_cars,
  },
}, null, 2));
