#!/usr/bin/env node
/**
 * Isolated HCI candidate refresh.
 *
 * Copies personal-garage → personal-garage-hci-accept through the local API,
 * applies an explicit ASEC-only candidate refresh, and asserts Auto coverage.
 * personal-garage, validation-rc1-276, and local are read for fingerprints and
 * never written.
 *
 *   node tools/hci_refresh_candidates_isolated.mjs
 *   GL_API_URL defaults to http://127.0.0.1:8787
 */
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {planBatch} from '../src/batch-config.js';
import {selectCatalog} from '../src/catalog-policy.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {
  applyCandidateRefresh,
  eligibleRefreshIds,
  planCandidateRefresh,
  summarizeRefreshPlan,
} from '../src/refresh-candidates.js';
import {authorizeWorkspaceCopy, previewWorkspaceCopy} from '../src/workspace-copy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.GL_API_URL || 'http://127.0.0.1:8787';
const SOURCE = 'personal-garage';
const DEST = 'personal-garage-hci-accept';
const VALIDATION = 'validation-rc1-276';
const LOCAL = 'local';
const PROTECTED = new Set([SOURCE, VALIDATION, LOCAL]);
const OUT_DIR = path.join(ROOT, 'private/hci-audit-2026-12-10');

/** Audit targets for ASEC-only Auto after an explicit refresh. */
const EXPECTED = {
  calculated: 263,
  tracker: 13,
  unavailable: 0,
  verified: 0,
  calculated_full5: 229,
  calculated_partial: 34,
  tracker_full5: 0,
  tracker_partial: 13,
};

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function assertWritableDestination(id) {
  if (id !== DEST || PROTECTED.has(id) || id === SOURCE || id === VALIDATION || id === LOCAL) {
    throw new Error(`Refusing to write workspace ${id}`);
  }
}

async function readJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = {error: text.slice(0, 200)};
    }
  }
  return {status: response.status, body};
}

async function readNamed(id) {
  return readJson(`${API}/dev/workspace/${encodeURIComponent(id)}`);
}

async function readLocal() {
  return readJson(`${API}/workspace`);
}

function snapshotOf(label, payload) {
  if (payload.status !== 200 || !payload.body?.state) {
    throw new Error(`${label} read failed (${payload.status}): ${payload.body?.error || 'no state'}`);
  }
  return {
    label,
    revision: String(payload.body.revision),
    fingerprint: fingerprint(payload.body.state),
    state: payload.body.state,
  };
}

function measureAuto(state, catalog) {
  const counts = {
    active: 0,
    active_locked: 0,
    calculated: 0,
    tracker: 0,
    unavailable: 0,
    verified: 0,
    calculated_full5: 0,
    calculated_partial: 0,
    tracker_full5: 0,
    tracker_partial: 0,
  };
  for (const car of state.cars || []) {
    if (!car?.active) continue;
    counts.active += 1;
    if (car.raw?.locked) counts.active_locked += 1;
    const resolution = resolveCollectionStats(car, {mode: 'Auto', catalog});
    switch (resolution.source) {
      case 'calculated':
        counts.calculated += 1;
        if (resolution.incomplete) counts.calculated_partial += 1;
        else counts.calculated_full5 += 1;
        break;
      case 'tracker':
        counts.tracker += 1;
        if (resolution.incomplete) counts.tracker_partial += 1;
        else counts.tracker_full5 += 1;
        break;
      case 'unavailable':
        counts.unavailable += 1;
        break;
      case 'verified':
        counts.verified += 1;
        break;
      case 'reference_stock':
      case 'reference_gold_max':
        throw new Error(`Auto mode returned reference source for ${car.raw?.carId}`);
      default: {
        const unknown = resolution.source;
        throw new Error(`Unexpected collection source: ${String(unknown)}`);
      }
    }
  }
  return counts;
}

function coverageDelta(measured) {
  const delta = {};
  for (const key of Object.keys(EXPECTED)) {
    delta[key] = measured[key] - EXPECTED[key];
  }
  return delta;
}

function coverageMismatches(measured) {
  return Object.keys(EXPECTED)
    .filter((key) => measured[key] !== EXPECTED[key])
    .map((key) => ({metric: key, expected: EXPECTED[key], measured: measured[key]}));
}

