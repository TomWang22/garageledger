/**
 * Disposable PG 5556 (isolated schema, dropped afterwards): the Stage F audit
 * runs read-only against a synthetic account workspace and leaves the revision,
 * fingerprint, and row counts unchanged. Synthetic fixtures only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {resolveAuditPlan, runAudit, workspaceFingerprint} from '../../tools/evo-personal-reconciliation-audit.mjs';
import {SHELBY_ID, goldParts, shelbyCar, shelbyReference} from '../helpers/evo-shelby-fixture.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;

function syntheticState() {
  const flagOnly = shelbyCar({evoConfiguration: null, raw: {carId: 'synthetic-flag', car: 'Synthetic flag'}});
  flagOnly.parts = goldParts();
  return {
    schema: 'garageledger-1',
    imports: [],
    catalog: {[SHELBY_ID]: shelbyReference(), 'synthetic-flag': {...shelbyReference(), car_id: 'synthetic-flag'}},
    cars: [shelbyCar(), flagOnly],
  };
}

test('read-only audit against an isolated account workspace', {skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556'}, async () => {
  const db = await createIsolatedSchema();
  try {
    const username = `evo_f_${randomBytes(4).toString('hex')}`;
    const {rows: [account]} = await db.pool.query(
      `INSERT INTO accounts (username, password_hash) VALUES ($1, 'synthetic-not-a-hash') RETURNING id`,
      [username],
    );
    const workspaceId = `account:${account.id}`;
    const state = syntheticState();
    await db.pool.query(`INSERT INTO workspaces (id, revision, state) VALUES ($1, 3, $2)`, [workspaceId, state]);
    const counts = async () => (await db.pool.query(
      `SELECT (SELECT revision::text FROM workspaces WHERE id = $1) AS revision,
              (SELECT updated_at FROM workspaces WHERE id = $1) AS updated_at,
              (SELECT count(*)::int FROM workspaces) AS workspaces`,
      [workspaceId],
    )).rows[0];
    const before = await counts();

    const plan = resolveAuditPlan(
      ['--audit', `--account=${username}`, `--schema=${db.schema}`, '--reference=none', '--no-write'],
      process.env,
    );
    const report = await runAudit(plan);
    assert.equal(report.target.operator_db, false);
    assert.equal(report.read_only.transaction_read_only, 'on');
    assert.equal(report.read_only.default_transaction_read_only, 'on');
    assert.equal(report.read_only.ended_with, 'ROLLBACK');
    assert.equal(report.workspace.revision, '3');
    assert.equal(report.workspace.fingerprint, workspaceFingerprint((await db.pool.query(
      'SELECT state FROM workspaces WHERE id = $1', [workspaceId],
    )).rows[0].state));
    assert.equal(report.post_check.unchanged, true);
    assert.equal(report.catalog_source, 'workspace_state');
    assert.equal(report.summary.cohort, 2);
    assert.equal(report.summary.eligibility.no_reference, 2);
    assert.ok(Object.values(report.mutations).every((value) => value === false));
    assert.deepEqual(await counts(), before);

    const dbReference = await runAudit(resolveAuditPlan(
      ['--audit', `--workspace-id=${workspaceId}`, `--schema=${db.schema}`, '--reference=db', '--no-write'],
      process.env,
    ));
    assert.equal(dbReference.reference.source, 'postgresql_releases');
    assert.equal(dbReference.reference.status, 'not_migrated');
    assert.deepEqual(await counts(), before);

    await assert.rejects(
      runAudit(resolveAuditPlan(['--audit', '--account=nobody_here', `--schema=${db.schema}`, '--no-write'], process.env)),
      /Account not found/,
    );
  } finally {
    await db.drop();
  }
});
