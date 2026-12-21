#!/usr/bin/env node
/**
 * Acceptance: selected upgrade-profile confirmation on validation-rc1-276.
 * Nine intermediate cars: EIP none_installed (zero applicable at profile).
 * Below-max Devel/Venom: EIP all_installed at profile 5 (acceptance tooling choice).
 * CLK GTR / C7.R not included. Acceptance provenance only — not personal approval.
 *
 *   node --env-file=.env tools/accept_selected_profile_confirm_276.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  expandDurableWorkspaceFromClient,
  projectDurableWorkspacePersistence,
} from '../server/expand-durable-workspace.mjs';
import {selectCatalog} from '../src/catalog-policy.js';
import {planSelectedProfileConfirmations} from '../src/garage-completion.js';
import {
  confirmSelectedProfiles,
  PROFILE_ACCEPTANCE_PROVENANCE,
  applicableEipSlotsThroughProfile,
} from '../src/selected-profile-config.js';
import {promoteAcceptanceToOperatorConfirmation} from '../src/confirmation-provenance.js';
import {investmentCoverage, investmentBreakdown, referenceProfileToMax} from '../src/analytics.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/selected-profile-confirm-acceptance-276.json');
const OWNER = 'validation-rc1-276';

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});

function eipChoice(car, ref) {
  const profile = car.raw.upgStar;
  const applicable = applicableEipSlotsThroughProfile(ref, profile);
  const sum = applicable ? Object.values(applicable).reduce((s, n) => s + (n || 0), 0) : null;
  if (sum === 0) return {eipState: 'none_installed', reason: 'catalog_zero_applicable_eip_at_profile'};
  // Below-max with applicable EIP: acceptance tooling explicitly chooses all_installed
  if (car.raw.star === profile && Number.isInteger(car.maxStars ?? ref?.max_stars)
    && profile < (car.maxStars ?? ref.max_stars)) {
    return {eipState: 'all_installed', reason: 'acceptance_explicit_all_installed_at_below_max_profile'};
  }
  return {eipState: 'unknown', reason: 'requires_operator_eip_choice'};
}

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const localBefore = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  const cur = await client.query(
    `SELECT revision::text AS revision, state FROM workspaces WHERE id=$1 FOR UPDATE`,
    [OWNER],
  );
  const stored = cur.rows[0].state;
  let state = await expandDurableWorkspaceFromClient(client, stored);
  const asec = selectCatalog(state.catalog, state.catalogViews, 'asec_only');
  const merged = selectCatalog(state.catalog, state.catalogViews, 'merged_strict');
  const a9 = selectCatalog(state.catalog, state.catalogViews, 'a9_only');

  let cars = state.cars.filter((c) => c.active && !c.raw?.locked);
  const beforePlan = planSelectedProfileConfirmations(cars, asec);
  const eligible = beforePlan.eligible;
  const selections = [];
  const manualEip = [];
  for (const row of eligible) {
    const car = cars.find((c) => c.raw.carId === row.id);
    const choice = eipChoice(car, asec[row.id]);
    if (choice.eipState === 'unknown') {
      manualEip.push({id: row.id, ...choice});
      continue;
    }
    selections.push({id: row.id, eipState: choice.eipState, profile: row.profile, reason: choice.reason});
  }

  const subset = selections.slice(0, 3);
  const subsetResult = confirmSelectedProfiles(state, subset, asec, {provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE});
  state = subsetResult.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  const remaining = selections.slice(3);
  const fullResult = confirmSelectedProfiles(state, remaining, asec, {provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE});
  state = fullResult.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  const confirmedIds = cars
    .filter((c) => c.configurationConfirmation?.kind === PROFILE_ACCEPTANCE_PROVENANCE)
    .map((c) => c.raw.carId);
  const idem = confirmSelectedProfiles(
    state,
    confirmedIds.map((id) => {
      const c = cars.find((x) => x.raw.carId === id);
      return {id, eipState: c.configurationConfirmation.eip_state, profile: c.configurationConfirmation.selected_profile};
    }),
    asec,
    {provenanceKind: PROFILE_ACCEPTANCE_PROVENANCE},
  );
  state = idem.state;
  cars = state.cars.filter((c) => c.active && !c.raw.locked);

  // Operator reconfirm smoke on subset only (does not claim personal approval for full cohort)
  const promoteSmoke = promoteAcceptanceToOperatorConfirmation(state, subset.map((s) => s.id));
  // Revert smoke promote for acceptance purity — keep acceptance tooling on validation slot
  // by not persisting promoteSmoke; only measure that promote works
  const promoteOk = promoteSmoke.promoted.length === subset.length
    && promoteSmoke.state.cars.filter((c) => subset.some((s) => s.id === c.raw.carId))
      .every((c) => c.configurationConfirmation?.kind === 'user_confirmed_selected_profile_configuration'
        && JSON.stringify(c.parts) === JSON.stringify(cars.find((x) => x.raw.carId === c.raw.carId)?.parts));

  const afterAsec = investmentCoverage(cars, asec);
  const afterMerged = investmentCoverage(cars, merged);
  const afterA9 = investmentCoverage(cars, a9);

  const sampleId = confirmedIds.find((id) => id === 'devel-sixteen') || confirmedIds[0];
  const sampleCar = state.cars.find((c) => c.raw.carId === sampleId);
  const sampleBreakdown = sampleCar ? investmentBreakdown(sampleCar, asec[sampleId]) : null;
  const sampleFuture = sampleCar ? referenceProfileToMax(asec[sampleId], sampleCar.configurationConfirmation?.selected_profile) : null;

  state.meta = {
    ...(state.meta || {}),
    selected_profile_confirm_acceptance_at: new Date().toISOString(),
    selected_profile_confirm_note: 'Acceptance-tooling selected-profile confirmations. Not personal operator approval.',
  };

  state = projectDurableWorkspacePersistence(stored, state);
  await client.query(
    `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
    [OWNER, JSON.stringify(state)],
  );
  const after = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id=$1`, [OWNER]);
  const localAfter = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id='local'`);
  await client.query('COMMIT');

  const report = {
    validation_revision_before: cur.rows[0].revision,
    validation_revision_after: after.rows[0].revision,
    local_untouched: localBefore.rows[0]?.revision === localAfter.rows[0]?.revision,
    local_revision: localAfter.rows[0]?.revision,
    eligible: eligible.length,
    selections,
    manual_eip_required: manualEip,
    subset: {confirmed: subsetResult.confirmed, rejected: subsetResult.rejected},
    full: {confirmed: fullResult.confirmed, rejected: fullResult.rejected, idempotent: idem.idempotent.length},
    coverage_asec: afterAsec,
    coverage_merged: afterMerged,
    coverage_a9: afterA9,
    sample_breakdown: sampleBreakdown,
    sample_future_to_max_credits: sampleFuture,
    operator_reconfirm_smoke_ok: promoteOk,
    deferred_not_included: ['mercedes-benz-clk-gtr', 'chevrolet-corvette-c7-r'],
    conditional_if_eleven: '227/276',
    conditional_if_eleven_plus_deferred: '229/276',
    actual_exact_asec: `${afterAsec.exact_installed_remaining_complete}/276`,
    independently_verified_current: cars.filter((c) => c.status === 'verified').length,
    note: 'Acceptance-tooling provenance only — not personal operator approval',
  };
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    eligible: eligible.length,
    confirmed: subsetResult.confirmed.length + fullResult.confirmed.length,
    rejected: fullResult.rejected.length + subsetResult.rejected.length,
    manual_eip: manualEip.length,
    exact_asec: report.actual_exact_asec,
    selected_profile: afterAsec.selected_profile_configuration_confirmed,
    promote_smoke_ok: promoteOk,
    local_untouched: report.local_untouched,
    validation_revision: after.rows[0].revision,
    out: OUT,
  }, null, 2));
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
