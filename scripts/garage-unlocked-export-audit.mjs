#!/usr/bin/env node
/**
 * Read-only unlocked-garage analysis export and missing-data audit.
 *
 * Connects only to PostgreSQL on 127.0.0.1:5556 (the disposable operator
 * accept database). Refuses 5544, 5545, a missing port, and any non-loopback
 * host. The session is READ ONLY. This script never INSERT/UPDATE/DELETEs
 * and never writes a workspace row.
 *
 * Personal analysis files (garageledger-export-1 JSON, extended CSV, flat
 * missing-data-audit.csv, coverage-summary.json, and the per-vehicle audit JSON)
 * go under ~/GarageLedger-Backups/final-acceptance/.
 * They are not a garageledger-1 portable recovery and are not written into git.
 * A counts-only summary may be written under
 * docs/superpowers/evidence/stage-final-garage-audit/.
 *
 * Usage (from the repo root):
 *   set -a; source ~/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
 *   export GL_DB_PORT=5556
 *   node scripts/garage-unlocked-export-audit.mjs
 *
 * Optional:
 *   GL_AUDIT_OWNER_KEY          default account:fdd44f8b-…
 *   GL_AUDIT_CATALOG_POLICY     merged_strict | asec_only | a9_only
 *   GL_AUDIT_ENDPOINT_PREF      asec | a9garage (default: unset / withhold)
 *   GL_AUDIT_ESTIMATE=1         turn on collection estimates
 *   GL_AUDIT_EVO_SOURCE=api     warm the EVO index from GL_AUDIT_API instead of PG
 *   GL_AUDIT_API                default http://127.0.0.1:8791 (api source only)
 *   GL_AUDIT_OUT                directory inside ~/GarageLedger-Backups/
 *   GL_AUDIT_SUMMARY=0          skip the in-repo counts summary
 */
import {execFileSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {referenceSchedule} from '../src/analytics.js';
import {catalogPolicyProvenance, selectCatalog} from '../src/catalog-policy.js';
import {
  EVO_RELEASE_KIND,
  EVO_RELEASE_UNAVAILABLE,
  EVO_RELEASE_VEHICLE_MISSING,
  EVO_SOURCE_PROVIDERS,
  assembleEvoVehicleRow,
  attachEvoReleaseIdentity,
  releaseProviderForSource,
} from '../src/evo-catalog-release.js';
import {isEvoConfigurationIncomplete} from '../src/evo-configuration.js';
import {evoReferenceRequestPath, evoReleasePinsForCar, setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {
  EXPORT_SCHEMA,
  buildExportCsv,
  buildExportDocument,
  buildExportVehicle,
  selectExportCars,
  serializeExportJson,
} from '../src/garage-export.js';
import {activePerformanceCorrections} from '../src/performance-corrections.js';
import {
  calculationBlockedAffectsRank,
  conflictPathAffectsRankArithmetic,
} from '../src/reference-rank.js';
import {clearSavedBuildResolutionCache, evoActiveOnCar, evoReferenceForCar} from '../src/saved-build-resolution.js';
import {resolvePerformanceSnapshot} from '../src/resolved-performance.js';
import {standardExtendedLoaderStatus} from '../src/standard-extended-loader.js';
import {resolveEffectiveEndpointProvider} from '../src/standard-endpoint-preference.js';
import {readEvoReleaseVehicles} from '../server/evo-catalog-store.mjs';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';

const EXPECTED_UNLOCKED = 276;
const EXPECTED_CARS = 300;
const EXPECTED_REVISION = 78;
const EXPECTED_MD5 = '45bf8d6dfaa1caf7c2bf57a3de652eca';
const EXPECTED_POINTERS = Object.freeze({'asec-evo': '42', 'a9garage-evo': '43'});
const DEFAULT_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const RELEASE_ID = /^\d{1,18}$/;
const PART_METRICS = Object.freeze(['top_speed', 'acceleration', 'handling', 'nitro']);
const PART_KINDS = Object.freeze(['stage', 'common', 'rare', 'epic']);
const PRIMARY_METRICS = Object.freeze(['top_speed', 'acceleration', 'handling', 'nitro', 'rank']);
const NITRO_MODES = Object.freeze([
  ['nitro', 'nitro_mode_normal'],
  ['explosive', 'nitro_mode_triple_tap'],
  ['perfect', 'nitro_mode_perfect'],
  ['shock', 'nitro_mode_shockwave'],
]);
const ALWAYS_METRICS = Object.freeze([
  ...PRIMARY_METRICS,
  'rank_target',
  'ground_top_speed',
  'maximum_air_speed',
  'corrected_real_air',
  ...NITRO_MODES.map(([, slug]) => slug),
  'parts',
  'blueprints',
  'upgrade_costs',
  'provider_selection',
  'evo_status',
]);
const PRESENT_AVAILABILITY = new Set(['calculated', 'manual', 'imported', 'estimated', 'recorded', 'reference']);
const COHORT_MIN = 8;

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

function fail(message) {
  console.error(message);
  process.exit(2);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {cwd: repoRoot, encoding: 'utf8'}).trim();
  } catch {
    return null;
  }
}

function assertRuntime() {
  const portRaw = process.env.GL_DB_PORT;
  if (portRaw == null || String(portRaw).trim() === '') {
    fail('Refusing audit: GL_DB_PORT is required and must be 5556. Ports 5544 and 5545 are forbidden.');
  }
  if (!/^\d+$/.test(String(portRaw).trim())) fail(`Refusing audit: GL_DB_PORT is not an integer.`);
  const port = Number(portRaw);
  if (port !== 5556) {
    fail(`Refusing audit: GL_DB_PORT=${port}. This script reads only 127.0.0.1:5556. Ports 5544 and 5545 are forbidden.`);
  }
  const host = process.env.GL_DB_HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    fail('Refusing audit: GL_DB_HOST is not a loopback address.');
  }
  const database = process.env.GL_DB_NAME || 'garageledger';
  if (database !== 'garageledger') fail('Refusing audit: GL_DB_NAME must be garageledger.');
  if (!process.env.GL_DB_PASSWORD) fail('Refusing audit: GL_DB_PASSWORD is required.');
  return {
    host,
    port,
    database,
    user: process.env.GL_DB_USER || 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  };
}

function assertPrivateOut(dir) {
  const target = resolve(dir);
  const backups = resolve(homedir(), 'GarageLedger-Backups');
  if (target === repoRoot || target.startsWith(repoRoot + sep)) {
    throw new Error(`Refusing to write personal garage exports inside the repository (${target}).`);
  }
  if (target !== backups && !target.startsWith(backups + sep)) {
    throw new Error(`Refusing to write personal garage exports outside ~/GarageLedger-Backups (${target}).`);
  }
  return target;
}

function catalogPolicy() {
  const policy = process.env.GL_AUDIT_CATALOG_POLICY || 'merged_strict';
  if (policy !== 'merged_strict' && policy !== 'asec_only' && policy !== 'a9_only') {
    fail(`Refusing audit: unknown GL_AUDIT_CATALOG_POLICY ${policy}.`);
  }
  return policy;
}

function endpointPref() {
  const raw = process.env.GL_AUDIT_ENDPOINT_PREF || '';
  if (raw === '') return null;
  if (raw === 'asec' || raw === 'a9garage') return raw;
  fail('Refusing audit: GL_AUDIT_ENDPOINT_PREF must be asec, a9garage, or unset.');
  return null;
}

function asState(value) {
  if (value == null) return null;
  if (typeof value === 'string') return JSON.parse(value);
  if (typeof value === 'object') return value;
  throw new Error('Workspace state is not JSON.');
}

function providerFamily(value) {
  if (value == null || value === '') return null;
  const text = String(value);
  if (text === 'asec' || text.startsWith('asec')) return 'asec';
  if (text === 'a9garage' || text === 'a9' || text.startsWith('a9garage') || text.startsWith('a9')) return 'a9garage';
  return text;
}