/** Read-only planBatch apply, used to compare the audit ceiling. Does not write. */
function coverageIfBatchApplied(state, catalog) {
  const plan = planBatch(state.cars, catalog);
  const rows = new Map(plan.map((row) => [row.id, row]));
  const simulated = {
    ...state,
    cars: state.cars.map((car) => {
      const row = rows.get(car.raw?.carId);
      if (!row || row.reason) return car;
      return {
        ...car,
        quickCandidate: {
          profile: row.profile,
          missing: row.missing,
          ...row.result,
          revision: car.revision,
          performanceOnly: !!row.performanceOnly,
        },
      };
    }),
  };
  const reasons = {};
  for (const row of plan) reasons[row.reason || 'eligible'] = (reasons[row.reason || 'eligible'] || 0) + 1;
  return {reasons, coverage: measureAuto(simulated, catalog)};
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function assertConfigurationUntouched(before, after) {
  if (before.cars.length !== after.cars.length) {
    throw new Error(`Car list length changed: ${before.cars.length} → ${after.cars.length}`);
  }
  const afterById = new Map(after.cars.map((car) => [car.raw.carId, car]));
  for (const car of before.cars) {
    const next = afterById.get(car.raw.carId);
    if (!next) throw new Error(`Missing car after refresh: ${car.raw.carId}`);
    if (next.revision !== car.revision) throw new Error(`Revision changed for ${car.raw.carId}`);
    if (next.status !== car.status) throw new Error(`Status changed for ${car.raw.carId}`);
    if (next.raw?.manualRank !== car.raw?.manualRank) throw new Error(`Manual rank changed for ${car.raw.carId}`);
    if (!sameJson(next.parts, car.parts)) throw new Error(`Parts changed for ${car.raw.carId}`);
    if (!sameJson(next.evoParts, car.evoParts)) throw new Error(`EVO parts changed for ${car.raw.carId}`);
    if (!sameJson(next.current, car.current)) throw new Error(`Verified stats changed for ${car.raw.carId}`);
    if (!sameJson(next.history, car.history)) throw new Error(`History changed for ${car.raw.carId}`);
    if (!sameJson(next.displayCapture, car.displayCapture)) throw new Error(`Tracker capture changed for ${car.raw.carId}`);
    if (!sameJson(next.configurationConfirmation, car.configurationConfirmation)) {
      throw new Error(`Confirmation changed for ${car.raw.carId}`);
    }
  }
  if (!sameJson(before.catalog, after.catalog)) throw new Error('Default catalog changed');
  if (!sameJson(before.catalogViews, after.catalogViews)) throw new Error('Catalog views changed');
}

function artworkReport(activeIds) {
  const dir = path.join(ROOT, 'private/image-registry');
  const authFile = path.join(dir, 'reuse_authorized.json');
  const mapFile = path.join(dir, 'a9-lite-map.json');
  let reuseAuthorized = false;
  if (fs.existsSync(authFile)) {
    try {
      reuseAuthorized = JSON.parse(fs.readFileSync(authFile, 'utf8'))?.reuse_authorized === true;
    } catch {
      reuseAuthorized = false;
    }
  }
  const mapIds = new Set();
  if (fs.existsSync(mapFile)) {
    const table = JSON.parse(fs.readFileSync(mapFile, 'utf8'))?.byCarId;
    if (table && typeof table === 'object' && !Array.isArray(table)) {
      for (const id of Object.keys(table)) mapIds.add(id);
    }
  }
  const missing = activeIds.filter((id) => !mapIds.has(id)).sort();
  return {
    reuse_authorized: reuseAuthorized,
    browser_display: 'placeholders',
    reason: 'The browser bundle cannot read private/image-registry. Collection and Compare render branded placeholders unless a caller passes an already-authorized registry, which the page does not.',
    private_map_entries: mapIds.size,
    active_with_map_entry: activeIds.filter((id) => mapIds.has(id)).length,
    active_without_map_entry: missing.length,
    active_missing_ids: missing,
  };
}

function writePrivateReport(report) {
  fs.mkdirSync(OUT_DIR, {recursive: true});
  fs.writeFileSync(path.join(OUT_DIR, 'isolated-refresh.json'), JSON.stringify(report, null, 2));
}

function publicCounts(measured) {
  return {
    active: measured.active,
    calculated: measured.calculated,
    tracker: measured.tracker,
    unavailable: measured.unavailable,
    verified: measured.verified,
    calculated_full5: measured.calculated_full5,
    calculated_partial: measured.calculated_partial,
    tracker_full5: measured.tracker_full5,
    tracker_partial: measured.tracker_partial,
  };
}

assertWritableDestination(DEST);

const health = await readJson(`${API}/health`);
if (health.status !== 200 || health.body?.mode !== 'local') {
  throw new Error(`Local API is not available at ${API} (status ${health.status})`);
}

const beforePersonal = snapshotOf(SOURCE, await readNamed(SOURCE));
const beforeValidation = snapshotOf(VALIDATION, await readNamed(VALIDATION));
const beforeLocal = snapshotOf(LOCAL, await readLocal());
const existingDest = await readNamed(DEST);
const destExists = existingDest.status === 200;
if (existingDest.status !== 200 && existingDest.status !== 404) {
  throw new Error(`Destination probe failed (${existingDest.status})`);
}
const destRevision = destExists ? String(existingDest.body.revision) : '0';

const preview = previewWorkspaceCopy(beforePersonal.state, {
  sourceId: SOURCE,
  destId: DEST,
  destExists,
  allowOverwrite: destExists,
});
if (!preview.ok) throw new Error(`Copy preview refused: ${preview.blockers.join(', ')}`);
const copy = authorizeWorkspaceCopy(beforePersonal.state, preview, {authorized: true, destId: DEST});
if (!copy.ok) throw new Error(`Copy refused: ${copy.reasons.join(', ')}`);

const catalog = selectCatalog(copy.state.catalog, copy.state.catalogViews, 'asec_only');
const catalogSize = Object.keys(catalog).length;
const beforeCoverage = measureAuto(copy.state, catalog);
const plan = planCandidateRefresh(copy.state.cars, catalog);
const summary = summarizeRefreshPlan(plan);
const refreshed = applyCandidateRefresh(copy.state, {catalog, ids: eligibleRefreshIds(plan)});
assertConfigurationUntouched(beforePersonal.state, refreshed);
const afterCoverage = measureAuto(refreshed, catalog);
const batchCeiling = coverageIfBatchApplied(beforePersonal.state, catalog);
const mismatches = coverageMismatches(afterCoverage);

const report = {
  generated_at: new Date().toISOString(),
  api: API,
  source: SOURCE,
  destination: DEST,
  policy: 'asec_only',
  refresh: 'planCandidateRefresh/applyCandidateRefresh',
  catalog_entries: catalogSize,
  destination_existed: destExists,
  destination_revision_before: destRevision,
  protected_revisions_before: {
    [SOURCE]: beforePersonal.revision,
    [VALIDATION]: beforeValidation.revision,
    [LOCAL]: beforeLocal.revision,
  },
  plan: summary,
  coverage_before: publicCounts(beforeCoverage),
  coverage_after: publicCounts(afterCoverage),
  expected: EXPECTED,
  delta: coverageDelta(afterCoverage),
  audit_targets_met: mismatches.length === 0,
  audit_mismatches: mismatches,
  plan_batch_ceiling: {
    note: 'Read-only planBatch on the untouched personal garage. Not written. Manual-rank cars with unknown parts use an empty missing map there; the Collection refresh planner fail-closes those cars.',
    reasons: batchCeiling.reasons,
    coverage: publicCounts(batchCeiling.coverage),
    matches_expected: coverageMismatches(batchCeiling.coverage).length === 0,
  },
  artwork: artworkReport(
    refreshed.cars.filter((car) => car.active).map((car) => car.raw.carId),
  ),
  wrote: false,
};

assertWritableDestination(DEST);
const saved = await fetch(`${API}/dev/workspace/${DEST}`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({revision: destRevision, state: refreshed}),
});
const savedBody = await saved.json().catch(() => ({}));
if (!saved.ok) {
  report.error = `Destination write failed (${saved.status}): ${savedBody.error || 'unknown'}`;
  writePrivateReport(report);
  throw new Error(report.error);
}

