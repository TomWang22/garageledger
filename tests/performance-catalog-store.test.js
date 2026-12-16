/**
 * Stage I3b — normalize / fingerprint / target guards (no Postgres).
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  performanceCatalogContentSha256,
} from '../src/performance-catalog-release.js';
import {
  PerformanceCatalogError,
  OPERATOR_REGISTRATION_SCHEMA,
  normalizeDisposableRegistrationTarget,
  normalizeOperatorRegistrationTarget,
  normalizePerformanceRegistration,
  registrationSummary,
} from '../server/performance-catalog-store.mjs';

const fixture = (name) => JSON.parse(readFileSync(
  fileURLToPath(new URL(`./fixtures/performance-catalog/${name}`, import.meta.url)),
  'utf8',
));

test('canonical hash stable across key reorder of synthetic fixture', () => {
  const body = fixture('synthetic-asec-tree.json');
  const keys = Object.keys(body);
  const reordered = Object.fromEntries([...keys].reverse().map((k) => [k, body[k]]));
  assert.equal(performanceCatalogContentSha256(body), performanceCatalogContentSha256(reordered));
});

test('normalize rejects bad provider and forbids authorization-bearing provenance grants', () => {
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec-evo', version: 'v', sourceUrl: 'u', body: {a: 1},
    }),
    (e) => e instanceof PerformanceCatalogError && e.code === 'invalid_provider',
  );
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec',
      version: 'v1',
      sourceUrl: 'fixture://t',
      body: fixture('synthetic-asec-tree.json'),
      provenance: {redistribution_authorized: true, note: 'keep'},
    }),
    (e) => e instanceof PerformanceCatalogError && e.code === 'permission_metadata_forbidden',
  );
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec',
      version: 'v1',
      sourceUrl: 'fixture://t',
      body: fixture('synthetic-asec-tree.json'),
      provenance: {reuse_attested: true},
    }),
    (e) => e.code === 'permission_metadata_forbidden',
  );
  const normalized = normalizePerformanceRegistration({
    provider: 'asec',
    version: 'v1',
    sourceUrl: 'fixture://t',
    body: fixture('synthetic-asec-tree.json'),
    provenance: {
      redistribution_authorized: false,
      published_by: null,
      note: 'keep',
    },
  });
  assert.equal(normalized.provenance.reuse_attested, undefined);
  assert.equal(normalized.provenance.published_by, undefined);
  assert.equal(normalized.provenance.storage_registration_only, true);
  assert.equal(normalized.provenance.redistribution_authorized, false);
  assert.equal(normalized.provenance.note, 'keep');
  assert.equal(normalized.sha256, performanceCatalogContentSha256(normalized.body));
});

test('normalize merged requires lineage; expectedSha enforced', () => {
  const body = fixture('synthetic-a9-tree.json');
  const sha = performanceCatalogContentSha256(body);
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'merged', version: 'm1', sourceUrl: 'u', body,
    }),
    (e) => e.code === 'merged_lineage_required',
  );
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec', version: 'v', sourceUrl: 'u', body, expectedSha256: '0'.repeat(64),
    }),
    (e) => e.code === 'fingerprint_mismatch',
  );
  const ok = normalizePerformanceRegistration({
    provider: 'merged',
    version: 'm1',
    sourceUrl: 'u',
    body,
    expectedSha256: sha,
    provenance: {
      merged_lineage: {
        asec_sha256: performanceCatalogContentSha256(fixture('synthetic-asec-tree.json')),
        a9_sha256: sha,
        policy_id: 'merged_strict',
        policy_version: 1,
      },
    },
  });
  assert.equal(ok.sha256, sha);
  assert.equal(ok.provenance.merged_lineage.policy_id, 'merged_strict');
});

test('registrationSummary never retains body', () => {
  const summary = registrationSummary({status: 'registered', body: {secret: true}, sha256: 'abc'});
  assert.equal(Object.hasOwn(summary, 'body'), false);
  assert.equal(summary.sha256, 'abc');
});

test('disposable target: require explicit fields; reject public/protected even with allow flag', () => {
  assert.throws(
    () => normalizeDisposableRegistrationTarget({}),
    (e) => e.code === 'invalid_target',
  );
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5545, database: 'garageledger', schema: 'gl_tmp', allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target',
  );
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5544, database: 'garageledger', schema: 'gl_tmp', allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target',
  );
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5556, database: 'garageledger', schema: 'public', allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target' && /public/.test(e.message),
  );
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5556, database: 'garageledger', schema: 'gl_tmp_ok', allowDisposableWrite: false,
    }),
    (e) => e.code === 'authorization_required',
  );
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5557, database: 'garageledger', schema: 'gl_tmp_ok', allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target',
  );
  const ok = normalizeDisposableRegistrationTarget({
    port: 5556,
    database: 'garageledger',
    schema: 'gl_account_test_abc123',
    allowDisposableWrite: true,
  });
  assert.equal(ok.port, 5556);
  assert.equal(ok.schema, 'gl_account_test_abc123');
  assert.equal(ok.allowDisposableWrite, true);
});

test('operator target: public only with separate auth; disposable write flag cannot open it', () => {
  assert.equal(OPERATOR_REGISTRATION_SCHEMA, 'public');
  assert.throws(
    () => normalizeOperatorRegistrationTarget({}),
    (e) => e.code === 'invalid_target',
  );
  assert.throws(
    () => normalizeOperatorRegistrationTarget({
      port: 5556,
      database: 'garageledger',
      schema: 'public',
      confirmOperatorSchema: 'public',
      allowOperatorWrite: false,
    }),
    (e) => e.code === 'authorization_required',
  );
  assert.throws(
    () => normalizeOperatorRegistrationTarget({
      port: 5556,
      database: 'garageledger',
      schema: 'public',
      confirmOperatorSchema: 'public',
      allowOperatorWrite: true,
      allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target' && /allowDisposableWrite/.test(e.message),
  );
  assert.throws(
    () => normalizeOperatorRegistrationTarget({
      port: 5545,
      database: 'garageledger',
      schema: 'public',
      confirmOperatorSchema: 'public',
      allowOperatorWrite: true,
    }),
    (e) => e.code === 'forbidden_target',
  );
  assert.throws(
    () => normalizeOperatorRegistrationTarget({
      port: 5556,
      database: 'garageledger',
      schema: 'gl_tmp_ok',
      confirmOperatorSchema: 'gl_tmp_ok',
      allowOperatorWrite: true,
    }),
    (e) => e.code === 'forbidden_target' && /public/.test(e.message),
  );
  assert.throws(
    () => normalizeOperatorRegistrationTarget({
      port: 5556,
      database: 'garageledger',
      schema: 'public',
      confirmOperatorSchema: 'gl_tmp_ok',
      allowOperatorWrite: true,
    }),
    (e) => e.code === 'forbidden_target',
  );
  // Disposable path still refuses public even with write flag.
  assert.throws(
    () => normalizeDisposableRegistrationTarget({
      port: 5556,
      database: 'garageledger',
      schema: 'public',
      allowDisposableWrite: true,
    }),
    (e) => e.code === 'forbidden_target' && /public/.test(e.message),
  );
  const ok = normalizeOperatorRegistrationTarget({
    port: 5556,
    database: 'garageledger',
    schema: 'public',
    confirmOperatorSchema: 'public',
    allowOperatorWrite: true,
  });
  assert.equal(ok.kind, 'operator');
  assert.equal(ok.schema, 'public');
  assert.equal(ok.allowOperatorWrite, true);
});

test('normalize rejects invalid reference body and fingerprint mismatch', () => {
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec', version: 'v', sourceUrl: 'u', body: null,
    }),
    (e) => e.code === 'invalid_body',
  );
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec', version: 'v', sourceUrl: 'u', body: [1, 2],
    }),
    (e) => e.code === 'invalid_body',
  );
  const body = fixture('synthetic-asec-tree.json');
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec',
      version: 'v',
      sourceUrl: 'u',
      body,
      expectedSha256: '0'.repeat(64),
    }),
    (e) => e.code === 'fingerprint_mismatch',
  );
});
