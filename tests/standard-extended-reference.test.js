/**
 * Schema + permission-gated loader for garageledger-standard-extended-1.
 * Synthetic fixtures only — no private recovered provider values.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {
  STANDARD_EXTENDED_SCHEMA,
  validateStandardExtendedDocument,
  normalizeStandardExtendedDocument,
  lookupStandardExtendedVehicle,
  selectStandardExtendedProviderBundle,
  metricKmh,
  packageCompatibleForBoost,
  compareProviderMetrics,
} from '../src/standard-extended-reference.js';
import {
  activateStandardExtendedDocument,
  clearStandardExtendedDocument,
  getActiveStandardExtendedDocument,
  resolveStandardExtendedDocument,
  loadStandardExtendedFromLocalPath,
} from '../src/standard-extended-loader.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/standard-extended/synthetic-cohort.json');

function syntheticDoc() {
  return JSON.parse(readFileSync(FIXTURE, 'utf8'));
}

test('schema constant is garageledger-standard-extended-1', () => {
  assert.equal(STANDARD_EXTENDED_SCHEMA, 'garageledger-standard-extended-1');
});

test('validate accepts synthetic fixture without flipping reuse flags', () => {
  const doc = syntheticDoc();
  const result = validateStandardExtendedDocument(doc);
  assert.equal(result.ok, true);
  assert.equal(doc.reuse_authorized, false);
  assert.equal(doc.reuse_attested, false);
  assert.equal(doc.redistribution_authorized, false);
  assert.equal(doc.kind, 'synthetic_fixture');
});

test('validate rejects wrong schema and missing vehicles', () => {
  assert.equal(validateStandardExtendedDocument({schema: 'other'}).ok, false);
  assert.equal(validateStandardExtendedDocument({schema: STANDARD_EXTENDED_SCHEMA}).ok, false);
});

test('normalize indexes vehicles and preserves conflict metadata', () => {
  const normalized = normalizeStandardExtendedDocument(syntheticDoc());
  assert.equal(normalized.byCarId.size, 5);
  const conflict = normalized.byCarId.get('synth-provider-conflict');
  assert.equal(conflict.conflict_metadata.disagree_count, 5);
  assert.equal(conflict.providers.a9garage.metrics.maximum_air.value_kmh, 480);
  assert.equal(conflict.providers.asec.metrics.maximum_air.value_kmh, 500);
});

test('lookup + select honor explicit provider; strict agreement withholds disputed metrics', () => {
  const normalized = normalizeStandardExtendedDocument(syntheticDoc());
  const vehicle = lookupStandardExtendedVehicle(normalized, 'synth-provider-conflict');
  const a9 = selectStandardExtendedProviderBundle(vehicle, {
    preferredProvider: 'a9garage',
    agreementMode: 'prefer_saved',
  });
  assert.equal(a9.provider, 'a9garage');
  assert.equal(metricKmh(a9, 'maximum_air'), 480);

  const strict = selectStandardExtendedProviderBundle(vehicle, {
    preferredProvider: 'a9garage',
    agreementMode: 'strict_agreement',
  });
  assert.equal(metricKmh(strict, 'maximum_air'), null);
  assert.equal(strict.withheld_due_to_disagreement, true);
});

test('air-only vehicle exposes numeric air and dashed nitro modes', () => {
  const normalized = normalizeStandardExtendedDocument(syntheticDoc());
  const vehicle = lookupStandardExtendedVehicle(normalized, 'synth-air-only');
  const bundle = selectStandardExtendedProviderBundle(vehicle, {preferredProvider: 'a9garage'});
  assert.equal(metricKmh(bundle, 'maximum_air'), 555);
  assert.equal(bundle.metrics.normal_nitro.availability, 'dashed_unavailable');
  assert.equal(metricKmh(bundle, 'normal_nitro'), null);
});

test('nismo-like anomaly is not package-compatible for boost', () => {
  const normalized = normalizeStandardExtendedDocument(syntheticDoc());
  const vehicle = lookupStandardExtendedVehicle(normalized, 'synth-nismo-anomaly');
  const bundle = selectStandardExtendedProviderBundle(vehicle, {preferredProvider: 'a9garage'});
  assert.equal(metricKmh(bundle, 'normal_nitro'), 360);
  assert.equal(packageCompatibleForBoost(bundle), false);
});

test('compareProviderMetrics reports genuine disagreement without blending', () => {
  const normalized = normalizeStandardExtendedDocument(syntheticDoc());
  const vehicle = lookupStandardExtendedVehicle(normalized, 'synth-provider-conflict');
  const cmp = compareProviderMetrics(vehicle.providers.a9garage, vehicle.providers.asec);
  assert.ok(cmp.disagree_count >= 1);
  assert.ok(cmp.conflicts.some((c) => c.metric === 'maximum_air' && c.kind === 'genuine_provider_disagreement'));
});

test('activate refuses unauthorized non-synthetic documents', () => {
  clearStandardExtendedDocument();
  assert.throws(
    () => activateStandardExtendedDocument({
      schema: STANDARD_EXTENDED_SCHEMA,
      kind: 'recovered_private',
      reuse_authorized: false,
      reuse_attested: false,
      redistribution_authorized: false,
      vehicles: [],
    }),
    /refused|authorized|attested/i,
  );
  assert.equal(getActiveStandardExtendedDocument(), null);
});

test('activate allows synthetic fixture inject for CI without flipping reuse flags', () => {
  clearStandardExtendedDocument();
  const doc = syntheticDoc();
  activateStandardExtendedDocument(doc, {syntheticTestInject: true});
  const active = getActiveStandardExtendedDocument();
  assert.equal(active.release_id, 'synthetic-standard-extended-test-1');
  assert.equal(active.reuse_authorized, false);
  assert.equal(active.reuse_attested, false);
  clearStandardExtendedDocument();
});

test('activate allows fully authorized+attested documents', () => {
  clearStandardExtendedDocument();
  activateStandardExtendedDocument({
    schema: STANDARD_EXTENDED_SCHEMA,
    kind: 'authorized_release',
    release_id: 'auth-test',
    reuse_authorized: true,
    reuse_attested: true,
    redistribution_authorized: false,
    vehicles: [],
  });
  assert.equal(getActiveStandardExtendedDocument().release_id, 'auth-test');
  clearStandardExtendedDocument();
});

test('resolveStandardExtendedDocument prefers explicit options inject over active', () => {
  clearStandardExtendedDocument();
  const doc = syntheticDoc();
  activateStandardExtendedDocument(doc, {syntheticTestInject: true});
  const other = {...doc, release_id: 'synthetic-per-call-override'};
  const resolved = resolveStandardExtendedDocument({standardExtendedDocument: other});
  assert.equal(resolved.release_id, 'synthetic-per-call-override');
  clearStandardExtendedDocument();
});

test('local path loader refuses by default (no private activation)', () => {
  assert.throws(
    () => loadStandardExtendedFromLocalPath('/tmp/does-not-matter.json'),
    /refused|permission|authorized/i,
  );
});

test('per-call inject refuses recovered private docs without attestation', () => {
  clearStandardExtendedDocument();
  assert.throws(
    () => resolveStandardExtendedDocument({
      standardExtendedDocument: {
        schema: STANDARD_EXTENDED_SCHEMA,
        kind: 'recovered_private',
        reuse_authorized: false,
        reuse_attested: false,
        redistribution_authorized: false,
        vehicles: [],
      },
    }),
    /refused|attested|authorized/i,
  );
});

test('relabeling recovered bake as synthetic_fixture without ci_synthetic_allow is refused', () => {
  clearStandardExtendedDocument();
  assert.throws(
    () => resolveStandardExtendedDocument({
      standardExtendedDocument: {
        schema: STANDARD_EXTENDED_SCHEMA,
        kind: 'synthetic_fixture',
        release_id: 'synthetic-spoof',
        reuse_authorized: false,
        reuse_attested: false,
        redistribution_authorized: false,
        vehicles: [],
      },
    }),
    /refused|attested|authorized/i,
  );
});

test('normalize recomputes conflict disagree_count from metrics (ignores stale metadata)', () => {
  const doc = syntheticDoc();
  const vehicle = doc.vehicles.find((v) => v.car_id === 'synth-provider-conflict');
  vehicle.conflict_metadata = {disagree_count: 0, conflicts: []};
  const normalized = normalizeStandardExtendedDocument(doc);
  assert.ok(normalized.byCarId.get('synth-provider-conflict').conflict_metadata.disagree_count >= 1);
});