function classRank(classification) {
  switch (classification) {
    case 'defect': return 0;
    case 'provider_conflict': return 1;
    case 'stale_reference': return 2;
    case 'missing_personal': return 3;
    case 'permission_gated': return 4;
    case 'unsupported_calc': return 5;
    default: {
      const unknown = classification;
      throw new Error('Unhandled gap classification: ' + unknown);
    }
  }
}

function dispositionFor(classification) {
  switch (classification) {
    case 'defect':
    case 'provider_conflict':
    case 'stale_reference':
    case 'missing_personal':
      return 'actionable';
    case 'permission_gated':
      return 'operator_choice';
    case 'unsupported_calc':
      return 'expected_product_behavior';
    default: {
      const unknown = classification;
      throw new Error('Unhandled gap classification: ' + unknown);
    }
  }
}

function metricRank(metric) {
  switch (metric) {
    case 'identity': return 0;
    case 'top_speed': return 1;
    case 'acceleration': return 2;
    case 'handling': return 3;
    case 'nitro': return 4;
    case 'rank': return 5;
    case 'rank_target': return 6;
    case 'parts': return 7;
    case 'upgrade_costs': return 8;
    case 'evo_status': return 9;
    case 'provider_selection': return 10;
    case 'ground_top_speed': return 11;
    case 'maximum_air_speed': return 12;
    case 'corrected_real_air': return 13;
    case 'nitro_mode_normal': return 14;
    case 'nitro_mode_triple_tap': return 15;
    case 'nitro_mode_perfect': return 16;
    case 'nitro_mode_shockwave': return 17;
    case 'archetype': return 18;
    case 'published_gold_max_reference': return 19;
    case 'blueprints': return 30;
    default:
      if (metric.startsWith('parts_')) return 7;
      if (metric.startsWith('correction_')) return 9;
      return 40;
  }
}

function priorityOf(classification, metric) {
  return classRank(classification) * 100 + metricRank(metric);
}

function bump(matrix, metric, availability, classification, {notApplicable = false} = {}) {
  if (!matrix[metric]) {
    matrix[metric] = {
      evaluated: 0,
      present: 0,
      missing: 0,
      not_applicable: 0,
      by_availability: {},
      by_classification: {},
    };
  }
  const row = matrix[metric];
  row.evaluated += 1;
  if (notApplicable) {
    row.not_applicable += 1;
    row.by_availability.not_applicable = (row.by_availability.not_applicable || 0) + 1;
    return;
  }
  const avail = availability || 'unavailable';
  row.by_availability[avail] = (row.by_availability[avail] || 0) + 1;
  if (classification) {
    row.missing += 1;
    row.by_classification[classification] = (row.by_classification[classification] || 0) + 1;
  } else {
    row.present += 1;
    row.by_classification.covered = (row.by_classification.covered || 0) + 1;
  }
}

function conflictPaths(reference) {
  const rows = reference?.raw?.conflicts ?? reference?.conflicts;
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => row?.path).filter((path) => typeof path === 'string');
}

function conflictTouches(paths, metric) {
  // Rank gaps must follow reference-rank arithmetic: performance-only leaves
  // (e.g. nitro) do not withhold owned-star rank targets.
  if (metric === 'rank' || metric === 'rank_target') {
    return paths.some((path) => conflictPathAffectsRankArithmetic(path));
  }
  const needles = {
    top_speed: ['top_speed', 'speed'],
    ground_top_speed: ['top_speed', 'speed'],
    acceleration: ['acceleration'],
    handling: ['handling'],
    nitro: ['nitro'],
    upgrade_costs: ['upgrade_cost'],
  }[metric];
  if (!needles) return false;
  return paths.some((path) => needles.some((needle) => path.includes(needle)));
}

function dynamicNote(snapshot, key) {
  const row = (snapshot?.metrics?.dynamics ?? []).find((entry) => entry.key === key);
  return row?.note ?? null;
}

function snapshotNote(snapshot, metric) {
  switch (metric) {
    case 'top_speed':
    case 'ground_top_speed':
      return snapshot?.metrics?.groundTopSpeed?.note ?? null;
    case 'maximum_air_speed':
      return snapshot?.metrics?.maximumAirSpeed?.note ?? null;
    case 'corrected_real_air':
      return snapshot?.metrics?.correctedRealAir?.note ?? null;
    case 'acceleration':
      return dynamicNote(snapshot, 'acceleration_ground');
    case 'handling':
      return dynamicNote(snapshot, 'handling');
    case 'nitro':
      return dynamicNote(snapshot, 'nitro_basic');
    case 'rank':
      return dynamicNote(snapshot, 'rank');
    case 'archetype':
      return dynamicNote(snapshot, 'archetype');
    default:
      break;
  }
  for (const [mode, slug] of NITRO_MODES) {
    if (slug !== metric) continue;
    const row = (snapshot?.metrics?.nitroModes ?? []).find((entry) => entry.mode === mode);
    return row?.note ?? null;
  }
  return null;
}

function snapshotAvailability(snapshot, metric) {
  switch (metric) {
    case 'top_speed':
    case 'ground_top_speed':
      return snapshot?.metrics?.groundTopSpeed?.availability ?? 'unavailable';
    case 'maximum_air_speed':
      return snapshot?.metrics?.maximumAirSpeed?.availability ?? 'unavailable';
    case 'corrected_real_air':
      return snapshot?.metrics?.correctedRealAir?.availability ?? 'unavailable';
    case 'acceleration':
      return (snapshot?.metrics?.dynamics ?? []).find((entry) => entry.key === 'acceleration_ground')?.availability ?? 'unavailable';
    case 'handling':
      return (snapshot?.metrics?.dynamics ?? []).find((entry) => entry.key === 'handling')?.availability ?? 'unavailable';
    case 'nitro':
      return (snapshot?.metrics?.dynamics ?? []).find((entry) => entry.key === 'nitro_basic')?.availability ?? 'unavailable';
    case 'rank':
      return (snapshot?.metrics?.dynamics ?? []).find((entry) => entry.key === 'rank')?.availability ?? 'unavailable';
    default:
      break;
  }
  for (const [mode, slug] of NITRO_MODES) {
    if (slug !== metric) continue;
    return (snapshot?.metrics?.nitroModes ?? []).find((entry) => entry.mode === mode)?.availability ?? 'unavailable';
  }
  return null;
}

function classifyMissing(metric, note, ctx) {
  const text = note || '';
  const primary = PRIMARY_METRICS.includes(metric) || metric === 'ground_top_speed';
  if (/disagree/i.test(text)) return {classification: 'provider_conflict', reason: 'provider_disagreement'};
  if (conflictTouches(ctx.paths, metric)) return {classification: 'provider_conflict', reason: 'catalog_metric_conflict'};
  if ((metric === 'rank' || metric === 'rank_target')
    && calculationBlockedAffectsRank(ctx.reference)
    && ctx.partsRecorded) {
    return {classification: 'provider_conflict', reason: 'calculation_blocked'};
  }
  if (!ctx.reference && primary) return {classification: 'stale_reference', reason: 'catalog_row_missing'};
  if (ctx.snapshotConfiguration === 'evo') {
    if (ctx.evoBundleReason) return {classification: 'stale_reference', reason: String(ctx.evoBundleReason)};
    if (!ctx.evoBundle) return {classification: 'stale_reference', reason: 'evo_bundle_missing'};
    if (ctx.evoIncomplete) return {classification: 'missing_personal', reason: 'evo_configuration_incomplete'};
    if (/gold-max is not substituted/i.test(text)) return {classification: 'unsupported_calc', reason: 'evo_tuned_unavailable'};
  }
  if (/not substituted|reference bundle|release unavailable|evo_reference_release/i.test(text)) {
    return {classification: 'stale_reference', reason: 'reference_bundle_missing'};
  }
  if (/selected endpoint provider|gated off/i.test(text)) {
    return {classification: 'permission_gated', reason: 'endpoint_withheld'};
  }
  if (/not interpolated|Confirmed stock package|not the stock or gold-max|unpublished|requires an EVO reference/i.test(text)) {
    return {classification: 'unsupported_calc', reason: 'not_evaluable_for_package'};
  }
  if (/evaluation unavailable/i.test(text)) {
    return {classification: 'unsupported_calc', reason: 'reference_evaluation_unavailable'};
  }
  if (!ctx.partsRecorded && primary) return {classification: 'missing_personal', reason: 'parts_not_recorded'};
  if (primary) return {classification: 'missing_personal', reason: 'configured_value_unavailable'};
  return {classification: 'unsupported_calc', reason: 'extended_unavailable'};
}

