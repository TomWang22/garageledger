/**
 * Stage I3d — catalog_overlays validation / apply (synthetic Venom fixtures).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {
  applyCatalogOverlays,
  CatalogOverlayError,
  providerRowContentSha256,
  validateCatalogOverlays,
} from '../src/catalog-overlays.js';
import {calculateReferenceRank, sameStarFullyUpgradedRank} from '../src/reference-rank.js';
import {deriveCatalogViewsFromPerformanceTrees} from '../src/workspace-reference-pins.js';
import {VENOM_ID, venomTree} from './fixtures/performance-catalog/venom-provider-row.js';

async function venomViews(a9Nitro = 41.77) {
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', a9Nitro);
  return deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '1',
    a9ReleaseId: '2',
    asecVersion: 'v-asec',
    a9Version: 'v-a9',
  });
}

async function venomOverlayEntry(a9Nitro = 41.77) {
  const views = await venomViews(a9Nitro);
  const row = views.a9[VENOM_ID];
  const base_sha256 = await providerRowContentSha256(row);
  return {
    base_provider: 'a9garage',
    base_sha256,
    provenance: {
      kind: 'manual_correction',
      at: '2026-12-15T09:58:23.689Z',
      note: 'Synthetic Venom F5 A9 5★ nitro correction fixture',
      surgical: {
        stars: 5,
        metric: 'nitro',
        oldValue: 41.77,
        newValue: 41.09,
      },
    },
    engine: 'catalog-overlays-v1',
  };
}

test('validate rejects malformed / conflicting / bad field paths', async () => {
  assert.throws(
    () => validateCatalogOverlays({'x': {base_provider: 'asec'}}),
    (e) => e instanceof CatalogOverlayError && e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
  const entry = await venomOverlayEntry();
  assert.throws(
    () => validateCatalogOverlays({
      [VENOM_ID]: {
        ...entry,
        provenance: {
          ...entry.provenance,
          surgical: {...entry.provenance.surgical, metric: 'ground_top_speed'},
        },
      },
    }),
    (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
  assert.throws(
    () => validateCatalogOverlays({
      [VENOM_ID]: {
        ...entry,
        patch: {raw: {star_profiles: {5: {stats: {nitro: 40}}}}},
      },
    }),
    (e) => e.code === 'OVERLAY_CONFLICT',
  );
  assert.throws(
    () => validateCatalogOverlays({
      [VENOM_ID]: {
        base_provider: 'a9garage',
        base_sha256: entry.base_sha256,
        provenance: {kind: 'manual_correction'},
        patch: {raw: {star_profiles: {5: {stats: {nitro: '41.09'}}}}},
      },
    }),
    (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
  assert.throws(
    () => validateCatalogOverlays({
      [VENOM_ID]: {
        ...entry,
        base_provider: 'merged',
      },
    }),
    (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
  assert.throws(
    () => validateCatalogOverlays({
      [VENOM_ID]: {
        base_provider: 'a9garage',
        base_sha256: entry.base_sha256,
        provenance: {kind: 'manual_correction'},
        patch: {},
      },
    }),
    (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
  );
});

test('asec surgical rematches against a9 (not asec-vs-asec)', async () => {
  const views = await venomViews(41.77);
  const asecRow = views.asec[VENOM_ID];
  const base_sha256 = await providerRowContentSha256(asecRow);
  const result = await applyCatalogOverlays(views, {
    [VENOM_ID]: {
      base_provider: 'asec',
      base_sha256,
      provenance: {
        kind: 'manual_correction',
        surgical: {stars: 5, metric: 'nitro', oldValue: 41.77, newValue: 40.5},
      },
      engine: 'catalog-overlays-v1',
    },
  }, views.merged);
  assert.deepEqual(result.applied, [VENOM_ID]);
  assert.equal(result.catalogViews.asec[VENOM_ID].raw.star_profiles[5].stats.nitro, 40.5);
  assert.equal(result.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.77);
  const conflict = result.catalog[VENOM_ID].raw?.conflicts?.find(
    (c) => c.path === 'star_profiles.5.stats.nitro',
  );
  assert.ok(conflict);
  const sources = conflict.alternatives.map((a) => a.source);
  assert.ok(sources.some((s) => String(s).includes('asec')));
  assert.ok(sources.some((s) => String(s).includes('a9')));
});

test('apply Venom overlay: 41.77→41.09; EIP 0.96; 39.17/40.13/41.09; ranks 4889', async () => {
  const views = await venomViews(41.77);
  const entry = await venomOverlayEntry(41.77);
  const result = await applyCatalogOverlays(views, {[VENOM_ID]: entry}, views.merged);
  assert.deepEqual(result.applied, [VENOM_ID]);
  assert.deepEqual(result.stale, []);
  assert.equal(result.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
  assert.equal(result.catalogViews.asec[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.77);
  assert.equal(result.catalogViews.merged[VENOM_ID].raw.calculation_blocked, true);
  assert.equal(result.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.rank, 4889);
  // Unrelated metrics unchanged on both providers.
  assert.equal(result.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.acceleration, 79.99);
  assert.equal(result.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.handling, 47.87);
  assert.equal(result.catalogViews.asec[VENOM_ID].raw.star_profiles[5].stats.acceleration, 79.99);

  const zero = estimateCustomBuildStats({
    reference: result.catalog[VENOM_ID],
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: 'a9garage',
  });
  assert.equal(zero.ok, true);
  assert.ok(Math.abs(zero.attributes.nitro.estimatedStat - 39.17) < 1e-9);
  assert.ok(Math.abs(zero.attributes.nitro.estimatedPerEip - 0.96) < 1e-9);

  const one = estimateCustomBuildStats({
    reference: result.catalog[VENOM_ID],
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 1},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: 'a9garage',
  });
  assert.ok(Math.abs(one.attributes.nitro.estimatedStat - 40.13) < 1e-9);

  const two = estimateCustomBuildStats({
    reference: result.catalog[VENOM_ID],
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 2},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: 'a9garage',
  });
  assert.ok(Math.abs(two.attributes.nitro.estimatedStat - 41.09) < 1e-9);

  const installed = {
    top_speed: {stage: 12, common: 8, rare: 4, epic: 1},
    acceleration: {stage: 12, common: 8, rare: 4, epic: 0},
    handling: {stage: 12, common: 8, rare: 4, epic: 0},
    nitro: {stage: 12, common: 8, rare: 4, epic: 0},
  };
  assert.equal(sameStarFullyUpgradedRank(result.catalog[VENOM_ID], 5), 4889);
  const rank = calculateReferenceRank({
    reference: result.catalog[VENOM_ID],
    ownedStars: 5,
    installed,
    selectedProvider: 'a9garage',
  });
  assert.equal(rank.status, 'calculated');
  assert.equal(rank.predicted_rank, 4787);
});

test('stale base_sha256 withholds; already-corrected release needs no overlay', async () => {
  const views = await venomViews(41.77);
  const entry = await venomOverlayEntry(41.77);
  const stale = await applyCatalogOverlays(views, {
    [VENOM_ID]: {...entry, base_sha256: 'a'.repeat(64)},
  }, views.merged);
  assert.deepEqual(stale.stale, [VENOM_ID]);
  assert.deepEqual(stale.applied, []);
  assert.equal(stale.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.77);

  const correctedViews = await venomViews(41.09);
  const noOverlay = await applyCatalogOverlays(correctedViews, null, correctedViews.merged);
  assert.equal(noOverlay.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
  assert.deepEqual(noOverlay.applied, []);

  // Overlay targeting 41.77 against already-corrected 41.09 tree → stale (no double apply).
  const againstCorrected = await applyCatalogOverlays(correctedViews, {
    [VENOM_ID]: entry,
  }, correctedViews.merged);
  assert.deepEqual(againstCorrected.stale, [VENOM_ID]);
  assert.equal(againstCorrected.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
});

test('incompatible oldValue fails closed (not silent drop)', async () => {
  const views = await venomViews(41.77);
  const entry = await venomOverlayEntry(41.77);
  await assert.rejects(
    () => applyCatalogOverlays(views, {
      [VENOM_ID]: {
        ...entry,
        provenance: {
          ...entry.provenance,
          surgical: {...entry.provenance.surgical, oldValue: 40},
        },
      },
    }, views.merged),
    (e) => e instanceof CatalogOverlayError && e.code === 'OVERLAY_INCOMPATIBLE',
  );
});
