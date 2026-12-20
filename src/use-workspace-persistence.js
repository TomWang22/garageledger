import {useCallback, useEffect, useRef, useState} from 'react';
import {localAccountRequestInit} from './local-account.js';
import {empty, ingest} from './model.js';
import {saveStatusChip, stableStringify} from './shell-chrome.js';
import {cacheWorkspaceLocally} from './workspace-browser-cache.js';
import {
  browserCacheWorkspaceState,
  createHttpPerformanceReleaseLoader,
  hydrateWorkspaceForClient,
  memoizePerformanceReleaseLoader,
  shouldKeepLocalHydrateCopy,
  workspaceNeedsReferenceExpand,
} from './workspace-client-hydrate.js';
import {assessReferenceMutationReadiness} from './workspace-concurrency-guards.js';
import {apiPathForWorkspace} from './workspace-slot.js';

/** @typedef {'loading'|'ready'|'empty'|'error'} GarageStatus */

/** Last server-acknowledged catalog fingerprint, or null when the server did not send one. */
export function readReferenceFingerprint(payload) {
  return typeof payload?.reference_fingerprint === 'string' && payload.reference_fingerprint
    ? payload.reference_fingerprint
    : null;
}

function readCachedState(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {state: empty(), hasCars: false};
    const parsed = JSON.parse(raw);
    // Sentinel written after an over-budget PG hydrate — not a usable garage cache.
    if (parsed?.__garageledger_browser_cache === 'skipped_over_budget') {
      return {state: empty(), hasCars: false};
    }
    const state = ingest(empty(), parsed, workspaceNeedsReferenceExpand(parsed) ? {allowPinsOnly: true} : undefined);
    return {state, hasCars: Array.isArray(state.cars) && state.cars.length > 0};
  } catch {
    return {state: empty(), hasCars: false};
  }
}