function makeGap(car, vehicle, endpoint, metric, classification, reason, detail) {
  return {
    car_id: vehicle?.identity?.car_id ?? car?.raw?.carId ?? null,
    name: vehicle?.identity?.name ?? car?.raw?.car ?? null,
    class: vehicle?.identity?.class ?? car?.class ?? car?.raw?.class ?? null,
    configuration: vehicle?.completion?.kind ?? vehicle?.package?.kind ?? null,
    evo_active: evoActiveOnCar(car),
    metric,
    classification,
    reason,
    disposition: dispositionFor(classification),
    priority: priorityOf(classification, metric),
    provider_selection: endpoint?.reason ?? null,
    selected_provider: endpoint?.selectedProvider ?? null,
    detail: detail ? String(detail).slice(0, 180) : null,
  };
}

function considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, metric, field) {
  const availability = field?.availability ?? 'unavailable';
  const value = field?.value ?? field?.value_mph ?? field?.absolute_mph ?? null;
  const provenance = field?.provenance ?? null;
  // Dynamics rows (acceleration, handling, nitro) do not carry provenance.
  // Rank and speed metrics do. Manual/imported rows should still name a source.
  const dynamicsMetric = metric === 'acceleration' || metric === 'handling' || metric === 'nitro';
  const requireProvenance = field?.requireProvenance != null
    ? field.requireProvenance !== false
    : !(dynamicsMetric && availability !== 'manual' && availability !== 'imported');
  const snapAvail = snapshotAvailability(snapshot, metric);
  if (snapAvail && snapAvail !== availability) {
    gaps.push(makeGap(car, vehicle, endpoint, metric, 'defect', 'export_snapshot_availability_mismatch', `${snapAvail} vs ${availability}`));
  }
  if (PRESENT_AVAILABILITY.has(availability) && value != null) {
    if (requireProvenance && !provenance && availability !== 'reference') {
      gaps.push(makeGap(car, vehicle, endpoint, metric, 'defect', 'value_without_provenance', null));
      bump(matrix, metric, availability, 'defect');
      return;
    }
    bump(matrix, metric, availability, null);
    return;
  }
  if (PRESENT_AVAILABILITY.has(availability) && value == null) {
    gaps.push(makeGap(car, vehicle, endpoint, metric, 'defect', 'availability_without_value', availability));
    bump(matrix, metric, availability, 'defect');
    return;
  }
  if (availability === 'reference_only') {
    gaps.push(makeGap(car, vehicle, endpoint, metric, 'unsupported_calc', 'reference_only_not_absolute', snapshotNote(snapshot, metric)));
    bump(matrix, metric, availability, 'unsupported_calc');
    return;
  }
  const missing = classifyMissing(metric, snapshotNote(snapshot, metric), ctx);
  gaps.push(makeGap(car, vehicle, endpoint, metric, missing.classification, missing.reason, snapshotNote(snapshot, metric)));
  bump(matrix, metric, availability, missing.classification);
}

function partsStatus(vehicle) {
  const parts = vehicle?.package?.parts;
  if (!parts) return {availability: 'unavailable', missing: PART_METRICS.map((metric) => ({metric: 'parts', reason: 'parts_not_recorded'}))};
  const missing = [];
  for (const metric of PART_METRICS) {
    const row = parts[metric];
    if (!row) {
      missing.push({metric: `parts_${metric}`, reason: 'part_metric_missing'});
      continue;
    }
    for (const kind of PART_KINDS) {
      if (row[kind] == null) missing.push({metric: `parts_${metric}_${kind}`, reason: 'part_count_missing'});
    }
  }
  if (!missing.length) return {availability: 'recorded', missing: []};
  return {availability: 'partial', missing};
}

