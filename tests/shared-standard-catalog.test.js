import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedStandardCatalogFromLoadedReleases} from '../src/shared-standard-catalog.js';
import {VENOM_ID, venomTree} from './fixtures/performance-catalog/venom-provider-row.js';

function loaded(provider, releaseId, version, body) {
  return {
    status: 'verified',
    release_id: String(releaseId),
    provider,
    version,
    sha256: 'a'.repeat(64),
    kind: 'performance',
    provenance: {kind: 'performance'},
    body,
  };
}

test('verified performance releases become the shared /catalog merge', () => {
  const catalog = sharedStandardCatalogFromLoadedReleases([
    loaded('asec', 44, 'asec-v', venomTree('asec', 41.77)),
    loaded('a9garage', 45, 'a9-v', venomTree('a9garage', 41.77)),
  ]);
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].car_id, VENOM_ID);
  assert.equal(catalog[0].provider, 'merged');
  assert.equal(catalog[0].raw.star_profiles[5].stats.nitro != null, true);
});

test('no verified performance releases leaves /catalog on the legacy table path', () => {
  assert.equal(sharedStandardCatalogFromLoadedReleases([]), null);
  assert.equal(sharedStandardCatalogFromLoadedReleases([
    {status: 'missing', release_id: '44', provider: 'asec'},
  ]), null);
});