export function useWorkspacePersistence({apiBase, session, localOwner, workspaceId, storageKey, setNotice, onSessionExpired}) {
  const cached = useRef(null);
  if (!cached.current || cached.current.key !== storageKey) {
    cached.current = {key: storageKey, ...readCachedState(storageKey)};
  }
  const initial = cached.current;
  const [state, setState] = useState(initial.state);
  const [editGeneration, setGeneration] = useState(0);
  const [db, setDb] = useState({
    dbRevision: null,
    savedGen: null,
    referenceFingerprint: null,
    loading: true,
  });
  const [busy, setBusy] = useState(false);
  const [garageStatus, setGarageStatus] = useState(
    /** @type {GarageStatus} */ (initial.hasCars ? 'ready' : 'loading'),
  );
  const [garageError, setGarageError] = useState(/** @type {string|null} */ (null));
  const [hydrateMeta, setHydrateMeta] = useState(null);
  const [lastDurableState, setLastDurableState] = useState(null);
  const latest = useRef();
  latest.current = {state, editGeneration};
  const savedGenRef = useRef(/** @type {number|null} */ (null));
  // An old hydration response must not overwrite edits or a later delete/inspect acknowledgement.
  const epoch = useRef(0);
  const hasUsableCache = useRef(initial.hasCars);

  function retainDurable(next) {
    setLastDurableState(next == null ? null : structuredClone(next));
  }

  const runHydrate = useCallback(async () => {
    const path = localOwner ? '/workspace' : !session && workspaceId ? apiPathForWorkspace(workspaceId) : null;
    if (!path) {
      setDb((s) => ({...s, loading: false}));
      setGarageStatus(hasUsableCache.current ? 'ready' : (latest.current.state.cars?.length ? 'ready' : 'empty'));
      return;
    }
    const label = localOwner ? 'Your account garage' : `Workspace ${workspaceId}`;
    const started = epoch.current;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lsHit = hasUsableCache.current;
    const localSnapshot = latest.current.state;
    const localGen = latest.current.editGeneration;
    const dirtyLocal = localGen > 0 && localGen !== savedGenRef.current;
    if (!lsHit && !dirtyLocal) {
      setGarageStatus('loading');
      setGarageError(null);
    }
    setDb((s) => ({...s, loading: true}));
    try {
      const r = await fetch(apiBase + path, localOwner ? localAccountRequestInit() : undefined);
      if (r.status === 401 && localOwner) {
        if (epoch.current === started) onSessionExpired?.();
        return;
      }
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      const bodyText = await r.text();
      const bytes = bodyText.length;
      const d = JSON.parse(bodyText);
      if (epoch.current !== started) return;
      if (!d.state) {
        retainDurable(null);
        setDb({dbRevision: null, savedGen: null, referenceFingerprint: readReferenceFingerprint(d), noServerCopy: true, loading: false});
        savedGenRef.current = null;
        // Prefer the in-memory working copy over LS-only flags. Over-budget
        // hydrates leave cars in memory with hasUsableCache=false; never wipe them.
        const memoryCars = latest.current.state.cars?.length ?? 0;
        if (memoryCars > 0 || hasUsableCache.current) {
          setGarageStatus(memoryCars > 0 ? 'ready' : 'empty');
        } else {
          setState(empty());
          setGarageStatus('empty');
        }
        setHydrateMeta({
          ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
          bytes,
          lsHit,
          quotaCached: false,
          noServerCopy: true,
          keptMemory: memoryCars > 0,
        });
        return;
      }
      const loadRelease = memoizePerformanceReleaseLoader(createHttpPerformanceReleaseLoader({
        apiBase,
        requestInit: localOwner ? localAccountRequestInit() : undefined,
      }));
      const hydratedState = await hydrateWorkspaceForClient(d.state, loadRelease);
      const validated = ingest(empty(), hydratedState);
      let comparableLocal = localSnapshot;
      if (workspaceNeedsReferenceExpand(localSnapshot)) {
        comparableLocal = ingest(empty(), await hydrateWorkspaceForClient(localSnapshot, loadRelease));
      }
      // Always fetch PG, but never clobber unsaved browser work or a cold LS
      // working copy that still differs from the server revision.
      if (shouldKeepLocalHydrateCopy({
        localSnapshot,
        comparableLocal,
        validated,
        dirtyLocal,
        lsHit,
      })) {
        retainDurable(validated);
        setState(comparableLocal);
        setDb({dbRevision: d.revision ?? null, savedGen: null, referenceFingerprint: readReferenceFingerprint(d), loading: false});
        savedGenRef.current = null;
        setGarageError(null);
        setGarageStatus(comparableLocal.cars?.length ? 'ready' : 'empty');
        setHydrateMeta({
          ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
          bytes,
          lsHit,
          quotaCached: false,
          keptLocal: true,
          cars: comparableLocal.cars?.length ?? 0,
        });
        setNotice(`${label} differs from the browser working copy — kept local unsaved work. Save to PostgreSQL to publish.`);
        return;
      }
      // PG-authoritative workspaces: skip full-payload LS writes that clearly
      // exceed the browser-cache budget instead of repeatedly quota-failing.
      const cache = cacheWorkspaceLocally(
        storageKey,
        browserCacheWorkspaceState(workspaceNeedsReferenceExpand(d.state) ? d.state : validated),
      );
      const quotaCached = cache.ok;
      // LS optimistic recovery only when the full payload was cached. In-memory
      // cars remain the session working copy even when the write was skipped.
      hasUsableCache.current = quotaCached && validated.cars.length > 0;
      setState(validated);
      retainDurable(validated);
      setGeneration(0);
      savedGenRef.current = 0;
      setDb({dbRevision: d.revision ?? null, savedGen: 0, referenceFingerprint: readReferenceFingerprint(d), loading: false});
      setGarageError(null);
      setGarageStatus(validated.cars.length > 0 ? 'ready' : 'empty');
      const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      setHydrateMeta({
        ms,
        bytes,
        lsHit,
        quotaCached,
        cacheSkipped: cache.skipped,
        cacheReason: cache.reason,
        cacheBytes: cache.bytes,
        cars: validated.cars.length,
      });
      if (quotaCached) {
        setNotice(`${label} loaded from PostgreSQL${localOwner ? '' : ' (local untouched)'}.`);
      } else if (cache.skipped && cache.reason === 'over_budget') {
        setNotice(`${label} loaded from PostgreSQL into memory — workspace exceeds browser-cache budget (${cache.bytes} B); use Save to PostgreSQL / private backup.`);
      } else {
        setNotice(`${label} loaded from PostgreSQL into memory — browser storage quota exceeded; use Save to PostgreSQL / private backup.`);
      }
    } catch (e) {
      if (epoch.current !== started) return;
      const message = e?.message || String(e);
      setDb((s) => ({...s, loading: false}));
      if (hasUsableCache.current || latest.current.state.cars?.length) {
        setGarageStatus('ready');
        setGarageError(null);
        setNotice(`${label} load failed (kept browser copy): ${message}`);
      } else {
        setGarageStatus('error');
        setGarageError(message);
        setNotice(`${label} load failed: ${message}`);
      }
      setHydrateMeta({
        ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
        bytes: null,
        lsHit,
        quotaCached: false,
        error: message,
      });
    }
  }, [apiBase, localOwner, workspaceId, storageKey, session, onSessionExpired, setNotice]);

  useEffect(() => {
    const started = epoch.current;
    let active = true;
    (async () => {
      await runHydrate();
      if (!active || epoch.current !== started) return;
    })();
    return () => { active = false; };
  }, [runHydrate]);

  function commit(next) {
    const cache = cacheWorkspaceLocally(storageKey, browserCacheWorkspaceState(next));
    const hasCars = Array.isArray(next?.cars) && next.cars.length > 0;
    // Usable browser recovery only when the full payload was actually cached.
    hasUsableCache.current = cache.ok && hasCars;
    if (cache.ok) {
      setNotice('Saved locally.');
    } else if (!workspaceId && !localOwner) {
      setNotice(`Storage failed: browser cache ${cache.reason || 'unavailable'}.`);
      return false;
    } else if (cache.skipped && cache.reason === 'over_budget') {
      setNotice(`Kept in memory — workspace exceeds browser-cache budget (${cache.bytes} B). Persist with Save to PostgreSQL or Backup JSON.`);
    } else {
      setNotice('Browser storage quota exceeded — kept in memory. Persist with Save to PostgreSQL or Backup JSON.');
    }
    epoch.current++;
    const nextGen = (latest.current.editGeneration || 0) + 1;
    // Keep latest.current in sync so durable PostgreSQL ack can mark this generation
    // even before React re-renders.
    latest.current = {state: next, editGeneration: nextGen};
    setState(next);
    setGeneration(nextGen);
    setGarageStatus(Array.isArray(next?.cars) && next.cars.length > 0 ? 'ready' : 'empty');
    return true;
  }

  function onDbStatus({remoteState, ...update}) {
    epoch.current++;
    if (remoteState !== undefined) {
      const {state: workingCopy, editGeneration: gen} = latest.current;
      update.savedGen = remoteState && stableStringify(remoteState) === stableStringify(workingCopy) ? gen : null;
      savedGenRef.current = update.savedGen ?? null;
    } else if (Object.prototype.hasOwnProperty.call(update, 'savedGen')) {
      savedGenRef.current = update.savedGen ?? null;
    }
    setDb((current) => ({...current, loading: false, ...update}));
  }

  function onServerDeleted() {
    retainDurable(null);
    onDbStatus({dbRevision: null, savedGen: null, noServerCopy: true, saving: false, saveError: null});
    setNotice('Server garage deleted. The working copy is still available in this browser.');
  }

  /** Mark the current browser editGeneration as matching a successful PostgreSQL PUT. */
  function acknowledgePostgresSave(revision, meta = {}) {
    retainDurable(latest.current.state);
    const gen = latest.current.editGeneration;
    savedGenRef.current = gen;
    setDb((current) => ({
      ...current,
      loading: false,
      saving: false,
      saveError: null,
      noServerCopy: false,
      dbRevision: revision ?? current.dbRevision,
      referenceFingerprint: Object.prototype.hasOwnProperty.call(meta, 'referenceFingerprint')
        ? meta.referenceFingerprint
        : current.referenceFingerprint,
      savedGen: gen,
    }));
  }

  function retryHydrate() {
    epoch.current++;
    setGarageError(null);
    if (!hasUsableCache.current && !latest.current.state.cars?.length) setGarageStatus('loading');
    return runHydrate();
  }

  const workspaceDirty = db.savedGen !== editGeneration;

  /**
   * Gate for future selective reference refresh / overlay apply.
   * Preview tooling may ignore a failing result; mutators must require
   * `clean_working_copy_proven` (bare `ok` is not sufficient).
   * Cache-budget sentinels never prove a clean multi-tab working copy.
   */
  function referenceMutationReadiness(extra = {}) {
    let detectedCacheBudgetStatus = null;
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.__garageledger_browser_cache === 'skipped_over_budget') {
        detectedCacheBudgetStatus = 'skipped_over_budget';
      }
    } catch {
      /* ignore unreadable cache */
    }
    // Detected over-budget sentinel wins over caller override.
    const cacheBudgetStatus = detectedCacheBudgetStatus
      ?? extra.cacheBudgetStatus
      ?? null;
    // expected* may come from the local session; actual* must be supplied from an
    // independent server read — never fall back to the same in-memory values.
    return assessReferenceMutationReadiness({
      expectedRevision: extra.expectedRevision ?? db.dbRevision,
      actualRevision: extra.actualRevision,
      expectedFingerprint: extra.expectedFingerprint ?? db.referenceFingerprint,
      actualFingerprint: extra.actualFingerprint,
      openTabCount: extra.openTabCount,
      allowMultiTab: extra.allowMultiTab,
      cacheBudgetStatus,
      editGeneration,
      savedGen: db.savedGen,
      operatorAckAllTabsClean: extra.operatorAckAllTabsClean,
    });
  }

  return {
    state,
    commit,
    chip: saveStatusChip({...db, dirty: workspaceDirty}),
    database: {editGeneration, busy, setBusy, onDbStatus, onServerDeleted, acknowledgePostgresSave},
    /** Last acknowledged PostgreSQL revision (null when unknown / no server copy). */
    dbRevision: db.dbRevision ?? null,
    /** Last PostgreSQL garage snapshot retained in this session. Null after delete or when no server copy exists. */
    lastDurableState,
    /** True when a durable snapshot is available to export. Export never falls back to the working copy. */
    durableAvailable: lastDurableState != null,
    /** Catalog fingerprint last returned by GET or a successful PUT. */
    referenceFingerprint: db.referenceFingerprint ?? null,
    /** True when browser editGeneration differs from last successful PostgreSQL save. */
    workspaceDirty,
    /** Concurrent-tab / revision / dirty-session readiness for reference mutation (preview-safe). */
    referenceMutationReadiness,
    garageStatus,
    garageError,
    retryHydrate,
    hydrateMeta,
  };
}