function auditVehicle(car, vehicle, snapshot, catalog, policy, endpointPreference) {
  const carId = vehicle?.identity?.car_id ?? null;
  const reference = carId ? catalog?.[carId] ?? null : null;
  const provenance = catalogPolicyProvenance(reference, policy);
  const endpoint = resolveEffectiveEndpointProvider(car, endpointPreference);
  const evoActive = evoActiveOnCar(car);
  const evoLookup = evoReferenceForCar(car);
  const schedule = referenceSchedule(reference);
  const corrections = activePerformanceCorrections(car);
  const parts = partsStatus(vehicle);
  const paths = conflictPaths(reference);
  const ctx = {
    reference,
    paths,
    calculationBlocked: provenance.calculation_blocked === true,
    partsRecorded: parts.availability === 'recorded',
    snapshotConfiguration: snapshot?.configuration ?? null,
    evoBundle: evoLookup.bundle,
    evoBundleReason: evoLookup.reason,
    evoIncomplete: isEvoConfigurationIncomplete(car?.evo_configuration) && evoActive,
  };
  const gaps = [];
  const matrix = {};

  if (!carId) gaps.push(makeGap(car, vehicle, endpoint, 'identity', 'defect', 'car_id_missing', null));
  if (vehicle?.identity?.locked === true) gaps.push(makeGap(car, vehicle, endpoint, 'identity', 'defect', 'unlocked_scope_included_locked_car', null));

  const primary = vehicle?.primary ?? {};
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'top_speed', primary.top_speed);
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'acceleration', primary.acceleration);
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'handling', primary.handling);
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'nitro', primary.nitro);
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'rank', {
    value: vehicle?.rank?.value ?? null,
    availability: vehicle?.rank?.availability ?? 'unavailable',
    provenance: vehicle?.rank?.provenance ?? null,
  });

  const ground = vehicle?.extended?.ground_top_speed;
  const topValue = primary.top_speed?.value;
  if (finite(topValue) && finite(ground?.value_mph) && topValue !== ground.value_mph) {
    gaps.push(makeGap(car, vehicle, endpoint, 'ground_top_speed', 'defect', 'primary_extended_ground_speed_mismatch', null));
    bump(matrix, 'ground_top_speed', ground.availability || 'calculated', 'defect');
  } else {
    considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'ground_top_speed', ground);
  }
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'maximum_air_speed', vehicle?.extended?.maximum_air_speed);
  considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'corrected_real_air', vehicle?.extended?.corrected_real_air);
  for (const [mode, slug] of NITRO_MODES) {
    const row = (vehicle?.extended?.nitro_modes ?? []).find((entry) => entry.mode === mode);
    const nitroAvailability = row?.availability ?? 'unavailable';
    considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, slug, {
      value: row?.absolute_mph ?? null,
      availability: nitroAvailability,
      provenance: row?.note ?? null,
      // Nitro export stores the CSV provenance column in `note`, which is empty
      // for ordinary calculated rows. Manual and imported rows should still name a source.
      requireProvenance: nitroAvailability === 'manual' || nitroAvailability === 'imported',
    });
  }

  if (vehicle?.rank?.target != null && vehicle.rank.target_availability === 'reference') {
    bump(matrix, 'rank_target', 'reference', null);
  } else if (!reference) {
    gaps.push(makeGap(car, vehicle, endpoint, 'rank_target', 'stale_reference', 'catalog_row_missing', null));
    bump(matrix, 'rank_target', 'unavailable', 'stale_reference');
  } else if (!Number.isInteger(vehicle?.identity?.owned_stars) || vehicle.identity.owned_stars <= 0) {
    gaps.push(makeGap(car, vehicle, endpoint, 'rank_target', 'missing_personal', 'owned_stars_missing', null));
    bump(matrix, 'rank_target', 'unavailable', 'missing_personal');
  } else if (
    conflictTouches(paths, 'rank_target')
    || calculationBlockedAffectsRank(reference)
  ) {
    gaps.push(makeGap(car, vehicle, endpoint, 'rank_target', 'provider_conflict', 'owned_star_target_conflicted', null));
    bump(matrix, 'rank_target', 'unavailable', 'provider_conflict');
  } else {
    gaps.push(makeGap(car, vehicle, endpoint, 'rank_target', 'stale_reference', 'owned_star_target_missing', null));
    bump(matrix, 'rank_target', 'unavailable', 'stale_reference');
  }

  if (parts.availability === 'recorded') {
    bump(matrix, 'parts', 'recorded', null);
  } else if (parts.availability === 'unavailable') {
    const kind = vehicle?.package?.kind;
    const classification = kind === 'stock' || kind === 'package_fill' || kind === 'regulars_complete_custom_eip' || kind === 'arbitrary_custom'
      ? 'defect'
      : 'missing_personal';
    const reason = classification === 'defect' ? 'package_kind_without_parts' : 'parts_not_recorded';
    gaps.push(makeGap(car, vehicle, endpoint, 'parts', classification, reason, kind));
    bump(matrix, 'parts', 'unavailable', classification);
  } else {
    for (const item of parts.missing) {
      gaps.push(makeGap(car, vehicle, endpoint, item.metric, 'missing_personal', item.reason, null));
    }
    bump(matrix, 'parts', 'partial', 'missing_personal');
  }

  const prints = vehicle?.blueprints;
  if (!prints) {
    gaps.push(makeGap(car, vehicle, endpoint, 'blueprints', 'defect', 'export_missing_blueprints', null));
    bump(matrix, 'blueprints', 'unavailable', 'defect');
  } else if (prints.availability !== 'recorded') {
    gaps.push(makeGap(car, vehicle, endpoint, 'blueprints', 'missing_personal', 'blueprint_inventory_not_recorded', null));
    bump(matrix, 'blueprints', 'unavailable', 'missing_personal');
  } else if (prints.balance == null) {
    gaps.push(makeGap(car, vehicle, endpoint, 'blueprints', 'defect', 'blueprint_recorded_without_balance', null));
    bump(matrix, 'blueprints', 'recorded', 'defect');
  } else if (!prints.provenance) {
    gaps.push(makeGap(car, vehicle, endpoint, 'blueprints', 'defect', 'blueprint_recorded_without_provenance', null));
    bump(matrix, 'blueprints', 'recorded', 'defect');
  } else {
    bump(matrix, 'blueprints', 'recorded', null);
  }

  const money = vehicle?.investment;
  if (!money) {
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'defect', 'export_missing_investment', null));
    bump(matrix, 'upgrade_costs', 'unavailable', 'defect');
  } else if (!reference) {
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'stale_reference', 'catalog_row_missing', null));
    bump(matrix, 'upgrade_costs', 'unavailable', 'stale_reference');
  } else if (schedule.conflicts && !schedule.complete) {
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'provider_conflict', 'upgrade_cost_conflict', null));
    bump(matrix, 'upgrade_costs', 'conflict', 'provider_conflict');
  } else if (!schedule.complete) {
    const reason = schedule.slots === 0 ? 'upgrade_schedule_absent' : 'upgrade_schedule_incomplete';
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'stale_reference', reason, null));
    bump(matrix, 'upgrade_costs', 'incomplete', 'stale_reference');
  } else if (money.installed_credits == null || money.remaining_credits == null) {
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'missing_personal', 'installed_parts_incomplete_for_schedule', null));
    bump(matrix, 'upgrade_costs', 'partial', 'missing_personal');
  } else if (money.known_slots !== money.total_slots) {
    gaps.push(makeGap(car, vehicle, endpoint, 'upgrade_costs', 'defect', 'complete_schedule_known_slots_mismatch', null));
    bump(matrix, 'upgrade_costs', 'exact', 'defect');
  } else {
    bump(matrix, 'upgrade_costs', 'exact', null);
  }

  const stored = car?.raw?.compatible_endpoint_provider;
  if (stored != null && stored !== 'asec' && stored !== 'a9garage' && stored !== 'withhold') {
    gaps.push(makeGap(car, vehicle, endpoint, 'provider_selection', 'defect', 'invalid_stored_endpoint_provider', String(stored).slice(0, 40)));
    bump(matrix, 'provider_selection', 'invalid', 'defect');
  } else if (
    snapshot?.configuration === 'standard'
    && endpoint.selectedProvider
    && snapshot?.provider
    && providerFamily(snapshot.provider) !== providerFamily(endpoint.selectedProvider)
  ) {
    gaps.push(makeGap(car, vehicle, endpoint, 'provider_selection', 'provider_conflict', 'snapshot_provider_disagrees_with_selection', snapshot.provider));
    bump(matrix, 'provider_selection', endpoint.reason, 'provider_conflict');
  } else {
    bump(matrix, 'provider_selection', endpoint.reason, null);
  }

  const config = car?.evo_configuration;
  if (!config && !evoActive) {
    bump(matrix, 'evo_status', 'not_applicable', null, {notApplicable: true});
  } else if (evoActive) {
    if (!vehicle?.evo) gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'defect', 'export_missing_evo', null));
    if (vehicle?.evo && vehicle.evo.active_mode !== 'evo') {
      gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'defect', 'active_mode_not_exported', vehicle.evo.active_mode));
    }
    if (ctx.evoIncomplete) gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'missing_personal', 'evo_configuration_incomplete', null));
    if (evoLookup.reason) gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'stale_reference', String(evoLookup.reason), null));
    else if (!evoLookup.bundle) gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'stale_reference', 'evo_bundle_missing', null));
    else if (!vehicle?.evo?.provider) gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'stale_reference', 'evo_provider_unresolved', null));
    const evoGap = gaps.find((gap) => gap.metric === 'evo_status');
    if (evoGap) bump(matrix, 'evo_status', 'unavailable', evoGap.classification);
    else bump(matrix, 'evo_status', 'resolved', null);
    const archetype = vehicle?.evo?.archetype;
    if (archetype) {
      considerPerformance(gaps, matrix, car, vehicle, snapshot, ctx, endpoint, 'archetype', {
        value: archetype.value,
        availability: archetype.availability,
        provenance: archetype.availability === 'calculated' ? 'evo' : archetype.availability,
      });
    }
  } else if (config.active_mode !== 'standard') {
    gaps.push(makeGap(car, vehicle, endpoint, 'evo_status', 'defect', 'invalid_active_mode', config.active_mode));
    bump(matrix, 'evo_status', 'invalid', 'defect');
  } else {
    bump(matrix, 'evo_status', 'standard', null);
  }

  if (vehicle?.published_gold_max_reference?.withheld_due_to_disagreement === true) {
    gaps.push(makeGap(car, vehicle, endpoint, 'published_gold_max_reference', 'provider_conflict', 'withheld_due_to_disagreement', null));
    bump(matrix, 'published_gold_max_reference', 'withheld', 'provider_conflict');
  }

  for (const key of Object.keys(corrections.stale)) {
    gaps.push(makeGap(car, vehicle, endpoint, `correction_${key}`, 'stale_reference', 'correction_fingerprint_mismatch', null));
    bump(matrix, `correction_${key}`, 'stale', 'stale_reference');
  }

  return {
    gaps,
    matrix,
    cross: {
      endpoint: endpoint.reason,
      selected: endpoint.selectedProvider,
      hasReference: !!reference,
      calculationBlocked: provenance.calculation_blocked === true,
      conflicts: provenance.conflicts || 0,
      packageKind: vehicle?.package?.kind ?? null,
      completionKind: vehicle?.completion?.kind ?? null,
      evoActive,
      evoIncomplete: ctx.evoIncomplete,
      dynamicsProvenanceOmitted: {
        acceleration: primary.acceleration?.value != null && !primary.acceleration?.provenance,
        handling: primary.handling?.value != null && !primary.handling?.provenance,
        nitro: primary.nitro?.value != null && !primary.nitro?.provenance,
      },
      evoBundle: !!evoLookup.bundle,
      parts: parts.availability,
      blueprints: prints?.availability ?? 'unavailable',
      scheduleComplete: schedule.complete === true,
      scheduleConflict: schedule.conflicts === true,
      exactInvestment: money?.installed_credits != null && money?.remaining_credits != null,
      staleCorrections: Object.keys(corrections.stale).length,
    },
  };
}

