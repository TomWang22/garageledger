/**
 * Stage I4a — DB-backed restore: remap pins by verified sha or register embedded trees.
 * Never consults evo_reference_pointers or live default performance pointers.
 * Registration stays disposable-gated via registerPerformanceCatalogRelease target.
 */
import {
  findPerformanceCatalogReleaseBySha,
  loadPerformanceCatalogRelease,
  registerPerformanceCatalogRelease,
} from './performance-catalog-store.mjs';
import {applyCatalogOverlays, providerRowContentSha256} from '../src/catalog-overlays.js';
import {
  catalogViewToPerformanceTree,
  classifyWorkspaceRestore,
  pinsFromRegisteredReleases,
  remapReferencePins,
  restoreSourceUrl,
  restoreVersionForSha,
  treeContentSha256,
  WorkspaceRestoreError,
} from '../src/workspace-reference-restore.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  hasEmbeddedCatalogTrees,
  hasReferencePins,
  isPinsV1,
  normalizeReferencePins,
} from '../src/workspace-reference-pins.js';

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function readStarMetric(row, stars, metric) {
  const profiles = row?.raw?.star_profiles ?? row?.star_profiles;
  const profile = profiles?.[stars] ?? profiles?.[String(stars)] ?? null;
  const value = profile?.stats?.[metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function viewKeyForProvider(baseProvider) {
  if (baseProvider === 'a9garage') return 'a9';
  if (baseProvider === 'asec') return 'asec';
  if (baseProvider === 'merged') return 'merged';
  return null;
}

/**
 * After cross-DB derive, release_id lineage can change provider-row hashes.
 * Rebind base_sha256 when the surgical oldValue still matches the rebuilt row.
 */
async function rebindCompatibleOverlayBases(views, overlays) {
  if (!isPlainObject(overlays)) return overlays;
  const next = {...overlays};
  for (const [carId, entry] of Object.entries(overlays)) {
    if (!isPlainObject(entry)) continue;
    const viewKey = viewKeyForProvider(entry.base_provider);
    const row = viewKey ? views?.[viewKey]?.[carId] : null;
    if (!isPlainObject(row)) continue;
    const surgical = entry.provenance?.surgical;
    if (!isPlainObject(surgical)) continue;
    const current = readStarMetric(row, surgical.stars, surgical.metric);
    if (current !== surgical.oldValue) continue;
    next[carId] = {
      ...entry,
      base_sha256: await providerRowContentSha256(row),
    };
  }
  return next;
}

async function applyOverlaysForRestore(views, overlays, catalog, mergedPolicy) {
  if (overlays == null) return {views, catalog, overlays};
  const rebound = await rebindCompatibleOverlayBases(views, overlays);
  const applied = await applyCatalogOverlays(views, rebound, catalog, mergedPolicy);
  return {
    views: applied.catalogViews,
    catalog: applied.catalog,
    overlays: rebound,
  };
}

/**
 * @param {boolean} [strictRestore]
 *   When true (explicit restore register path), corrupt/missing_payload fail closed
 *   as REFERENCE_RESTORE_CONFLICT. When false (ordinary save), treat as a miss so
 *   triad validateReferencePinsForSave can emit missing_release / corrupt_release.
 */
async function verifiedBySha(client, sha256, provider, strictRestore = false) {
  const hit = await findPerformanceCatalogReleaseBySha(client, {sha256, provider});
  if (hit.status === 'verified') {
    return {
      release_id: hit.release_id,
      sha256: hit.sha256,
      provider: hit.provider,
      version: hit.version,
    };
  }
  if (hit.status === 'corrupt' || hit.status === 'missing_payload') {
    if (strictRestore) {
      throw new WorkspaceRestoreError(
        'REFERENCE_RESTORE_CONFLICT',
        `Local performance release for ${provider} sha ${sha256} is ${hit.status}`,
        409,
      );
    }
    return null;
  }
  return null;
}

async function registerTree(client, provider, tree, target, expectedPinSha = null) {
  const sha256 = treeContentSha256(tree);
  if (expectedPinSha != null && expectedPinSha !== sha256) {
    throw new WorkspaceRestoreError(
      'REFERENCE_RESTORE_CONFLICT',
      `Recovery tree for ${provider} sha ${sha256} does not match backup pin sha ${expectedPinSha}`,
      409,
    );
  }
  const result = await registerPerformanceCatalogRelease(client, {
    provider,
    version: restoreVersionForSha(sha256),
    sourceUrl: restoreSourceUrl(provider, sha256),
    body: tree,
    expectedSha256: sha256,
  }, target, {inTransaction: true});
  if (result.status !== 'registered' && result.status !== 'already_registered') {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      `Failed to register ${provider} performance tree (${result.status})`,
      409,
    );
  }
  return {
    release_id: String(result.release_id),
    sha256: result.sha256,
    provider: result.provider || provider,
    version: result.version,
    status: result.status,
  };
}

/**
 * Resolve pins for a garageledger-1 snapshot inside the caller's transaction.
 * @param {import('pg').PoolClient} client
 * @param {object} state
 * @param {{registerTarget?: object|null}} [options]
 *   registerTarget: disposable register target (port 5556 + schema + allowDisposableWrite).
 *   Required only when local shas are missing and embedded trees must be registered.
 * @returns {Promise<object>} state with remapped/registered reference_pins
 */
export async function resolveWorkspaceReferencesForRestore(client, state, options = {}) {
  if (state == null) return state;
  const kind = classifyWorkspaceRestore(state);
  if (kind === 'passthrough') return state;
  if (kind === 'unrecoverable') {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'Backup has neither recoverable pins nor embedded catalog trees',
      409,
    );
  }

  const hasPins = isPinsV1(state) || hasReferencePins(state);
  const hasRecoveryTrees = isPlainObject(state.performance_release_trees?.asec)
    && isPlainObject(state.performance_release_trees?.a9);
  const hasTrees = hasEmbeddedCatalogTrees(state) || hasRecoveryTrees;
  const mergedPolicy = hasPins
    ? normalizeReferencePins(state.reference_pins).merged_policy
    : (state.reference_pins?.merged_policy || state.meta?.policy
      ? {id: state.meta?.policy || 'merged_strict', version: 1}
      : {id: 'merged_strict', version: 1});

  const strictRestore = options.registerTarget != null;

  if (hasPins) {
    const pins = normalizeReferencePins(state.reference_pins);
    const asecLocal = await verifiedBySha(
      client, pins.asec.sha256, pins.asec.provider, strictRestore,
    );
    const a9Local = await verifiedBySha(
      client, pins.a9.sha256, pins.a9.provider, strictRestore,
    );
    if (asecLocal && a9Local) {
      const remapped = remapReferencePins(pins, {asec: asecLocal, a9: a9Local});
      const idsUnchanged = String(remapped.asec.release_id) === String(pins.asec.release_id)
        && String(remapped.a9.release_id) === String(pins.a9.release_id);
      // Same-DB save: keep the caller's storage shape (pins-only stays pins-only;
      // dual-write keeps its embedded trees / overlays). Do not re-embed trees.
      if (idsUnchanged) {
        return {
          ...state,
          workspace_storage: state.workspace_storage || 'pins-v1',
          reference_pins: remapped,
        };
      }
      // Cross-DB remap (release ids changed): rebuild wire trees from verified
      // local bodies when available, then re-apply overlays.
      if (!hasTrees) {
        if (!strictRestore) {
          return {
            ...state,
            workspace_storage: state.workspace_storage || 'pins-v1',
            reference_pins: remapped,
          };
        }
        throw new WorkspaceRestoreError(
          'UNRECOVERABLE_REFERENCE',
          'Cross-database pin remap requires embedded catalog trees or recovery trees',
          409,
        );
      }
      const asecLoaded = await loadPerformanceCatalogRelease(client, remapped.asec);
      const a9Loaded = await loadPerformanceCatalogRelease(client, remapped.a9);
      if (asecLoaded.status !== 'verified' || a9Loaded.status !== 'verified') {
        throw new WorkspaceRestoreError(
          'REFERENCE_RESTORE_CONFLICT',
          'Remapped performance releases failed triad load/verify',
          409,
        );
      }
      let views = deriveCatalogViewsFromPerformanceTrees(
        asecLoaded.body,
        a9Loaded.body,
        remapped.merged_policy,
        {
          asecReleaseId: remapped.asec.release_id,
          a9ReleaseId: remapped.a9.release_id,
          asecVersion: asecLoaded.version ?? null,
          a9Version: a9Loaded.version ?? null,
        },
      );
      const over = await applyOverlaysForRestore(
        views,
        state.catalog_overlays,
        views.merged,
        remapped.merged_policy,
      );
      return {
        ...state,
        workspace_storage: state.workspace_storage || 'pins-v1',
        reference_pins: remapped,
        catalogViews: over.views,
        catalog: over.catalog,
        ...(over.overlays != null ? {catalog_overlays: over.overlays} : {}),
        performance_release_trees: {
          asec: structuredClone(asecLoaded.body),
          a9: structuredClone(a9Loaded.body),
        },
      };
    }
    // Partial local hit without trees: ordinary save → triad diagnostics;
    // explicit restore without trees → unrecoverable.
    if (!hasTrees) {
      if (!strictRestore) return state;
      throw new WorkspaceRestoreError(
        'UNRECOVERABLE_REFERENCE',
        'Backup pins reference missing local releases and embedded trees are absent',
        409,
      );
    }
  } else if (!hasTrees) {
    if (!strictRestore) return state;
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'Cannot restore pins-v1 workspace without pins or embedded trees',
      409,
    );
  }

  if (!options.registerTarget) {
    // Ordinary same-DB save (no restore register): leave pins alone so triad
    // validateReferencePinsForSave can fail closed (missing/corrupt) without
    // attempting disposable registration mid-CAS.
    return state;
  }

  const recovery = state.performance_release_trees;
  const views = state.catalogViews;
  const hasViewTrees = isPlainObject(views?.asec) && isPlainObject(views?.a9)
    && Object.keys(views.asec).length > 0 && Object.keys(views.a9).length > 0;
  if (!hasRecoveryTrees && !hasViewTrees) {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'Embedded performance_release_trees or catalogViews.asec/a9 required to register releases',
      409,
    );
  }
  // Prefer immutable recovery trees so personal overlays are never registered into payloads.
  if (!hasRecoveryTrees && state.catalog_overlays != null
    && isPlainObject(state.catalog_overlays) && Object.keys(state.catalog_overlays).length > 0) {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'Cannot register post-overlay catalogViews while catalog_overlays are present; recovery trees required',
      409,
    );
  }

  const asecTree = catalogViewToPerformanceTree(hasRecoveryTrees ? recovery.asec : views.asec);
  const a9Tree = catalogViewToPerformanceTree(hasRecoveryTrees ? recovery.a9 : views.a9);
  const expectedAsecSha = hasPins ? normalizeReferencePins(state.reference_pins).asec.sha256 : null;
  const expectedA9Sha = hasPins ? normalizeReferencePins(state.reference_pins).a9.sha256 : null;
  // Register both before mutating pins — failure leaves caller TX to roll back.
  const asecReg = await registerTree(
    client, 'asec', asecTree, options.registerTarget, expectedAsecSha,
  );
  const a9Reg = await registerTree(
    client, 'a9garage', a9Tree, options.registerTarget, expectedA9Sha,
  );

  const nextPins = pinsFromRegisteredReleases({asec: asecReg, a9: a9Reg}, mergedPolicy);
  let rebuilt = deriveCatalogViewsFromPerformanceTrees(
    asecTree,
    a9Tree,
    nextPins.merged_policy,
    {
      asecReleaseId: nextPins.asec.release_id,
      a9ReleaseId: nextPins.a9.release_id,
      asecVersion: asecReg.version ?? null,
      a9Version: a9Reg.version ?? null,
    },
  );
  const over = await applyOverlaysForRestore(
    rebuilt,
    state.catalog_overlays,
    rebuilt.merged,
    nextPins.merged_policy,
  );
  return {
    ...state,
    workspace_storage: 'pins-v1',
    reference_pins: nextPins,
    catalogViews: over.views,
    catalog: over.catalog,
    ...(over.overlays != null ? {catalog_overlays: over.overlays} : {}),
    performance_release_trees: {
      asec: structuredClone(asecTree),
      a9: structuredClone(a9Tree),
    },
  };
}

export {WorkspaceRestoreError};