const afterPersonal = snapshotOf(SOURCE, await readNamed(SOURCE));
const afterValidation = snapshotOf(VALIDATION, await readNamed(VALIDATION));
const afterLocal = snapshotOf(LOCAL, await readLocal());
const persisted = snapshotOf(DEST, await readNamed(DEST));
const persistedCatalog = selectCatalog(persisted.state.catalog, persisted.state.catalogViews, 'asec_only');
const persistedCoverage = measureAuto(persisted.state, persistedCatalog);

const untouched = {
  [SOURCE]: afterPersonal.revision === beforePersonal.revision && afterPersonal.fingerprint === beforePersonal.fingerprint,
  [VALIDATION]: afterValidation.revision === beforeValidation.revision && afterValidation.fingerprint === beforeValidation.fingerprint,
  [LOCAL]: afterLocal.revision === beforeLocal.revision && afterLocal.fingerprint === beforeLocal.fingerprint,
};

report.wrote = true;
report.destination_revision_after = persisted.revision;
report.protected_revisions_after = {
  [SOURCE]: afterPersonal.revision,
  [VALIDATION]: afterValidation.revision,
  [LOCAL]: afterLocal.revision,
};
report.protected_untouched = untouched;
report.persisted_coverage = publicCounts(persistedCoverage);
report.persisted_delta = coverageDelta(persistedCoverage);
report.audit_targets_met = coverageMismatches(persistedCoverage).length === 0;
report.audit_mismatches = coverageMismatches(persistedCoverage);
writePrivateReport(report);

if (!untouched[SOURCE] || !untouched[VALIDATION] || !untouched[LOCAL]) {
  throw new Error(`Protected workspace changed: ${JSON.stringify(untouched)}`);
}
if (!report.audit_targets_met) process.exitCode = 2;

console.log(JSON.stringify({
  ok: true,
  audit_targets_met: report.audit_targets_met,
  destination: DEST,
  destination_revision: persisted.revision,
  protected_untouched: untouched,
  protected_revisions: report.protected_revisions_after,
  plan: summary,
  coverage_before: report.coverage_before,
  coverage_after: report.persisted_coverage,
  plan_batch_ceiling: report.plan_batch_ceiling.coverage,
  plan_batch_matches_expected: report.plan_batch_ceiling.matches_expected,
  artwork: {
    reuse_authorized: report.artwork.reuse_authorized,
    browser_display: report.artwork.browser_display,
    private_map_entries: report.artwork.private_map_entries,
    active_with_map_entry: report.artwork.active_with_map_entry,
    active_without_map_entry: report.artwork.active_without_map_entry,
    active_missing_ids: report.artwork.active_missing_ids,
  },
}, null, 2));
