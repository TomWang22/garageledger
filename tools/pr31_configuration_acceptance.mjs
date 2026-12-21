#!/usr/bin/env node
/**
 * PR #31 configuration acceptance — read-only tallies plus the Giulia matrix.
 *
 * Reads one workspace from PostgreSQL inside a READ ONLY transaction (SELECT only) and works on an
 * in-memory clone. Nothing is written to PostgreSQL. Results go to a private JSON file.
 *
 * Tallies are reported on separate axes and never merged into one "calculated" headline:
 *   - reference classification of the stored candidate (read-time, configuration-evidence.js)
 *   - Auto source distribution under ASEC-only (resolveCollectionStats)
 *   - metric completeness of what Auto shows
 *   - remaining-cost availability (independent of performance support)
 *   - candidate availability (revision-aligned / release-compatible), not a correctness metric
 *
 *   node tools/pr31_configuration_acceptance.mjs [--workspace personal-garage] [--expect-revision 4]
 */
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {selectCatalog} from '../src/catalog-policy.js';
import {
  compatibleQuickCandidate,
  resolveCollectionStats,
  revisionAlignedQuickCandidate,
} from '../src/collection-display.js';
import {confirmationStatus} from '../src/confirmation-provenance.js';
import {
  comparisonColumns,
  confirmConfiguration,
  draftFromCar,
  draftFromParts,
  presetDraft,
  previewConfiguration,
  remainingCost,
  setDraftValue,
} from '../src/configuration-editor.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence} from '../src/configuration-evidence.js';
import {metrics} from '../src/model.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS} from '../src/stock-config.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'private/hci-audit-2026-12-10/pr31-acceptance');
const GIULIA = 'alfa-romeo-giulia-gtam';
const POLICY = 'asec_only';
const STAT_KEYS = metrics.map(([key]) => key);
const PERFORMANCE_KEYS = STAT_KEYS.filter((key) => key !== 'rank');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function loadEnv() {
  const raw = readFileSync(resolve(ROOT, '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    const key = line.slice(0, i).trim();
    if (!(key in process.env)) process.env[key] = line.slice(i + 1).trim();
  }
}

const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const bump = (table, key, by = 1) => {
  table[key] = (table[key] || 0) + by;
};

async function readWorkspace(id) {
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
    await client.query('BEGIN READ ONLY');
    const {rows} = await client.query(
      `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
      [id],
    );
    if (!rows.length) {
      await client.query('COMMIT');
      throw new Error(`Workspace not found: ${id}`);
    }
    const state = await expandDurableWorkspaceFromClient(client, rows[0].state);
    await client.query('COMMIT');
    return {revision: rows[0].revision, state};
  } finally {
    client.release();
    await pool.end();
  }
}

function epicSlotsAtProfile(reference, profile) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  const epic = (profiles[profile] || profiles[String(profile)])?.epic;
  if (!epic) return null;
  return STOCK_PART_METRICS.reduce((sum, metric) => sum + (Number.isInteger(epic[metric]) ? epic[metric] : 0), 0);
}

function noAlignedReason(car, catalog) {
  if (!car.quickCandidate) return 'no_candidate';
  if (!revisionAlignedQuickCandidate(car)) return 'candidate_revision_stale';
  if (!catalog[car.raw.carId]) return 'reference_missing';
  return 'release_incompatible';
}

/** Stored-candidate classification. "No aligned candidate" covers revision and release gating. */
function classificationTally(cars, catalog) {
  const counts = {
    exact_reference_endpoint: 0,
    reference_profile_estimate: 0,
    installed_configuration_calculation: 0,
    no_aligned_candidate: 0,
    unsupported: 0,
  };
  const exactByEndpoint = {};
  const exactByConfirmation = {};
  const estimateByCompleteness = {};
  const unsupportedReasons = {};
  const noAlignedReasons = {};
  let estimateWithEipSlots = 0;
  let estimateRankShown = 0;
  for (const car of cars) {
    const reference = catalog[car.raw.carId];
    if (!compatibleQuickCandidate(car, catalog)) {
      counts.no_aligned_candidate += 1;
      bump(noAlignedReasons, noAlignedReason(car, catalog));
      continue;
    }
    const evidence = classifyCandidateEvidence(car, reference);
    switch (evidence.calculationEvidence) {
      case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
        counts.exact_reference_endpoint += 1;
        bump(exactByEndpoint, evidence.endpoint);
        bump(exactByConfirmation, evidence.confirmationProvenance.status);
        break;
      case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
        counts.reference_profile_estimate += 1;
        bump(estimateByCompleteness, evidence.configurationCompleteness);
        if ((epicSlotsAtProfile(reference, car.quickCandidate.profile) ?? 0) > 0) estimateWithEipSlots += 1;
        if (!car.quickCandidate.performanceOnly && car.quickCandidate.stats?.rank != null) estimateRankShown += 1;
        break;
      case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
        counts.installed_configuration_calculation += 1;
        break;
      case EVIDENCE_CLASSES.UNSUPPORTED:
        counts.unsupported += 1;
        for (const reason of evidence.reasons) bump(unsupportedReasons, reason);
        break;
      case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
      case null:
        throw new Error(`Aligned candidate without calculation evidence: ${car.raw.carId}`);
      default: {
        const unknown = evidence.calculationEvidence;
        throw new Error('Unknown evidence class: ' + unknown);
      }
    }
  }
  return {
    counts,
    exact_by_endpoint: exactByEndpoint,
    exact_by_confirmation: exactByConfirmation,
    estimate_by_completeness: estimateByCompleteness,
    estimate_with_eip_slots_at_selected_profile: estimateWithEipSlots,
    estimate_with_rank_shown: estimateRankShown,
    unsupported_reasons: unsupportedReasons,
    no_aligned_reasons: noAlignedReasons,
  };
}

const AUTO_SOURCES = ['verified', 'installed_calculation', 'reference_endpoint', 'tracker', 'reference_estimate', 'unavailable'];

/** Auto distribution in approved preference order, with metric completeness per source. */
function autoTally(cars, catalog) {
  const sources = Object.fromEntries(AUTO_SOURCES.map((key) => [key, {count: 0, full5: 0, partial: 0}]));
  const fieldPresent = Object.fromEntries(STAT_KEYS.map((key) => [key, 0]));
  let full5 = 0;
  let performance4 = 0;
  let noStats = 0;
  for (const car of cars) {
    const resolution = resolveCollectionStats(car, {mode: 'Auto', catalog});
    switch (resolution.source) {
      case 'verified':
      case 'installed_calculation':
      case 'reference_endpoint':
      case 'tracker':
      case 'reference_estimate':
      case 'unavailable':
        break;
      case 'reference_stock':
      case 'reference_gold_max':
        throw new Error(`Auto returned an explicit reference source for ${car.raw.carId}`);
      default: {
        const unknown = resolution.source;
        throw new Error('Unexpected collection source: ' + unknown);
      }
    }
    const row = sources[resolution.source];
    row.count += 1;
    if (resolution.incomplete) row.partial += 1;
    else row.full5 += 1;
    const stats = resolution.stats;
    if (!stats) {
      noStats += 1;
      continue;
    }
    for (const key of STAT_KEYS) if (typeof stats[key] === 'number') fieldPresent[key] += 1;
    if (STAT_KEYS.every((key) => typeof stats[key] === 'number')) full5 += 1;
    if (PERFORMANCE_KEYS.every((key) => typeof stats[key] === 'number')) performance4 += 1;
  }
  return {
    order: AUTO_SOURCES,
    sources,
    metric_completeness: {
      full5,
      performance4_all_present: performance4,
      no_stats: noStats,
      field_present: fieldPresent,
    },
  };
}

function remainingCostTally(cars, catalog) {
  const out = {credits_known: 0, credits_unknown: 0, parts_known: 0, reference_missing: 0};
  for (const car of cars) {
    const reference = catalog[car.raw.carId];
    if (!reference) {
      out.reference_missing += 1;
      continue;
    }
    const cost = remainingCost(car, reference);
    if (cost.credits == null) out.credits_unknown += 1;
    else out.credits_known += 1;
    if (cost.parts) out.parts_known += 1;
  }
  return out;
}

function candidateAvailability(cars, catalog) {
  let stored = 0;
  let aligned = 0;
  let compatible = 0;
  for (const car of cars) {
    if (car.quickCandidate) stored += 1;
    if (revisionAlignedQuickCandidate(car)) aligned += 1;
    if (compatibleQuickCandidate(car, catalog)) compatible += 1;
  }
  return {
    note: 'Availability only — a present candidate is not evidence that it describes installed parts.',
    stored,
    revision_aligned: aligned,
    revision_and_release_compatible: compatible,
  };
}

function round(value, digits = 3) {
  return typeof value === 'number' ? Number(value.toFixed(digits)) : value;
}

function roundStats(stats) {
  return stats ? Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, round(value)])) : null;
}

function resolutionSummary(resolution) {
  return {
    source: resolution.source,
    label: resolution.label,
    disclosure: resolution.disclosure ?? null,
    stats: roundStats(resolution.stats),
    manualRank: resolution.manualRank,
    provenance: resolution.provenance,
  };
}

function giuliaRow(state, catalog) {
  const car = state.cars.find((item) => item.active && item.raw.carId === GIULIA);
  if (!car) return null;
  const reference = catalog[GIULIA];
  const evidence = classifyCandidateEvidence(car, reference);
  return {
    carId: GIULIA,
    owned_stars: car.raw.star,
    selected_profile: car.raw.upgStar,
    parts: car.parts,
    manual_rank: car.raw.manualRank,
    revision: car.revision,
    classification: {
      class: evidence.calculationEvidence,
      completeness: evidence.configurationCompleteness,
      endpoint: evidence.endpoint,
      endpoint_profile: evidence.endpointProfile,
      installed_authorized: evidence.installedAuthorized,
      confirmation: evidence.confirmationProvenance.label,
      reasons: evidence.reasons,
    },
    auto: resolutionSummary(resolveCollectionStats(car, {mode: 'Auto', catalog})),
    calculated: resolutionSummary(resolveCollectionStats(car, {mode: 'Calculated', catalog})),
    tracker: resolutionSummary(resolveCollectionStats(car, {mode: 'Tracker', catalog})),
    comparisons: comparisonColumns(car, catalog, car.raw.upgStar).map((column) => ({
      key: column.key,
      label: column.label,
      note: column.note,
      stats: roundStats(column.stats),
    })),
    remaining_cost: remainingCost(car, reference),
  };
}

function check(list, name, ok, detail) {
  list.push({name, ok: !!ok, ...(detail === undefined ? {} : {detail})});
}

function allZeroDraft(profile) {
  return draftFromParts(
    Object.fromEntries(STOCK_PART_METRICS.map((metric) => [metric, Object.fromEntries(STOCK_PART_KINDS.map((kind) => [kind, 0]))])),
    profile,
  );
}

function presetOrThrow(kind, car, reference, profile) {
  const result = presetDraft(kind, {car, reference, profile});
  if (!result.ok) throw new Error(`Preset ${kind} refused: ${result.reason}`);
  return result.draft;
}

/** Giulia matrix + lifecycle on an in-memory clone. Never written anywhere. */
function giuliaMatrix(sourceState, catalog) {
  const state = structuredClone(sourceState);
  const before = fingerprint(state);
  const car = state.cars.find((item) => item.active && item.raw.carId === GIULIA);
  const reference = catalog[GIULIA];
  const goldMax = presetOrThrow('gold_max', car, reference, car.raw.upgStar);
  const maxEpic = Number(goldMax.values.top_speed.epic);
  const maxStage = Number(goldMax.values.top_speed.stage);
  const drafts = {
    unknown_parts: draftFromCar(car),
    explicit_zero_profile4: allZeroDraft(car.raw.upgStar),
    explicit_zero_stock_profile: allZeroDraft(0),
    no_eip: presetOrThrow('no_eip', car, reference, car.raw.upgStar),
    gold_max: goldMax,
    partial_eip: setDraftValue(goldMax, 'top_speed', 'epic', String(maxEpic - 1)),
    partial_eip_unknown_field: setDraftValue(goldMax, 'top_speed', 'epic', ''),
    arbitrary_stage: setDraftValue(goldMax, 'top_speed', 'stage', String(Math.max(0, maxStage - 3))),
  };
  const matrix = {};
  for (const [name, draft] of Object.entries(drafts)) {
    const preview = previewConfiguration(state, GIULIA, draft, catalog);
    matrix[name] = {
      valid: preview.validation.ok,
      errors: preview.validation.errors.map((error) => error.message),
      completeness: preview.completeness,
      changed: preview.diff?.changed ?? null,
      outcome: preview.plan?.outcome ?? null,
      label: preview.plan?.label ?? null,
      reason: preview.plan?.reason ?? null,
      writable: preview.plan?.writable ?? null,
      stats: roundStats(preview.plan?.stats),
      remaining_credits: preview.remaining?.credits ?? null,
      remaining_parts: preview.remaining?.parts ?? null,
    };
  }

  const checks = [];
  check(checks, 'previews_do_not_mutate_state', fingerprint(state) === before);
  check(checks, 'unknown_parts_is_estimate', matrix.unknown_parts.outcome === 'estimate' && matrix.unknown_parts.completeness === 'unknown');
  check(checks, 'unknown_parts_remaining_cost_unknown', matrix.unknown_parts.remaining_credits == null);
  check(checks, 'explicit_zero_at_profile4_unsupported', matrix.explicit_zero_profile4.outcome === 'unsupported'
    && PERFORMANCE_KEYS.every((key) => matrix.explicit_zero_profile4.stats[key] == null));
  check(checks, 'explicit_zero_remaining_cost_known', matrix.explicit_zero_profile4.remaining_credits != null);
  check(checks, 'explicit_zero_stock_profile_exact', matrix.explicit_zero_stock_profile.outcome === 'exact');
  check(checks, 'no_eip_exact_194_365', matrix.no_eip.outcome === 'exact' && Math.abs(matrix.no_eip.stats.top_speed_mph - 194.365) < 0.01);
  check(checks, 'gold_max_exact_195_111', matrix.gold_max.outcome === 'exact' && Math.abs(matrix.gold_max.stats.top_speed_mph - 195.111) < 0.01);
  check(checks, 'gold_max_remaining_zero', matrix.gold_max.remaining_credits === 0);
  for (const name of ['partial_eip', 'arbitrary_stage']) {
    check(checks, `${name}_unsupported_no_stats`, matrix[name].outcome === 'unsupported'
      && STAT_KEYS.every((key) => matrix[name].stats[key] == null));
  }
  check(checks, 'partial_eip_unknown_field_is_estimate', matrix.partial_eip_unknown_field.outcome === 'estimate'
    && matrix.partial_eip_unknown_field.completeness === 'partial');

  // Lifecycle on the clone: confirm gold-max with a fresh candidate, then change parts without one.
  const first = confirmConfiguration(state, GIULIA, drafts.gold_max, {catalog, writeCandidate: true});
  const afterGold = first.state.cars.find((item) => item.raw.carId === GIULIA);
  const goldAuto = resolveCollectionStats(afterGold, {mode: 'Auto', catalog});
  check(checks, 'confirm_original_state_untouched', fingerprint(state) === before);
  check(checks, 'confirm_single_revision_bump', first.revision === car.revision + 1);
  check(checks, 'confirm_fresh_exact_candidate', first.candidateWritten
    && classifyCandidateEvidence(afterGold, reference).calculationEvidence === EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT
    && afterGold.quickCandidate.evidenceClass === EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  check(checks, 'confirm_auto_shows_exact_endpoint', goldAuto.source === 'reference_endpoint'
    && Math.abs(goldAuto.stats.top_speed_mph - 195.111) < 0.01, resolutionSummary(goldAuto));
  check(checks, 'confirm_manual_rank_preserved', afterGold.raw.manualRank === car.raw.manualRank);
  check(checks, 'confirm_never_verified', afterGold.status !== 'verified');
  check(checks, 'confirm_raw_tracker_capture_preserved', JSON.stringify(afterGold.displayCapture) === JSON.stringify(car.displayCapture));

  const second = confirmConfiguration(first.state, GIULIA, drafts.partial_eip, {catalog, writeCandidate: true});
  const afterPartial = second.state.cars.find((item) => item.raw.carId === GIULIA);
  const staleEvidence = classifyCandidateEvidence(afterPartial, reference);
  const partialAuto = resolveCollectionStats(afterPartial, {mode: 'Auto', catalog});
  check(checks, 'parts_change_unsupported_writes_no_candidate', !second.candidateWritten && second.plan.outcome === 'unsupported');
  check(checks, 'parts_change_makes_candidate_stale', staleEvidence.reasons.includes('candidate_not_revision_aligned')
    && afterPartial.quickCandidate.revision === first.revision);
  check(checks, 'stale_candidate_not_shown_by_auto', !['reference_endpoint', 'installed_calculation', 'reference_estimate'].includes(partialAuto.source),
    resolutionSummary(partialAuto));

  const third = confirmConfiguration(second.state, GIULIA, drafts.gold_max, {catalog, writeCandidate: true});
  const afterRestore = third.state.cars.find((item) => item.raw.carId === GIULIA);
  check(checks, 'supported_again_fresh_candidate', third.candidateWritten
    && afterRestore.quickCandidate.revision === afterRestore.revision
    && classifyCandidateEvidence(afterRestore, reference).calculationEvidence === EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);

  let unchangedRefused = false;
  try {
    confirmConfiguration(state, GIULIA, drafts.unknown_parts, {catalog, writeCandidate: true});
  } catch (error) {
    unchangedRefused = /No configuration changes/.test(error.message);
  }
  check(checks, 'unchanged_draft_refused', unchangedRefused);

  return {matrix, checks, ok: checks.every((item) => item.ok)};
}

async function main() {
  const workspaceId = arg('workspace', 'personal-garage');
  const expectRevision = arg('expect-revision', workspaceId === 'personal-garage' ? '4' : null);
  const before = await readWorkspace(workspaceId);
  if (expectRevision && before.revision !== expectRevision) {
    throw new Error(`Expected ${workspaceId} revision ${expectRevision}, got ${before.revision}`);
  }
  const state = structuredClone(before.state);
  const catalog = selectCatalog(state.catalog, state.catalogViews, POLICY);
  const active = state.cars.filter((car) => car?.active);

  const report = {
    generated_at: new Date().toISOString(),
    workspace: workspaceId,
    revision: before.revision,
    state_fingerprint: fingerprint(before.state),
    policy: POLICY,
    catalog_entries: Object.keys(catalog).length,
    active_cars: active.length,
    classification: classificationTally(active, catalog),
    auto: autoTally(active, catalog),
    remaining_cost: remainingCostTally(active, catalog),
    candidate_availability: candidateAvailability(active, catalog),
    giulia: giuliaRow(state, catalog),
    giulia_matrix: giuliaRow(state, catalog) ? giuliaMatrix(state, catalog) : null,
  };

  const after = await readWorkspace(workspaceId);
  report.revision_after = after.revision;
  report.unchanged = after.revision === before.revision && fingerprint(after.state) === report.state_fingerprint;

  mkdirSync(OUT_DIR, {recursive: true});
  const outFile = resolve(OUT_DIR, `configuration-tallies-${workspaceId}.json`);
  writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    workspace: workspaceId,
    revision: before.revision,
    revision_after: after.revision,
    unchanged: report.unchanged,
    active_cars: report.active_cars,
    classification: report.classification,
    auto: report.auto,
    remaining_cost: report.remaining_cost,
    candidate_availability: report.candidate_availability,
    giulia: {
      classification: report.giulia?.classification,
      auto: report.giulia?.auto,
      calculated: report.giulia?.calculated,
      tracker: report.giulia?.tracker,
    },
    giulia_matrix_ok: report.giulia_matrix?.ok ?? null,
    giulia_matrix_failures: report.giulia_matrix?.checks.filter((item) => !item.ok) ?? [],
    out: outFile,
  }, null, 2));
  if (!report.unchanged) throw new Error(`${workspaceId} changed during a read-only run`);
  if (report.giulia_matrix && !report.giulia_matrix.ok) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
