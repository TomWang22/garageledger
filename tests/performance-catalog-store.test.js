/**
 * Stage I3b — normalize / fingerprint helpers (no Postgres).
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

test('normalize rejects bad provider and strips attestation fields', () => {
  assert.throws(
    () => normalizePerformanceRegistration({
      provider: 'asec-evo', version: 'v', sourceUrl: 'u', body: {a: 1},
    }),
    (e) => e instanceof PerformanceCatalogError && e.code === 'invalid_provider',
  );
  const normalized = normalizePerformanceRegistration({
    provider: 'asec',
    version: 'v1',
    sourceUrl: 'fixture://t',
    body: fixture('synthetic-asec-tree.json'),
    provenance: {
      reuse_attested: true,
      published_by: 'nope',
      note: 'keep',
      redistribution_authorized: true,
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
