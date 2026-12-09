#!/usr/bin/env node
/**
 * Compare logged-in A9Garage display captures to ownership + ASEC/A9 + candidates.
 * Tracker values are NOT independent in-game observations.
 *
 *   node tools/tracker_capture_compare.mjs [capture.json|dir]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {parseTrackerCardText, endpointSummary} from '../src/tracker-display-parse.js';
import {KMH_PER_MPH, dualInterpretSpeed, requestedPageUnitFromUrl} from '../src/speed-units.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DIR = path.join(ROOT, 'private/validation-rc1/tracker-captures');
const OUT = path.join(ROOT, 'private/validation-rc1/tracker-capture-comparison.json');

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

function loadCaptures(input) {
  const target = input || DEFAULT_DIR;
  if (!fs.existsSync(target)) return [];
  const files = fs.statSync(target).isDirectory()
    ? fs.readdirSync(target).filter((f) => f.endsWith('.json')).map((f) => path.join(target, f))
    : [target];
  return files.map((file) => ({file, doc: JSON.parse(fs.readFileSync(file, 'utf8'))}));
}

function near(a, b, eps = 0.06) {
  if (a == null || b == null || Number.isNaN(a) || Number.isNaN(b)) return false;
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  return Math.abs(a - b) <= eps;
}

function classifyEndpoints(endpoints, refs, eps = 0.06) {
  // Do not pick "current" by position. Only report which reference endpoints match any displayed value.
  const matches = [];
  for (const [name, val] of Object.entries(refs)) {
    if (val == null) continue;
    if (endpoints.some((e) => near(e, val, name.includes('rank') ? 0 : eps))) matches.push(name);
  }
  if (!matches.length) return 'ambiguous_tracker_display_no_reference_match';
  if (matches.length === 1) return `consistent_with_${matches[0]}_not_verified_in_game`;
  return `matches_multiple_references:${matches.join('|')}`;
}

function resolveSpeedForCompare(summary, rec, perfRefsMph) {
  const requested = rec.requested_page_unit ?? requestedPageUnitFromUrl(rec.source_url);
  const displayed = summary.top_speed_unit || rec.displayed_speed_unit || null;
  const native = summary.top_speed_endpoints || [];
  const suspicious = (summary.issues || []).some((i) =>
    String(i).includes('suspicious') || String(i).includes('wide_speed'));
  const unitMismatch = requested && displayed && requested !== displayed;

  let speedEndpointsMph = null;
  let resolution = null;

  if (displayed === 'mph') {
    speedEndpointsMph = native;
    resolution = {resolved_numerical_unit: 'mph', provenance: 'displayed_label_mph'};
  } else if (displayed === 'km/h') {
    speedEndpointsMph = native.map((v) => v / KMH_PER_MPH);
    resolution = {resolved_numerical_unit: 'km/h', provenance: `displayed_label_kmh_div_${KMH_PER_MPH}`};
  }

  const dual = {};
  if (suspicious || unitMismatch || !displayed) {
    for (const [i, v] of native.entries()) {
      dual[`endpoint_${i}`] = dualInterpretSpeed(v, perfRefsMph);
    }
    const statuses = Object.values(dual).map((d) => d.status);
    if (!displayed) {
      speedEndpointsMph = null;
      resolution = {
        resolved_numerical_unit: null,
        provenance: null,
        ambiguous: true,
        reason: 'unit_unspecified_or_suspicious_retained',
      };
    } else if (statuses.some((s) => s.startsWith('unresolved') || s.startsWith('ambiguous'))) {
      // Keep label-based conversion for reporting, but flag ambiguous dual results.
      resolution = {
        ...resolution,
        dual_interpretation_review: true,
        ambiguous: statuses.some((s) => s.includes('ambiguous') || s.includes('unresolved')),
      };
    }
  }

  return {
    requested_page_unit: requested,
    displayed_speed_unit: displayed,
    speed_endpoints_native: native,
    speed_endpoints_mph_for_compare_only: speedEndpointsMph,
    resolution,
    dual_interpretation: dual,
  };
}

function main() {
  const input = process.argv[2];
  const captures = loadCaptures(input);
  if (!captures.length) {
    const report = {
      ok: false,
      blocker: 'no_capture_files',
      expected_dir: DEFAULT_DIR,
    };
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    process.exit(2);
  }

  const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
  const asecDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8'));
  const a9Doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8'));
  const state = ingest(empty(), garage);
  const asecCat = catalogFrom([asecDoc]);
  const a9Cat = catalogFrom([a9Doc]);
  const unlocked = state.cars.filter((c) => c.active);
  const byId = Object.fromEntries(unlocked.map((c) => [c.raw.carId, c]));
  const asecPlans = Object.fromEntries(planBatch(unlocked, asecCat).map((p) => [p.id, p]));

  const vehicles = [];
  let matched = 0;
  const unitCounts = {mph: 0, 'km/h': 0, unspecified: 0};
  const methods = {};
  const fieldBuckets = {
    rank: {},
    top_speed: {},
    acceleration: {},
    handling: {},
    nitro: {},
  };

  for (const {file, doc} of captures) {
    if (doc.schema !== 'garageledger-display-capture-1' && doc.schema !== 'garageledger-display-capture-session-1') {
      vehicles.push({file, error: 'unexpected_schema', schema: doc.schema});
      continue;
    }
    for (const rec of doc.records || []) {
      const id = rec.carId;
      const car = byId[id];
      const parsed = parseTrackerCardText(rec.raw_visible_text);
      const summary = endpointSummary(parsed);
      methods[rec.match_method] = (methods[rec.match_method] || 0) + 1;
      if (summary.top_speed_unit === 'mph') unitCounts.mph++;
      else if (summary.top_speed_unit === 'km/h') unitCounts['km/h']++;
      else unitCounts.unspecified++;

      const asec = asecCat[id];
      const a9 = a9Cat[id];
      const plan = asecPlans[id];
      const profile = car?.raw?.upgStar;
      const asecProfile = asec?.star_profiles?.[profile];
      const a9Profile = a9?.star_profiles?.[profile];
      const candidate = plan?.result || (car ? preview(car, asec, profile, {}) : null);
      if (car) matched++;

      const rankRefs = {
        imported_manualRank: car?.raw?.manualRank ?? null,
        asec_stock_rank: asec?.stock_stats?.rank ?? null,
        asec_profile_rank: asecProfile?.stats?.rank ?? null,
        asec_max_rank: asec?.max_stats?.rank ?? null,
        asec_no_eip_rank: asec?.no_eip_stats?.rank ?? null,
        calculated_rank: candidate?.rankReview?.calculatedRank ?? candidate?.stats?.rank ?? null,
        annotation: summary.manual_rank_annotation,
      };

      const perfRefsMph = {
        asec_stock: asec?.stock_stats?.top_speed_mph ?? null,
        asec_profile: asecProfile?.stats?.top_speed_mph ?? null,
        asec_max: asec?.max_stats?.top_speed_mph ?? null,
        calculated: candidate?.stats?.top_speed_mph ?? null,
      };

      const speedResolved = resolveSpeedForCompare(summary, rec, perfRefsMph);

      // Acceleration / handling / nitro: never apply mph/km/h conversion.
      const accelRefs = {
        asec_stock: asec?.stock_stats?.acceleration ?? null,
        asec_profile: asecProfile?.stats?.acceleration ?? null,
        asec_max: asec?.max_stats?.acceleration ?? null,
        calculated: candidate?.stats?.acceleration ?? null,
      };
      const handlingRefs = {
        asec_stock: asec?.stock_stats?.handling ?? null,
        asec_profile: asecProfile?.stats?.handling ?? null,
        asec_max: asec?.max_stats?.handling ?? null,
        calculated: candidate?.stats?.handling ?? null,
      };
      const nitroRefs = {
        asec_stock: asec?.stock_stats?.nitro ?? null,
        asec_profile: asecProfile?.stats?.nitro ?? null,
        asec_max: asec?.max_stats?.nitro ?? null,
        calculated: candidate?.stats?.nitro ?? null,
      };

      const field_classification = {
        rank: classifyEndpoints(summary.rank_endpoints, rankRefs, 0),
        top_speed: speedResolved.speed_endpoints_mph_for_compare_only
          ? classifyEndpoints(speedResolved.speed_endpoints_mph_for_compare_only, perfRefsMph)
          : 'ambiguous_speed_unit_no_silent_conversion',
        acceleration: classifyEndpoints(summary.acceleration_endpoints || [], accelRefs),
        handling: classifyEndpoints(summary.handling_endpoints || [], handlingRefs),
        nitro: classifyEndpoints(summary.nitro_endpoints || [], nitroRefs),
      };
      for (const [k, v] of Object.entries(field_classification)) {
        fieldBuckets[k][v] = (fieldBuckets[k][v] || 0) + 1;
      }

      vehicles.push({
        capture_file: path.basename(file),
        car_id: id,
        match_method: rec.match_method,
        ownership_matched: !!car,
        imported: car ? {
          star: car.raw.star,
          upgStar: car.raw.upgStar,
          maxStars: car.maxStars ?? asec?.max_stars ?? null,
          ownership_stars: car.raw.star,
          upgrade_equivalent_stars: car.raw.upgStar,
          maximum_stars: car.maxStars ?? asec?.max_stars ?? null,
          manualRank: car.raw.manualRank ?? null,
          noEip: !!car.raw.noEip,
          evo: !!car.raw.evo,
          oc: !!car.raw.oc,
        } : null,
        tracker: {
          semantics: 'logged_in_a9garage_card_display_not_independent_in_game_observation',
          parsed: summary,
          original_unit_preserved: true,
          ...speedResolved,
        },
        asec_reference: asec ? {
          provenance: `${asecDoc.provider}:${asecDoc.version}`,
          stock: asec.stock_stats,
          profile_at_upgStar: asecProfile?.stats ?? null,
          parts_at_upgStar: asecProfile ? {
            stage: asecProfile.stage, common: asecProfile.common, rare: asecProfile.rare, epic: asecProfile.epic,
          } : null,
          max: asec.max_stats,
          no_eip: asec.no_eip_stats,
        } : null,
        a9_reference: a9 ? {
          provenance: `${a9Doc.provider}:${a9Doc.version}`,
          stock: a9.stock_stats,
          profile_at_upgStar: a9Profile?.stats ?? null,
          max: a9.max_stats,
          no_eip: a9.no_eip_stats,
        } : null,
        calculated_candidate: candidate ? {
          provenance: 'GarageLedger planBatch/preview ASEC-only',
          reason: plan?.reason ?? null,
          performanceOnly: !!plan?.performanceOnly,
          stats: candidate.stats,
          rankReview: candidate.rankReview ?? null,
        } : null,
        field_classification,
        discrepancies: {
          manual_rank_annotation_vs_import: summary.manual_rank_annotation != null && car?.raw?.manualRank != null
            ? summary.manual_rank_annotation - car.raw.manualRank : null,
          star_glyph_vs_import: summary.owned_stars_count != null && car
            ? summary.owned_stars_count - car.raw.star : null,
        },
        not_independent_in_game_observation: true,
        parser_issues: summary.issues,
      });
    }
  }

  const missingIds = unlocked.map((c) => c.raw.carId).filter((id) => !vehicles.some((v) => v.car_id === id));

  const report = {
    generated_at: new Date().toISOString(),
    capture_files: captures.map((c) => path.basename(c.file)),
    expected_unlocked: unlocked.length,
    captured_vehicle_records: vehicles.filter((v) => v.car_id).length,
    ownership_matched: matched,
    missing_car_ids_enumerated: missingIds,
    missing_count: missingIds.length,
    match_methods: methods,
    speed_unit_labels: unitCounts,
    field_classification_counts: fieldBuckets,
    coverage_note: `Measured ${matched}/${unlocked.length} ownership-matched from current capture files — do not claim full garage until export establishes it.`,
    limitation_note: 'Live Start/Stop or cumulative Add passes required for full garage; viewport-only DOM.',
    note: 'Tracker-displayed values are not independently verified game observations. Multi-endpoint cards do not imply current=last. Accel/handling/nitro never speed-converted.',
    priority_focus: {
      manual_rank_cases_target: 41,
      modifier_configurations_target: 13,
      numerical_provider_conflict_vehicles_target: 5,
    },
    vehicles,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    capture_files: report.capture_files,
    captured: report.captured_vehicle_records,
    matched: report.ownership_matched,
    expected: report.expected_unlocked,
    missing: report.missing_count,
    match_methods: methods,
    speed_unit_labels: unitCounts,
    field_classification_counts: fieldBuckets,
    sample_issues: vehicles.slice(0, 5).map((v) => ({
      id: v.car_id,
      issues: v.parser_issues,
      rankClass: v.field_classification.rank,
      speedClass: v.field_classification.top_speed,
      dual: Object.keys(v.tracker.dual_interpretation || {}).length,
    })),
    out: OUT,
  }, null, 2));
}

main();