function mergeMatrix(target, piece) {
  for (const [metric, row] of Object.entries(piece)) {
    if (!target[metric]) {
      target[metric] = {
        evaluated: 0, present: 0, missing: 0, not_applicable: 0,
        by_availability: {}, by_classification: {},
      };
    }
    const dest = target[metric];
    dest.evaluated += row.evaluated;
    dest.present += row.present;
    dest.missing += row.missing;
    dest.not_applicable += row.not_applicable;
    for (const [key, count] of Object.entries(row.by_availability)) {
      dest.by_availability[key] = (dest.by_availability[key] || 0) + count;
    }
    for (const [key, count] of Object.entries(row.by_classification)) {
      dest.by_classification[key] = (dest.by_classification[key] || 0) + count;
    }
  }
}

function increment(map, key) {
  const name = key == null || key === '' ? 'none' : String(key);
  map[name] = (map[name] || 0) + 1;
}

function buildPrioritySummary(gaps, unlocked) {
  const groups = new Map();
  for (const gap of gaps) {
    const key = `${gap.classification}\t${gap.reason}\t${gap.metric}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(gap);
  }
  const cohort = [];
  const exceptions = [];
  for (const rows of groups.values()) {
    const sample = rows[0];
    const entry = {
      classification: sample.classification,
      reason: sample.reason,
      metric: sample.metric,
      disposition: sample.disposition,
      priority: sample.priority,
      count: rows.length,
      share: unlocked ? Number((rows.length / unlocked).toFixed(4)) : 0,
    };
    if (rows.length >= COHORT_MIN) {
      cohort.push({
        ...entry,
        examples: rows.slice(0, 3).map((row) => ({car_id: row.car_id, name: row.name, class: row.class})),
      });
    } else {
      exceptions.push(...rows);
    }
  }
  const byPriority = (a, b) => a.priority - b.priority || b.count - a.count || a.metric.localeCompare(b.metric);
  cohort.sort(byPriority);
  exceptions.sort((a, b) => a.priority - b.priority || String(a.name).localeCompare(String(b.name)) || a.metric.localeCompare(b.metric));
  return {cohort_findings: cohort, exceptions: exceptions.slice(0, 80), exception_count: exceptions.length};
}

function countClassifications(gaps) {
  const byClassification = {};
  const byDisposition = {};
  for (const gap of gaps) {
    increment(byClassification, gap.classification);
    increment(byDisposition, gap.disposition);
  }
  return {by_classification: byClassification, by_disposition: byDisposition, gap_rows: gaps.length};
}

/**
 * Same pin rules as loadEvoVehicleRowFromCatalog, batched per release so the
 * unlocked cohort does not issue one catalog round-trip per car.
 */
async function warmEvoIndexFromDb(client, cars) {
  const {rows: pointerRows} = await client.query(
    `SELECT provider, release_id::text AS release_id FROM evo_reference_pointers ORDER BY provider`,
  );
  const pointers = new Map(pointerRows.map((row) => [row.provider, row.release_id]));
  const plans = [];
  const releaseKeys = new Map();
  const seen = new Set();
  for (const car of cars) {
    const carId = car?.raw?.carId;
    if (typeof carId !== 'string' || !carId || seen.has(carId)) continue;
    seen.add(carId);
    const pins = evoReleasePinsForCar(car);
    const sources = {};
    for (const source of EVO_SOURCE_PROVIDERS) {
      const provider = releaseProviderForSource(source);
      const pinnedRaw = pins[source] != null && pins[source] !== '' ? String(pins[source]) : null;
      const releaseId = pinnedRaw ?? pointers.get(provider) ?? null;
      sources[source] = {provider, releaseId, pinned: pinnedRaw != null, valid: releaseId == null || RELEASE_ID.test(String(releaseId))};
      if (releaseId != null) releaseKeys.set(`${provider}\t${releaseId}`, {provider, releaseId: String(releaseId)});
    }
    plans.push({carId, sources});
  }

  const releaseByKey = new Map();
  const vehiclesByKey = new Map();
  for (const [key, spec] of releaseKeys) {
    if (!RELEASE_ID.test(spec.releaseId)) {
      releaseByKey.set(key, null);
      vehiclesByKey.set(key, new Map());
      continue;
    }
    const {rows: [release]} = await client.query(
      `SELECT id, provider, version, sha256, imported_at
       FROM catalog_releases
       WHERE id = $1 AND provider = $2 AND kind = $3`,
      [spec.releaseId, spec.provider, EVO_RELEASE_KIND],
    );
    releaseByKey.set(key, release ?? null);
    const byCar = new Map();
    if (release) {
      const vehicles = await readEvoReleaseVehicles(client, release.id);
      for (const vehicle of vehicles) {
        if (typeof vehicle?.car_id === 'string' && vehicle.car_id) byCar.set(vehicle.car_id, vehicle);
      }
      console.error(`evo release ${release.provider}#${release.id} vehicles=${byCar.size}`);
    }
    vehiclesByKey.set(key, byCar);
  }

  const index = {};
  for (const plan of plans) {
    const bundles = {asec: null, a9garage: null};
    const unavailable = {};
    for (const source of EVO_SOURCE_PROVIDERS) {
      const spec = plan.sources[source];
      if (spec.releaseId == null) continue;
      const key = `${spec.provider}\t${spec.releaseId}`;
      if (!spec.valid || !releaseByKey.get(key)) {
        unavailable[source] = {release_id: String(spec.releaseId), reason: EVO_RELEASE_UNAVAILABLE};
        continue;
      }
      const release = releaseByKey.get(key);
      const vehicle = vehiclesByKey.get(key)?.get(plan.carId);
      if (!vehicle) {
        if (spec.pinned) unavailable[source] = {release_id: String(release.id), reason: EVO_RELEASE_VEHICLE_MISSING};
        continue;
      }
      bundles[source] = attachEvoReleaseIdentity(vehicle, release);
    }
    const row = assembleEvoVehicleRow(plan.carId, {...bundles, unavailable});
    if (row?.car_id === plan.carId) index[plan.carId] = row;
  }
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  return {
    source: 'db',
    rows: Object.keys(index).length,
    pointers: Object.fromEntries(pointers),
    releases_loaded: [...releaseByKey.values()].filter(Boolean).length,
  };
}

async function warmEvoIndexFromApi(cars, apiBase) {
  const api = String(apiBase).replace(/\/$/, '');
  const index = {};
  const seen = new Set();
  for (const car of cars) {
    const carId = car?.raw?.carId;
    if (typeof carId !== 'string' || !carId || seen.has(carId)) continue;
    seen.add(carId);
    const path = evoReferenceRequestPath(carId, evoReleasePinsForCar(car));
    try {
      const response = await fetch(api + path);
      if (!response.ok) continue;
      const body = await response.json();
      if (body?.status === 'ok' && body.row?.car_id === carId) index[carId] = body.row;
    } catch {
      /* optional API warm — DB remains the default */
    }
  }
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  return {source: 'api', rows: Object.keys(index).length, pointers: null, releases_loaded: null, api};
}

