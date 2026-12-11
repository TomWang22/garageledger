import test from 'node:test';
import assert from 'node:assert/strict';
import * as policyPrefs from '../src/catalog-policy-pref.js';

const {
  catalogPolicyIdentity,
  catalogPolicyPrefKey,
  readCatalogPolicy,
  writeCatalogPolicy,
  catalogPolicyPrefUnset,
  shouldOfferAsecRecovery,
  garageHasAsecAlignedCandidates,
} = policyPrefs;

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    _map: map,
  };
}

test('pref keys are workspace-scoped', () => {
  assert.equal(catalogPolicyPrefKey('personal-garage'), 'garageledger.ui.catalogPolicy.v1:personal-garage');
  assert.equal(catalogPolicyPrefKey('validation-rc1'), 'garageledger.ui.catalogPolicy.v1:validation-rc1');
  assert.notEqual(catalogPolicyPrefKey('personal-garage'), catalogPolicyPrefKey('validation-rc1'));
});

test('read/write round-trip and invalid falls back to merged_strict', () => {
  const storage = memoryStorage();
  assert.equal(readCatalogPolicy('personal-garage', storage), 'merged_strict');
  assert.equal(catalogPolicyPrefUnset('personal-garage', storage), true);
  assert.equal(writeCatalogPolicy('asec_only', 'personal-garage', storage), 'asec_only');
  assert.equal(readCatalogPolicy('personal-garage', storage), 'asec_only');
  assert.equal(catalogPolicyPrefUnset('personal-garage', storage), false);
  assert.equal(writeCatalogPolicy('nope', 'personal-garage', storage), 'merged_strict');
  assert.equal(readCatalogPolicy('validation-rc1', storage), 'merged_strict');
});

test('workspace prefs do not leak across ids', () => {
  const storage = memoryStorage();
  writeCatalogPolicy('asec_only', 'personal-garage', storage);
  writeCatalogPolicy('a9_only', 'validation-rc1', storage);
  assert.equal(readCatalogPolicy('personal-garage', storage), 'asec_only');
  assert.equal(readCatalogPolicy('validation-rc1', storage), 'a9_only');
});

test('policy identity uses the stable identity for each workspace mode', () => {
  assert.equal(typeof catalogPolicyIdentity, 'function');
  assert.equal(catalogPolicyIdentity({
    workspaceId: null,
    accountUserId: 'fdd44f8b-123a-4997-b455-e47e9743ed88',
  }), 'account:fdd44f8b-123a-4997-b455-e47e9743ed88');
  assert.equal(catalogPolicyIdentity({
    workspaceId: null,
    localOwnerKey: 'account:local-owner',
  }), 'account:local-owner');
  assert.equal(catalogPolicyIdentity({
    workspaceId: 'validation-rc1',
    accountUserId: 'ignored-while-in-named-workspace',
    localOwnerKey: 'account:ignored',
  }), 'validation-rc1');
  assert.equal(catalogPolicyIdentity(), null);
});

test('ASEC recovery offer is personal-garage + unset + aligned candidates only', () => {
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'personal-garage',
    policyUnset: true,
    hasAsecAlignedCandidates: true,
  }), true);
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'personal-garage',
    policyUnset: false,
    hasAsecAlignedCandidates: true,
  }), false);
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'personal-garage-pr30',
    policyUnset: true,
    hasAsecAlignedCandidates: true,
  }), true);
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'validation-rc1',
    policyUnset: true,
    hasAsecAlignedCandidates: true,
  }), false);
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'personal-garage',
    policyUnset: true,
    hasAsecAlignedCandidates: false,
  }), false);
});

test('ASEC recovery offer supports account workspaces only when the pref is unset', () => {
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'account:fdd44f8b-123a-4997-b455-e47e9743ed88',
    policyUnset: true,
    hasAsecAlignedCandidates: true,
  }), true);
  assert.equal(shouldOfferAsecRecovery({
    workspaceId: 'account:fdd44f8b-123a-4997-b455-e47e9743ed88',
    policyUnset: false,
    hasAsecAlignedCandidates: true,
  }), false);
});

test('garageHasAsecAlignedCandidates requires revision match and asec release prefix', () => {
  assert.equal(garageHasAsecAlignedCandidates([
    {revision: 0, quickCandidate: {revision: 0, release: 'asec:live'}},
  ]), true);
  assert.equal(garageHasAsecAlignedCandidates([
    {revision: 1, quickCandidate: {revision: 0, release: 'asec:live'}},
  ]), false);
  assert.equal(garageHasAsecAlignedCandidates([
    {revision: 0, quickCandidate: {revision: 0, release: 'merged:x'}},
  ]), false);
});
