#!/usr/bin/env node
/**
 * Field-level provider conflict analysis for known dual-covered disagreements.
 * Writes private JSON only — do not commit.
 *
 *   node tools/provider_conflict_analysis.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IDS = [
  'ferrari-12-cilindri',
  'lamborghini-aventador-svj-roadster',
  'lamborghini-murcielago-lp-640-roadster',
  'mercedes-benz-clk-gtr',
  'mosler-super-gt',
];

const STATS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];

function roundDisplay(v, key) {
  if (v == null || typeof v !== 'number') return null;
  if (key === 'rank') return Math.round(v);
  return Number(v.toFixed(2));
}

function compareStats(profileLabel, a, b) {
  const out = [];
  for (const k of STATS) {
    const av = a?.[k] ?? null;
    const bv = b?.[k] ?? null;
    if (av == null && bv == null) continue;
    const same = av != null && bv != null && (
      k === 'rank' ? Math.round(av) === Math.round(bv) : Math.abs(av - bv) < 1e-9
    );
    if (same) continue;
    out.push({
      profile: profileLabel,
      metric: k,
      asec_raw: av,
      a9_raw: bv,
      asec_display: roundDisplay(av, k),
      a9_display: roundDisplay(bv, k),
      abs_delta: av != null && bv != null ? Math.abs(av - bv) : null,
    });
  }
  return out;
}

const asecDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8'));
const a9Doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8'));
const asecBy = Object.fromEntries(asecDoc.cars.map((c) => [c.car_id, c]));
const a9By = Object.fromEntries(a9Doc.cars.map((c) => [c.car_id, c]));

const cars = [];
for (const id of IDS) {
  const asec = asecBy[id];
  const a9 = a9By[id];
  const fields = [];
  if (!asec || !a9) {
    cars.push({car_id: id, error: !asec ? 'missing_asec' : 'missing_a9'});
    continue;
  }
  fields.push(...compareStats('stock', asec.stock_stats, a9.stock_stats));
  fields.push(...compareStats('max', asec.max_stats, a9.max_stats));
  fields.push(...compareStats('no_eip', asec.no_eip_stats, a9.no_eip_stats));
  const stars = new Set([
    ...Object.keys(asec.star_profiles || {}),
    ...Object.keys(a9.star_profiles || {}),
  ]);
  for (const s of [...stars].sort((a, b) => Number(a) - Number(b))) {
    fields.push(...compareStats(`star_${s}`, asec.star_profiles?.[s]?.stats, a9.star_profiles?.[s]?.stats));
    const ap = asec.star_profiles?.[s];
    const bp = a9.star_profiles?.[s];
    for (const part of ['stage', 'common', 'rare', 'epic']) {
      const av = ap?.[part];
      const bv = bp?.[part];
      if (JSON.stringify(av) !== JSON.stringify(bv)) {
        fields.push({
          profile: `star_${s}`,
          metric: `parts.${part}`,
          asec_raw: av,
          a9_raw: bv,
          asec_display: av,
          a9_display: bv,
          abs_delta: null,
        });
      }
    }
  }

  const possible = [];
  if (fields.every((f) => f.metric === 'rank' && f.abs_delta != null && f.abs_delta <= 6)) {
    possible.push('small_rank_rounding_or_release_skew');
  }
  if (fields.some((f) => ['handling', 'nitro', 'acceleration', 'top_speed_mph'].includes(f.metric))) {
    possible.push('performance_stat_divergence_not_unit_error_alone');
  }
  if (fields.some((f) => String(f.metric).startsWith('parts.'))) {
    possible.push('part_requirement_pattern_divergence');
  }
  possible.push('do_not_silently_prefer_either_provider');
  possible.push('merge_leaves_conflicting_paths_null_via_catalog-merge');

  cars.push({
    car_id: id,
    name: asec.name || a9.name,
    asec_release: {provider: asecDoc.provider, version: asecDoc.version, acquired_at: asecDoc.acquired_at},
    a9_release: {provider: a9Doc.provider, version: a9Doc.version, acquired_at: a9Doc.acquired_at},
    class: {asec: asec.class, a9: a9.class},
    max_stars: {asec: asec.max_stars, a9: a9.max_stars},
    disagreeing_fields: fields,
    disagreeing_field_count: fields.length,
    possible_explanations: possible,
  });
}

const out = {
  generated_at: new Date().toISOString(),
  note: 'Normalized mph already converted from provider km/h. Display precision: rank integer, performance 2 decimals.',
  cars,
};
const dest = path.join(ROOT, 'private/validation-rc1/provider-conflict-field-analysis.json');
fs.writeFileSync(dest, JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  cars: cars.map((c) => ({id: c.car_id, fields: c.disagreeing_field_count, sample: (c.disagreeing_fields || []).slice(0, 3)})),
}, null, 2));
