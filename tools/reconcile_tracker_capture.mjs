#!/usr/bin/env node
/**
 * Reconcile a cumulative A9Garage display capture:
 * - recover unlocked observations from conflict history (e.g. Senna vs LEGO)
 * - audit identity collisions
 * - dedupe unmatched/conflict diagnostics
 * - targeted missing-vehicle recovery plan
 * - endpoint-specific speed unit resolution + tracker compare summary
 *
 * Preserves the original capture file unchanged.
 *
 *   node tools/reconcile_tracker_capture.mjs [capture.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {parseTrackerCardText, endpointSummary} from '../src/tracker-display-parse.js';
import {
  matchOwnershipCard,
  recoverFromConflictHistory,
  dedupeConflictPairs,
  parseCardIdentityHints,
  normName,
} from '../src/tracker-identity-match.js';
import {resolveSpeedEndpoints, requestedPageUnitFromUrl} from '../src/speed-units.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CAPTURE = path.join(ROOT, 'private/validation-rc1/tracker-captures/session-full-2026-12-09.json');
const OUT_DIR = path.join(ROOT, 'private/validation-rc1');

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

function near(a, b, eps = 0.06) {
  if (a == null || b == null || Number.isNaN(a) || Number.isNaN(b)) return false;
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  return Math.abs(a - b) <= eps;
}

function classifyEndpoints(endpoints, refs, eps = 0.06) {
  const matches = [];
  for (const [name, val] of Object.entries(refs)) {
    if (val == null) continue;
    if (endpoints.some((e) => near(e, val, name.includes('rank') ? 0 : eps))) matches.push(name);
  }
  if (!matches.length) return 'ambiguous_tracker_display_no_reference_match';
  if (matches.length === 1) return `consistent_with_${matches[0]}_not_verified_in_game`;
  return `matches_multiple_references:${matches.join('|')}`;
}

function searchUrl(name) {
  return `https://a9garage.pages.dev/cars?garage=1&unit=mph&search=${encodeURIComponent(name)}`;
}

function main() {
  const capturePath = path.resolve(process.argv[2] || DEFAULT_CAPTURE);
  if (!fs.existsSync(capturePath)) {
    console.error(JSON.stringify({ok: false, error: 'capture_missing', capturePath}, null, 2));
    process.exit(2);
  }

  const original = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
  const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
  const asecDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8'));
  const a9Doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8'));

  const cars = garage.cars || [];
  const unlocked = cars.filter((c) => !c.locked);
  const locked = cars.filter((c) => c.locked);
  const unlockedIds = new Set(unlocked.map((c) => c.carId));

  const recovered = recoverFromConflictHistory(original.conflicts || [], cars);
  const conflictPairs = dedupeConflictPairs(original.conflicts || []);

  // Build reconciled records: start from original, overlay recoveries
  const byId = Object.fromEntries((original.records || []).map((r) => [r.carId, {...r}]));
  const identityAudits = [];
  for (const r of Object.values(byId)) {
    const rematch = matchOwnershipCard({rawText: r.raw_visible_text, cars});
    const ok = rematch.status === 'matched' && rematch.match.carId === r.carId;
    if (!ok) {
      identityAudits.push({
        exported_car_id: r.carId,
        rematch_status: rematch.status,
        rematch_id: rematch.match?.carId || null,
        reason: rematch.reason,
        edition_markers: rematch.hints?.edition_markers,
        wrong_or_ambiguous: true,
      });
    }
  }

  for (const rec of recovered) {
    byId[rec.carId] = {
      ...rec.record,
      source_url: rec.record.source_url || original.source_url,
    };
    identityAudits.push({
      exported_car_id: rec.carId,
      rematch_status: 'recovered_from_conflict_history',
      rematch_id: rec.carId,
      reason: null,
      recovered: true,
      rejected_intrusions: rec.rejected_intrusions,
    });
  }

  // Rematch audit after recovery
  const postRecoveryWrong = [];
  for (const r of Object.values(byId)) {
    const rematch = matchOwnershipCard({rawText: r.raw_visible_text, cars});
    if (!(rematch.status === 'matched' && rematch.match.carId === r.carId)) {
      postRecoveryWrong.push({
        car_id: r.carId,
        status: rematch.status,
        matched_as: rematch.match?.carId || null,
        reason: rematch.reason,
      });
    }
  }

  const reconciledRecords = Object.values(byId);
  const capturedIds = new Set(reconciledRecords.map((r) => r.carId));
  const missing = unlocked.map((c) => c.carId).filter((id) => !capturedIds.has(id));

  const reconciled = {
    schema: 'garageledger-display-capture-1',
    session_schema: original.session_schema || 'garageledger-display-capture-session-1',
    reconciled_from: path.basename(capturePath),
    reconciled_at: new Date().toISOString(),
    reconciliation_note: 'Original capture preserved. Recovered unlocked observations from conflict history; LEGO/locked intrusions removed from unlocked slots.',
    captured_at: new Date().toISOString(),
    source_url: original.source_url,
    exported_at: original.exported_at,
    records: reconciledRecords,
    missing_car_ids: missing,
    conflicts: original.conflicts,
    conflicts_deduped: conflictPairs,
    recovered_from_conflicts: recovered.map((r) => ({
      carId: r.carId,
      occurrences: r.occurrence_count,
      conflict_events: r.recovered_from_conflicts,
      rejected_intrusions: r.rejected_intrusions,
    })),
    progress: {
      captured: reconciledRecords.length,
      expected: unlocked.length,
      missing: missing.length,
      ownership_total: cars.length,
      locked_excluded_from_target: locked.length,
      correctly_identified_unlocked: reconciledRecords.length - postRecoveryWrong.length,
      wrongly_or_ambiguous_identities: postRecoveryWrong.length,
    },
    unit_policy: original.unit_policy || {
      display_preference: 'mph',
      canonical_storage: 'top_speed_mph',
    },
  };

  // Missing recovery workflow
  const missingPlan = missing.map((id) => {
    const car = cars.find((c) => c.carId === id);
    return {
      car_id: id,
      display_name: car?.car || null,
      locked: !!car?.locked,
      likely_cause: 'elite_or_expired_status_token_reject_or_not_rendered',
      search_url: searchUrl(car?.car || id),
      recovery: 'Reload extension ≥0.10.3 (strips ELITE/EXPIRED). Open search URL with unit=mph while logged in to My Garage, Add visible once for that card; merge into existing session (do not reset the 258).',
    };
  });

  // Compare with per-endpoint speed resolution
  const state = ingest(empty(), garage);
  const asecCat = catalogFrom([asecDoc]);
  const a9Cat = catalogFrom([a9Doc]);
  const active = state.cars.filter((c) => c.active);
  const activeById = Object.fromEntries(active.map((c) => [c.raw.carId, c]));
  const asecPlans = Object.fromEntries(planBatch(active, asecCat).map((p) => [p.id, p]));

  const vehicles = [];
  const unitLabelCounts = {mph: 0, 'km/h': 0, unspecified: 0};
  let manualRankCases = 0;
  let endpointAmbiguous = 0;

  for (const rec of reconciledRecords) {
    const car = activeById[rec.carId];
    const parsed = parseTrackerCardText(rec.raw_visible_text);
    const summary = endpointSummary(parsed);
    if (summary.top_speed_unit === 'mph') unitLabelCounts.mph++;
    else if (summary.top_speed_unit === 'km/h') unitLabelCounts['km/h']++;
    else unitLabelCounts.unspecified++;

    const asec = asecCat[rec.carId];
    const a9 = a9Cat[rec.carId];
    const plan = asecPlans[rec.carId];
    const profile = car?.raw?.upgStar;
    const asecProfile = asec?.star_profiles?.[profile];
    const candidate = plan?.result || (car ? preview(car, asec, profile, {}) : null);

    const perfRefsMph = {
      asec_stock: asec?.stock_stats?.top_speed_mph ?? null,
      asec_profile: asecProfile?.stats?.top_speed_mph ?? null,
      asec_max: asec?.max_stats?.top_speed_mph ?? null,
      a9_stock: a9?.stock_stats?.top_speed_mph ?? null,
      a9_profile: a9?.star_profiles?.[profile]?.stats?.top_speed_mph ?? null,
      a9_max: a9?.max_stats?.top_speed_mph ?? null,
      calculated: candidate?.stats?.top_speed_mph ?? null,
    };

    const speed = resolveSpeedEndpoints({
      nativeEndpoints: summary.top_speed_endpoints,
      displayedUnit: summary.top_speed_unit || rec.displayed_speed_unit,
      requestedPageUnit: rec.requested_page_unit || requestedPageUnitFromUrl(rec.source_url),
      referenceMphValues: perfRefsMph,
    });
    if (speed.endpoints.some((e) => e.ambiguous)) endpointAmbiguous++;

    const rankRefs = {
      imported_manualRank: car?.raw?.manualRank ?? null,
      asec_stock_rank: asec?.stock_stats?.rank ?? null,
      asec_profile_rank: asecProfile?.stats?.rank ?? null,
      asec_max_rank: asec?.max_stats?.rank ?? null,
      calculated_rank: candidate?.rankReview?.calculatedRank ?? candidate?.stats?.rank ?? null,
      annotation: summary.manual_rank_annotation,
    };
    if (car?.raw?.manualRank != null || summary.manual_rank_annotation != null) manualRankCases++;

    const mphEndpoints = speed.endpoints
      .map((e) => e.mph_for_compare_only)
      .filter((v) => v != null);

    vehicles.push({
      car_id: rec.carId,
      ownership_matched: !!car,
      recovered_from_conflict_history: !!rec.recovered_from_conflict_history,
      imported: car ? {
        star: car.raw.star,
        upgStar: car.raw.upgStar,
        maximum_stars: car.maxStars ?? asec?.max_stars ?? null,
        manualRank: car.raw.manualRank ?? null,
        noEip: !!car.raw.noEip,
        evo: !!car.raw.evo,
        oc: !!car.raw.oc,
      } : null,
      tracker: {
        semantics: 'logged_in_a9garage_card_display_not_independent_in_game_observation',
        parsed: summary,
        speed_endpoint_resolution: speed,
      },
      field_classification: {
        rank: classifyEndpoints(summary.rank_endpoints, rankRefs, 0),
        top_speed: mphEndpoints.length
          ? classifyEndpoints(mphEndpoints, perfRefsMph)
          : 'ambiguous_per_endpoint_unit_unresolved',
        acceleration: classifyEndpoints(summary.acceleration_endpoints || [], {
          asec_stock: asec?.stock_stats?.acceleration ?? null,
          asec_profile: asecProfile?.stats?.acceleration ?? null,
          asec_max: asec?.max_stats?.acceleration ?? null,
          calculated: candidate?.stats?.acceleration ?? null,
        }),
        handling: classifyEndpoints(summary.handling_endpoints || [], {
          asec_stock: asec?.stock_stats?.handling ?? null,
          asec_profile: asecProfile?.stats?.handling ?? null,
          asec_max: asec?.max_stats?.handling ?? null,
          calculated: candidate?.stats?.handling ?? null,
        }),
        nitro: classifyEndpoints(summary.nitro_endpoints || [], {
          asec_stock: asec?.stock_stats?.nitro ?? null,
          asec_profile: asecProfile?.stats?.nitro ?? null,
          asec_max: asec?.max_stats?.nitro ?? null,
          calculated: candidate?.stats?.nitro ?? null,
        }),
      },
      not_independent_in_game_observation: true,
    });
  }

  const report = {
    generated_at: new Date().toISOString(),
    original_capture: path.basename(capturePath),
    ownership_total: cars.length,
    locked_excluded_from_capture_target: locked.length,
    expected_unlocked: unlocked.length,
    original_captured_unique_ids: (original.records || []).length,
    reconciled_captured_unique_ids: reconciledRecords.length,
    correctly_matched_unique_unlocked_identities: reconciledRecords.length - postRecoveryWrong.length,
    wrongly_matched_or_ambiguous_identities: postRecoveryWrong,
    identity_audits_pre_recovery: identityAudits.filter((a) => a.wrong_or_ambiguous),
    recoverable_observations_from_conflict_history: recovered.map((r) => ({
      carId: r.carId,
      conflict_events: r.recovered_from_conflicts,
      distinct_texts: r.distinct_texts,
      occurrence_count_of_recovered_text: r.occurrence_count,
      rejected_intrusions: r.rejected_intrusions,
    })),
    conflicts_event_count: (original.conflicts || []).length,
    conflicts_deduped_pairs: conflictPairs,
    unmatched_controls_event_count: original.unmatched_controls || original.progress?.live?.scans || null,
    unmatched_note: 'Session export unmatched_controls is an event counter across scans, not unique cards. Extension 0.10.3+ exports deduped unmatched_details (locked exclusions vs unresolved unlocked) on the session JSON.',
    scans: original.progress?.live?.scans ?? null,
    speed_unit_labels: unitLabelCounts,
    endpoints_with_ambiguous_unit: endpointAmbiguous,
    manual_rank_annotation_or_import_cases_in_reconciled: manualRankCases,
    missing_unlocked: missingPlan,
    missing_count: missing.length,
    note: 'Tracker-displayed values are not independently verified in-game observations. Multi-endpoint rows use per-endpoint unit resolution; unresolved endpoints stay ambiguous.',
    vehicles,
  };

  fs.mkdirSync(OUT_DIR, {recursive: true});
  const reconciledPath = path.join(OUT_DIR, 'tracker-captures/session-full-2026-12-09.reconciled.json');
  const reportPath = path.join(OUT_DIR, 'tracker-capture-reconciliation.json');
  fs.mkdirSync(path.dirname(reconciledPath), {recursive: true});
  fs.writeFileSync(reconciledPath, JSON.stringify(reconciled, null, 2));
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  // Also refresh comparison output against reconciled capture
  const summary = {
    ok: true,
    original_capture: path.basename(capturePath),
    reconciled_capture: path.basename(reconciledPath),
    report: path.basename(reportPath),
    ownership_total: cars.length,
    locked_excluded: locked.length,
    expected_unlocked: unlocked.length,
    original_captured: (original.records || []).length,
    reconciled_captured: reconciledRecords.length,
    correctly_identified: reconciledRecords.length - postRecoveryWrong.length,
    wrong_or_ambiguous_after_recovery: postRecoveryWrong.length,
    recovered: recovered.map((r) => r.carId),
    conflict_events: (original.conflicts || []).length,
    conflict_deduped_pairs: conflictPairs.length,
    missing: missing.length,
    missing_ids: missing,
    speed_unit_labels: unitLabelCounts,
    endpoints_ambiguous: endpointAmbiguous,
    sample_missing_search: missingPlan.slice(0, 5),
  };
  console.log(JSON.stringify(summary, null, 2));
}

main();