async function loadReadOnly(client, owner) {
  await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
  const guard = await client.query('SHOW default_transaction_read_only');
  if (guard.rows[0]?.default_transaction_read_only !== 'on') {
    throw new Error('PostgreSQL session did not stay read-only.');
  }
  await client.query('BEGIN READ ONLY');
  try {
    const identity = await client.query(
      `SELECT current_database() AS db, inet_server_port() AS server_port, current_user AS db_user`,
    );
    if (identity.rows[0]?.db !== 'garageledger') throw new Error('Connected database is not garageledger.');
    const fingerprint = await client.query(
      `SELECT id, revision::text AS revision, state,
              md5(state::text) AS state_md5,
              octet_length(state::text) AS utf8_bytes,
              pg_column_size(state) AS toast_bytes,
              CASE WHEN jsonb_typeof(state::jsonb->'cars') = 'array'
                   THEN jsonb_array_length(state::jsonb->'cars') END AS stored_car_count,
              (state::jsonb ? 'workspace_storage') AS has_workspace_storage_key,
              (state::jsonb->'workspace_storage') IS NOT NULL AS has_workspace_storage,
              (state::jsonb ? 'reference_pins') AS has_reference_pins_key,
              (state::jsonb->'reference_pins') IS NOT NULL AS has_reference_pins,
              jsonb_typeof(state::jsonb->'catalog') AS catalog_type
       FROM workspaces WHERE id = $1`,
      [owner],
    );
    if (!fingerprint.rows.length) throw new Error(`Workspace not found: ${owner}`);
    const row = fingerprint.rows[0];
    const stored = asState(row.state);
    const state = await expandDurableWorkspaceFromClient(client, stored);
    const pointers = await client.query(
      `SELECT provider, release_id::text AS release_id FROM evo_reference_pointers ORDER BY provider`,
    );
    const payloads = await client.query(
      `SELECT to_regclass('public.performance_catalog_payloads') IS NOT NULL AS has_008`,
    );
    const kinds = await client.query(
      `SELECT kind, count(*)::int AS n FROM catalog_releases GROUP BY kind ORDER BY kind`,
    );
    await client.query('COMMIT');
    await client.query('BEGIN READ ONLY');
    const after = await client.query(
      `SELECT revision::text AS revision, md5(state::text) AS state_md5 FROM workspaces WHERE id = $1`,
      [owner],
    );
    await client.query('COMMIT');
    return {
      identity: identity.rows[0],
      row,
      state,
      pointers: pointers.rows,
      has008: payloads.rows[0]?.has_008 === true,
      kinds: kinds.rows,
      unchanged: after.rows[0]?.state_md5 === row.state_md5 && after.rows[0]?.revision === row.revision,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

function assertMatrix(matrix, unlocked) {
  for (const metric of ALWAYS_METRICS) {
    const row = matrix[metric];
    if (!row) throw new Error(`Coverage matrix missing ${metric}.`);
    const total = row.present + row.missing + row.not_applicable;
    if (total !== unlocked) {
      throw new Error(`Coverage matrix ${metric} evaluated ${total}, expected ${unlocked}.`);
    }
  }
}

function csvEscape(value) {
  if (value == null) return '';
  const text = String(value);
  return /["\n\r,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildAuditCsv(gaps) {
  const columns = Object.freeze([
    'car_id', 'name', 'class', 'configuration', 'evo_active', 'metric',
    'classification', 'reason', 'disposition', 'priority',
    'provider_selection', 'selected_provider', 'detail',
  ]);
  const lines = [columns.join(',')];
  for (const gap of gaps) {
    lines.push(columns.map((column) => csvEscape(gap[column])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function parseCsvRow(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return cells;
}

function parseCsvCarIds(csvText) {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.length > 0);
  if (!lines.length) return [];
  const header = parseCsvRow(lines[0]);
  const index = header.indexOf('car_id');
  if (index < 0) throw new Error('Extended CSV is missing the car_id column.');
  const ids = [];
  for (let i = 1; i < lines.length; i += 1) {
    const carId = parseCsvRow(lines[i])[index];
    if (carId) ids.push(carId);
  }
  return ids;
}

function assertJsonCsvIdentityParity(vehicles, csvText) {
  const jsonIds = vehicles.map((vehicle) => vehicle?.identity?.car_id).filter((id) => typeof id === 'string' && id);
  const csvIds = parseCsvCarIds(csvText);
  if (jsonIds.length !== csvIds.length) {
    throw new Error(`JSON/CSV identity parity failed: json=${jsonIds.length} csv=${csvIds.length}`);
  }
  for (let i = 0; i < jsonIds.length; i += 1) {
    if (jsonIds[i] !== csvIds[i]) {
      throw new Error(`JSON/CSV identity parity failed at row ${i}: json=${jsonIds[i]} csv=${csvIds[i]}`);
    }
  }
  const unique = new Set(jsonIds);
  if (unique.size !== jsonIds.length) {
    throw new Error('JSON/CSV identity parity failed: duplicate car_id in export.');
  }
  return {matched: jsonIds.length, unique: unique.size, order: 'identical'};
}

function buildCoverageSummary(audit, identityParity) {
  const actionable = audit.classification_totals.by_disposition?.actionable || 0;
  const blueprintMissing = audit.coverage_matrix?.blueprints?.by_classification?.missing_personal || 0;
  return {
    schema: 'garageledger-unlocked-coverage-summary-1',
    audited_at: audit.audited_at,
    git_head: audit.git_head,
    revision: audit.revision,
    fingerprint_matches_readiness_package: audit.fingerprint_matches_readiness_package,
    fingerprint: {
      state_md5: audit.fingerprint.state_md5,
      evo_pointers: audit.fingerprint.evo_pointers,
      has_008: audit.fingerprint.has_008,
      legacy_embedded: audit.fingerprint.legacy_embedded,
    },
    roster: {
      unlocked: audit.roster.unlocked,
      expected_unlocked: audit.roster.expected_unlocked,
      roster_changed: audit.roster.roster_changed,
    },
    settings: {
      catalog_policy: audit.export_contract.catalog_policy,
      catalog_policy_source: audit.export_contract.catalog_policy_source,
      workspace_endpoint_pref: audit.export_contract.workspace_endpoint_pref,
      estimate_enabled: audit.export_contract.estimate_enabled,
      ui_preference_note: audit.export_contract.ui_preference_note,
      standard_extended_active: audit.standard_extended.active === true,
      flags: audit.flags,
    },
    identity_parity: identityParity,
    gap_rows: audit.classification_totals.gap_rows,
    by_classification: audit.classification_totals.by_classification,
    by_disposition: audit.classification_totals.by_disposition,
    non_blueprint_actionable: Math.max(0, actionable - blueprintMissing),
    blueprint_missing_personal: blueprintMissing,
    coverage: Object.fromEntries(
      ['top_speed', 'acceleration', 'handling', 'nitro', 'rank', 'rank_target', 'parts', 'upgrade_costs', 'blueprints', 'maximum_air_speed', 'corrected_real_air']
        .map((metric) => {
          const row = audit.coverage_matrix[metric];
          return [metric, row ? {
            present: row.present,
            missing: row.missing,
            by_availability: row.by_availability,
            by_classification: row.by_classification,
          } : null];
        }),
    ),
    stop_before_conversion: true,
  };
}

function publicSummary(audit) {
  return {
    schema: 'garageledger-unlocked-audit-summary-1',
    audited_at: audit.audited_at,
    git_head: audit.git_head,
    mode: 'read_only',
    port: 5556,
    wrote_workspace: false,
    workspace_unchanged_during_read: audit.workspace_unchanged_during_read,
    stop_before_conversion: true,
    owner: audit.owner,
    revision: audit.revision,
    fingerprint_matches_readiness_package: audit.fingerprint_matches_readiness_package,
    fingerprint: audit.fingerprint,
    roster: audit.roster,
    export_contract: audit.export_contract,
    analysis_versus_recovery: audit.analysis_versus_recovery,
    evo_index: {
      source: audit.evo_index.source,
      rows: audit.evo_index.rows,
      releases_loaded: audit.evo_index.releases_loaded,
      pointers: audit.evo_index.pointers,
    },
    standard_extended: audit.standard_extended,
    paths: audit.paths,
    flags: audit.flags,
    cross_check: audit.cross_check,
    classification_totals: audit.classification_totals,
    coverage_matrix: audit.coverage_matrix,
    identity_parity: audit.identity_parity,
    coverage_summary: audit.coverage_summary,
    cohort_findings: audit.priority_summary.cohort_findings.map((row) => ({
      classification: row.classification,
      reason: row.reason,
      metric: row.metric,
      disposition: row.disposition,
      priority: row.priority,
      count: row.count,
      share: row.share,
    })),
    exception_count: audit.priority_summary.exception_count,
  };
}

async function main() {
  const connection = assertRuntime();
  const owner = process.env.GL_AUDIT_OWNER_KEY || DEFAULT_OWNER;
  const policy = catalogPolicy();
  const pref = endpointPref();
  const estimateEnabled = process.env.GL_AUDIT_ESTIMATE === '1';
  const evoSource = process.env.GL_AUDIT_EVO_SOURCE === 'api' ? 'api' : 'db';
  const outDir = assertPrivateOut(process.env.GL_AUDIT_OUT || join(homedir(), 'GarageLedger-Backups', 'final-acceptance'));
  const summaryPath = join(repoRoot, 'docs', 'superpowers', 'evidence', 'stage-final-garage-audit', 'summary.json');
  if (relative(repoRoot, summaryPath).startsWith('..')) throw new Error('Summary path escaped the repository.');

  const client = new pg.Client({
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.user,
    password: connection.password,
    application_name: 'garage-unlocked-export-audit-ro',
    statement_timeout: 300000,
    connectionTimeoutMillis: 5000,
  });
  let loaded;
  let evoIndex;
  try {
    await client.connect();
    console.error(`read-only connect ${connection.host}:${connection.port} db=${connection.database}`);
    loaded = await loadReadOnly(client, owner);
    const picked = selectExportCars({scope: 'unlocked', cars: loaded.state?.cars || []});
    if (evoSource === 'api') {
      evoIndex = await warmEvoIndexFromApi(picked.cars, process.env.GL_AUDIT_API || 'http://127.0.0.1:8791');
    } else {
      evoIndex = await warmEvoIndexFromDb(client, picked.cars);
    }
    loaded.picked = picked;
  } finally {
    await client.end().catch(() => {});
  }

  try {
    const state = loaded.state;
    const cars = Array.isArray(state?.cars) ? state.cars : [];
    const unlocked = loaded.picked.cars;
    const catalog = selectCatalog(state.catalog, state.catalogViews, policy);
    const exportedAt = new Date().toISOString();
    console.error(`workspace revision=${loaded.row.revision} cars=${cars.length} unlocked=${unlocked.length} evo_rows=${evoIndex.rows}`);

    const vehicles = [];
    const gaps = [];
    const matrix = {};
    const cross = {
      provider_selection: {},
      selected_provider: {},
      package_kind: {},
      completion_kind: {},
      parts: {},
      blueprints: {},
      catalog_rows: 0,
      catalog_missing: 0,
      calculation_blocked: 0,
      cars_with_conflicts: 0,
      evo_active: 0,
      evo_incomplete_active: 0,
      evo_bundle_resolved: 0,
      upgrade_schedule_complete: 0,
      upgrade_schedule_conflict: 0,
      upgrade_exact: 0,
      stale_correction_rows: 0,
      cars_with_stale_corrections: 0,
      dynamics_provenance_omitted: {acceleration: 0, handling: 0, nitro: 0},
      dynamics_provenance_note: 'Resolved-performance dynamics rows do not carry a provenance string, so the export leaves acceleration, handling, and nitro provenance empty unless a manual or imported correction sets one. Rank and speed rows do carry provenance. Empty dynamics provenance is not counted as a per-car defect.',
    };
    const ids = new Map();
    for (let index = 0; index < unlocked.length; index += 1) {
      const car = unlocked[index];
      const id = car?.raw?.carId;
      if (typeof id === 'string' && id) ids.set(id, (ids.get(id) || 0) + 1);
      const vehicle = buildExportVehicle(car, catalog, {
        estimateEnabled,
        workspaceEndpointPref: pref,
        includeExtended: true,
        includeInvestment: true,
        includeBlueprints: true,
      });
      const snapshot = resolvePerformanceSnapshot(car, catalog, {
        surface: 'collection',
        estimateEnabled,
        workspaceEndpointPref: pref,
      });
      const audited = auditVehicle(car, vehicle, snapshot, catalog, policy, pref);
      vehicles.push(vehicle);
      gaps.push(...audited.gaps);
      mergeMatrix(matrix, audited.matrix);
      increment(cross.provider_selection, audited.cross.endpoint);
      increment(cross.selected_provider, audited.cross.selected);
      increment(cross.package_kind, audited.cross.packageKind);
      increment(cross.completion_kind, audited.cross.completionKind);
      increment(cross.parts, audited.cross.parts);
      increment(cross.blueprints, audited.cross.blueprints);
      if (audited.cross.hasReference) cross.catalog_rows += 1;
      else cross.catalog_missing += 1;
      if (audited.cross.calculationBlocked) cross.calculation_blocked += 1;
      if (audited.cross.conflicts > 0) cross.cars_with_conflicts += 1;
      if (audited.cross.evoActive) cross.evo_active += 1;
      if (audited.cross.evoIncomplete) cross.evo_incomplete_active += 1;
      if (audited.cross.evoBundle) cross.evo_bundle_resolved += 1;
      if (audited.cross.scheduleComplete) cross.upgrade_schedule_complete += 1;
      if (audited.cross.scheduleConflict) cross.upgrade_schedule_conflict += 1;
      if (audited.cross.exactInvestment) cross.upgrade_exact += 1;
      cross.stale_correction_rows += audited.cross.staleCorrections;
      if (audited.cross.staleCorrections > 0) cross.cars_with_stale_corrections += 1;
      if (audited.cross.dynamicsProvenanceOmitted.acceleration) cross.dynamics_provenance_omitted.acceleration += 1;
      if (audited.cross.dynamicsProvenanceOmitted.handling) cross.dynamics_provenance_omitted.handling += 1;
      if (audited.cross.dynamicsProvenanceOmitted.nitro) cross.dynamics_provenance_omitted.nitro += 1;
      if ((index + 1) % 50 === 0) console.error(`audited ${index + 1}/${unlocked.length}`);
    }

    assertMatrix(matrix, unlocked.length);
    gaps.sort((a, b) => a.priority - b.priority || String(a.name).localeCompare(String(b.name)) || a.metric.localeCompare(b.metric));
    const priority = buildPrioritySummary(gaps, unlocked.length);
    const duplicateCarIds = [...ids].filter(([, count]) => count > 1).map(([carId, count]) => ({car_id: carId, count}));

    const doc = buildExportDocument({
      vehicles,
      meta: {
        exported_at: exportedAt,
        scope: 'unlocked',
        source: 'durable',
        workspace_revision: Number(loaded.row.revision),
        workspace_id: loaded.row.id,
        include_extended: true,
        dirty: false,
      },
    });
    if (doc.schema !== EXPORT_SCHEMA || doc.scope !== 'unlocked' || doc.source !== 'durable' || doc.include_extended !== true) {
      throw new Error('Export document does not match the garageledger-export-1 unlocked contract.');
    }
    if (doc.vehicle_count !== unlocked.length) throw new Error('Export vehicle_count does not match the unlocked roster.');
    const csv = buildExportCsv(vehicles, {includeExtended: true});
    const header = csv.split('\n', 1)[0] || '';
    if (!header.includes('ground_top_speed_mph') || !header.includes('blueprint_balance') || !header.includes('investment_installed_credits')) {
      throw new Error('Extended CSV is missing Collection columns.');
    }

    const revision = Number(loaded.row.revision);
    const pointerMap = Object.fromEntries(loaded.pointers.map((row) => [row.provider, String(row.release_id)]));
    const legacyEmbedded = loaded.row.has_workspace_storage !== true
      && loaded.row.has_reference_pins !== true
      && loaded.row.catalog_type === 'object';
    const rosterChanged = unlocked.length !== EXPECTED_UNLOCKED;
    const fingerprint = {
      revision,
      state_md5: loaded.row.state_md5,
      utf8_bytes: Number(loaded.row.utf8_bytes),
      toast_bytes: Number(loaded.row.toast_bytes),
      stored_car_count: Number(loaded.row.stored_car_count),
      expanded_car_count: cars.length,
      legacy_embedded: legacyEmbedded,
      has_008: loaded.has008,
      evo_pointers: pointerMap,
      catalog_release_kinds: loaded.kinds,
      server_port: Number(loaded.identity.server_port),
      client_port: 5556,
    };
    const fingerprintMatches = revision === EXPECTED_REVISION
      && loaded.row.state_md5 === EXPECTED_MD5
      && Number(loaded.row.stored_car_count) === EXPECTED_CARS
      && unlocked.length === EXPECTED_UNLOCKED
      && legacyEmbedded
      && loaded.has008 === false
      && pointerMap['asec-evo'] === EXPECTED_POINTERS['asec-evo']
      && pointerMap['a9garage-evo'] === EXPECTED_POINTERS['a9garage-evo'];

    const active = cars.filter((car) => car?.active);
    const jsonPath = join(outDir, 'garageledger-export-1.json');
    const csvPath = join(outDir, 'garageledger-export-1-extended.csv');
    const auditPath = join(outDir, 'missing-data-audit.json');
    const auditCsvPath = join(outDir, 'missing-data-audit.csv');
    const coveragePath = join(outDir, 'coverage-summary.json');
    const identityParity = assertJsonCsvIdentityParity(vehicles, csv);
    const extendedStatus = standardExtendedLoaderStatus();
    const audit = {
      schema: 'garageledger-unlocked-audit-1',
      audited_at: exportedAt,
      git_head: gitHead(),
      mode: 'read_only',
      port: 5556,
      wrote_workspace: false,
      workspace_unchanged_during_read: loaded.unchanged === true,
      stop_before_conversion: true,
      owner: owner,
      revision,
      fingerprint_matches_readiness_package: fingerprintMatches,
      fingerprint,
      expected_fingerprint: {
        revision: EXPECTED_REVISION,
        cars: EXPECTED_CARS,
        unlocked: EXPECTED_UNLOCKED,
        state_md5: EXPECTED_MD5,
        evo_pointers: EXPECTED_POINTERS,
        has_008: false,
        legacy_embedded: true,
      },
      roster: {
        expected_unlocked: EXPECTED_UNLOCKED,
        unlocked: unlocked.length,
        roster_changed: rosterChanged,
        total_cars: cars.length,
        active: active.length,
        locked_active: active.filter((car) => car?.raw?.locked === true).length,
        inactive: cars.filter((car) => car?.active === false).length,
        duplicate_car_ids: duplicateCarIds.length,
      },
      export_contract: {
        schema: EXPORT_SCHEMA,
        scope: 'unlocked',
        source: 'durable',
        include_extended: true,
        include_investment: true,
        include_blueprints: true,
        catalog_policy: policy,
        catalog_policy_source: process.env.GL_AUDIT_CATALOG_POLICY ? 'env' : 'app_default_merged_strict',
        workspace_endpoint_pref: pref,
        estimate_enabled: estimateEnabled,
        ui_preference_note: 'Collection catalog policy and the standard endpoint preference live in browser localStorage, not in the durable workspace. This audit uses merged_strict and no workspace endpoint preference unless GL_AUDIT_CATALOG_POLICY or GL_AUDIT_ENDPOINT_PREF is set.',
        builder: 'buildExportVehicle',
        catalog_selector: 'selectCatalog',
      },
      analysis_versus_recovery: {
        produced: 'garageledger-export-1 personal analysis export (JSON + extended CSV) plus this missing-data audit',
        not_produced: 'garageledger-1 portable workspace backup, pg_dump, or re-import payload',
        analysis_note: 'This garageledger-export-1 document is a personal analysis export. It is not a full workspace recovery or re-import format. The product does not import it. Unknown values are null, not zero. Reference-only readings are not calculated absolutes.',
        recovery_note: 'Portable recovery remains a garageledger-1 workspace backup or a database dump. This run created neither, did not apply migration 008, did not enable storage flags, and did not write workspaces.',
        stop: 'Stop before personal conversion of tw5126 / fdd44f8b, flag enable, redeploy, and 008 apply.',
      },
      evo_index: evoIndex,
      standard_extended: {
        active: extendedStatus.active === true,
        classification: extendedStatus.active ? null : 'permission_gated',
        note: 'No attested Standard-extended document was activated. Export matches the app default: published gold-max-class absolutes stay inactive until reuse is authorized and attested. That gate is report-level, not one row per car.',
      },
      paths: {
        json: jsonPath,
        csv: csvPath,
        audit: auditPath,
        audit_csv: auditCsvPath,
        coverage_summary: coveragePath,
      },
      flags: {
        GL_DROP_DURABLE_CATALOG_MIRROR: process.env.GL_DROP_DURABLE_CATALOG_MIRROR === 'true',
        GL_WORKSPACE_PINS_ONLY: process.env.GL_WORKSPACE_PINS_ONLY === 'true',
      },
      cross_check: cross,
      classification_totals: countClassifications(gaps),
      coverage_matrix: matrix,
      identity_parity: identityParity,
      priority_summary: priority,
      gaps,
    };
    audit.coverage_summary = buildCoverageSummary(audit, identityParity);

    await mkdir(outDir, {recursive: true});
    await writeFile(jsonPath, serializeExportJson(doc), {mode: 0o600});
    await writeFile(csvPath, csv.endsWith('\n') ? csv : `${csv}\n`, {mode: 0o600});
    await writeFile(auditPath, JSON.stringify(audit, null, 2), {mode: 0o600});
    await writeFile(auditCsvPath, buildAuditCsv(gaps), {mode: 0o600});
    await writeFile(coveragePath, `${JSON.stringify(audit.coverage_summary, null, 2)}\n`, {mode: 0o600});

    const summary = publicSummary(audit);
    const summaryText = JSON.stringify(summary, null, 2);
    if (/"car_id"\s*:|"examples"\s*:/.test(summaryText)) {
      throw new Error('Refusing to write per-car identity into the in-repo summary.');
    }
    if (process.env.GL_AUDIT_SUMMARY !== '0') {
      await mkdir(join(repoRoot, 'docs', 'superpowers', 'evidence', 'stage-final-garage-audit'), {recursive: true});
      await writeFile(summaryPath, `${summaryText}\n`);
    }

    const stdout = {
      unlocked: unlocked.length,
      expected_unlocked: EXPECTED_UNLOCKED,
      roster_changed: rosterChanged,
      revision,
      state_md5: loaded.row.state_md5,
      fingerprint_matches_readiness_package: fingerprintMatches,
      workspace_unchanged_during_read: loaded.unchanged === true,
      evo_index_rows: evoIndex.rows,
      evo_index_source: evoIndex.source,
      gap_rows: gaps.length,
      classification_totals: audit.classification_totals.by_classification,
      cohort_findings: summary.cohort_findings,
      exception_count: priority.exception_count,
      identity_parity: identityParity,
      paths: {
        json: jsonPath,
        csv: csvPath,
        audit: auditPath,
        audit_csv: auditCsvPath,
        coverage_summary: coveragePath,
        summary: process.env.GL_AUDIT_SUMMARY === '0' ? null : summaryPath,
      },
      wrote_workspace: false,
    };
    console.log(JSON.stringify(stdout, null, 2));
    if (!loaded.unchanged) {
      console.error('WARNING: workspace revision or md5 changed between the export read and the post-check.');
    }
    if (rosterChanged) console.error(`ROSTER_CHANGED unlocked=${unlocked.length} expected=${EXPECTED_UNLOCKED}`);
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
