/**
 * Stage F: read-only personal EVO reconciliation audit tool (guards, fixture mode).
 * Synthetic fixtures only; no database.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {
  AUDIT_SCHEMA,
  HISTORICAL_BASELINE,
  buildAuditReport,
  referenceIndexFromDocument,
  resolveAuditPlan,
  runAudit,
  workspaceFingerprint,
  writePrivateReport,
} from '../tools/evo-personal-reconciliation-audit.mjs';
import {buildEvoReferenceDocument} from '../src/evo-reference.js';
import {
  SHELBY_ID,
  goldParts,
  shelbyBundle,
  shelbyCar,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

function syntheticState() {
  const flagOnly = shelbyCar({evoConfiguration: null, raw: {carId: 'synthetic-flag', car: 'Synthetic flag'}});
  flagOnly.parts = goldParts();
  return {
    schema: 'garageledger-1',
    imports: [],
    catalog: {[SHELBY_ID]: shelbyReference(), 'synthetic-flag': {...shelbyReference(), car_id: 'synthetic-flag'}},
    cars: [shelbyCar(), flagOnly, {...shelbyCar({raw: {carId: 'plain', evo: false}, evoConfiguration: null})}],
  };
}

function syntheticReferenceDoc() {
  return buildEvoReferenceDocument({asecVehicles: [shelbyBundle()], a9Vehicles: [], acquiredAt: 'fixture-t0'});
}

test('default action is a dry run with no database or file access', async () => {
  const plan = resolveAuditPlan([], {});
  assert.equal(plan.action, 'dry-run');
  assert.equal(plan.db, null);
  const out = await runAudit(plan);
  assert.equal(out.action, 'dry-run');
  assert.match(out.operator_runbook, /--confirm-readonly-operator-audit/);
});

test('port guards: 5544 always refused; non-5556 needs --account and the read-only confirmation', () => {
  assert.throws(() => resolveAuditPlan(['--audit', '--port=5544', '--account=a', '--confirm-readonly-operator-audit']), /Auction ETL/);
  assert.throws(() => resolveAuditPlan(['--audit', '--account=tw5126'], {GL_DB_PORT: '5545'}), /--confirm-readonly-operator-audit/);
  assert.throws(() => resolveAuditPlan(['--audit', '--confirm-readonly-operator-audit'], {GL_DB_PORT: '5545'}), /--account is required/);
  assert.throws(
    () => resolveAuditPlan(['--audit', '--account=a', '--workspace-id=x', '--confirm-readonly-operator-audit'], {GL_DB_PORT: '5545'}),
    /by --account only/,
  );
  const operator = resolveAuditPlan(['--audit', '--account=tw5126', '--confirm-readonly-operator-audit'], {GL_DB_PORT: '5545'});
  assert.equal(operator.db.port, 5545);
  assert.equal(operator.db.operatorDb, true);
  assert.throws(() => resolveAuditPlan(['--audit'], {GL_DB_PORT: '5556'}), /--account or --workspace-id/);
  const disposable = resolveAuditPlan(['--audit', '--workspace-id=account:x', '--schema=gl_tmp_1'], {GL_DB_PORT: '5556'});
  assert.equal(disposable.db.operatorDb, false);
  assert.equal(disposable.db.schema, 'gl_tmp_1');
  assert.throws(() => resolveAuditPlan(['--audit', '--account=a', '--schema=bad;drop'], {GL_DB_PORT: '5556'}), /Invalid --schema/);
});

test('argument validation rejects unknown flags and conflicting modes', () => {
  assert.throws(() => resolveAuditPlan(['--apply']), /Unknown flag --apply/);
  assert.throws(() => resolveAuditPlan(['--write=1']), /Unknown option --write/);
  assert.throws(() => resolveAuditPlan(['--audit', '--fixture=x.json']), /not both/);
  assert.throws(() => resolveAuditPlan(['--fixture=x.json', '--reference=db']), /requires --audit/);
  assert.throws(() => resolveAuditPlan(['positional']), /Unrecognized argument/);
});

test('report covers every requested axis and declares zero mutations', () => {
  const state = syntheticState();
  const report = buildAuditReport({
    state,
    revision: '4',
    catalog: state.catalog,
    catalogSource: 'fixture',
    referenceIndex: referenceIndexFromDocument(syntheticReferenceDoc()),
    referenceMeta: {source: 'document'},
    target: {source: 'fixture'},
  });
  assert.equal(report.schema, AUDIT_SCHEMA);
  assert.equal(report.workspace.revision, '4');
  assert.equal(report.workspace.fingerprint, workspaceFingerprint(state));
  assert.deepEqual(report.cohort_ids.sort(), [SHELBY_ID, 'synthetic-flag'].sort());
  const {summary} = report;
  for (const key of ['identity', 'capability', 'eligibility', 'gold_max', 'unlock', 'ownership', 'equipped', 'provider', 'calculable_tuned', 'unresolved']) {
    assert.ok(key in summary, key);
  }
  assert.equal(summary.calculable_tuned, 1);
  assert.equal(summary.unresolved, 1);
  assert.equal(summary.identity.reference_mapped, 1);
  assert.equal(summary.gold_max.recorded, 2);
  assert.ok(report.vehicles.every((row) => !('car' in row)), 'no raw car payload in the report');
  assert.deepEqual(report.historical_baseline, HISTORICAL_BASELINE);
  assert.ok(Object.values(report.mutations).every((value) => value === false));
});

test('fixture mode reads files without modifying them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-evo-audit-'));
  try {
    const wsFile = path.join(dir, 'workspace.json');
    const refFile = path.join(dir, 'reference.json');
    fs.writeFileSync(wsFile, JSON.stringify({revision: 9, state: syntheticState()}));
    fs.writeFileSync(refFile, JSON.stringify(syntheticReferenceDoc()));
    const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const before = [hash(wsFile), hash(refFile)];
    const report = await runAudit(resolveAuditPlan([`--fixture=${wsFile}`, `--reference=${refFile}`, '--no-write']));
    assert.equal(report.workspace.revision, '9');
    assert.equal(report.reference.source, 'document');
    assert.equal(report.reference.loaded_rows, 1);
    assert.equal(report.summary.cohort, 2);
    assert.deepEqual([hash(wsFile), hash(refFile)], before);

    const none = await runAudit(resolveAuditPlan([`--fixture=${wsFile}`, '--reference=none']));
    assert.equal(none.reference.source, 'none');
    assert.equal(none.summary.eligibility.no_reference, 2);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('reports are private (0600) and never written into the public tree', () => {
  const report = {generated_at: '2026-12-13T00:00:00.000Z'};
  assert.throws(() => writePrivateReport(path.resolve('docs'), report), /public tree/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-evo-audit-out-'));
  try {
    const file = writePrivateReport(dir, report);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('the audit tool imports no write paths', () => {
  const source = fs.readFileSync(new URL('../tools/evo-personal-reconciliation-audit.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE)\s/);
  assert.doesNotMatch(source, /publishEvoReleases|activateEvoRelease|rollbackEvoRelease|savePersonalState|confirmEvoGoldMax|recordEvoConfiguration/);
  assert.match(source, /default_transaction_read_only=on/);
  assert.match(source, /READ ONLY/);
  assert.match(source, /ROLLBACK/);
});
