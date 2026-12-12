import {useCallback, useEffect, useRef, useState} from 'react';
import {localAccountRequestInit} from './local-account.js';
import {empty, ingest} from './model.js';
import {saveStatusChip, stableStringify} from './shell-chrome.js';
import {apiPathForWorkspace} from './workspace-slot.js';

/** @typedef {'loading'|'ready'|'empty'|'error'} GarageStatus */

function readCachedState(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {state: empty(), hasCars: false};
    const parsed = JSON.parse(raw);
    const state = ingest(empty(), parsed);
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
    loading: true,
  });
  const [busy, setBusy] = useState(false);
  const [garageStatus, setGarageStatus] = useState(
    /** @type {GarageStatus} */ (initial.hasCars ? 'ready' : 'loading'),
  );
  const [garageError, setGarageError] = useState(/** @type {string|null} */ (null));
  const [hydrateMeta, setHydrateMeta] = useState(null);
  const latest = useRef();
  latest.current = {state, editGeneration};
  // An old hydration response must not overwrite edits or a later delete/inspect acknowledgement.
  const epoch = useRef(0);
  const hasUsableCache = useRef(initial.hasCars);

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
    if (!lsHit) {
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
        setDb({dbRevision: null, savedGen: null, noServerCopy: true, loading: false});
        if (!hasUsableCache.current) {
          setState(empty());
          setGarageStatus('empty');
        } else {
          setGarageStatus(latest.current.state.cars?.length ? 'ready' : 'empty');
        }
        setHydrateMeta({
          ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
          bytes,
          lsHit,
          quotaCached: false,
          noServerCopy: true,
        });
        return;
      }
      const validated = ingest(empty(), d.state);
      let quotaCached = false;
      try {
        localStorage.setItem(storageKey, JSON.stringify(validated));
        quotaCached = true;
        hasUsableCache.current = validated.cars.length > 0;
      } catch {
        /* keep memory copy */
      }
      setState(validated);
      setGeneration(0);
      setDb({dbRevision: d.revision ?? null, savedGen: 0, loading: false});
      setGarageError(null);
      setGarageStatus(validated.cars.length > 0 ? 'ready' : 'empty');
      const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      setHydrateMeta({ms, bytes, lsHit, quotaCached, cars: validated.cars.length});
      setNotice(quotaCached
        ? `${label} loaded from PostgreSQL${localOwner ? '' : ' (local untouched)'}.`
        : `${label} loaded from PostgreSQL into memory — browser storage quota exceeded; use Save to PostgreSQL / private backup.`);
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
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      hasUsableCache.current = Array.isArray(next?.cars) && next.cars.length > 0;
      setNotice('Saved locally.');
    } catch (e) {
      if (!workspaceId && !localOwner) { setNotice(`Storage failed: ${e.message}`); return false; }
      setNotice(`Browser storage quota exceeded — kept in memory. Persist with Save to PostgreSQL or Backup JSON. ${e.message}`);
    }
    epoch.current++;
    setState(next);
    setGeneration((g) => g + 1);
    setGarageStatus(Array.isArray(next?.cars) && next.cars.length > 0 ? 'ready' : 'empty');
    return true;
  }

  function onDbStatus({remoteState, ...update}) {
    epoch.current++;
    if (remoteState !== undefined) {
      const {state: workingCopy, editGeneration: gen} = latest.current;
      update.savedGen = remoteState && stableStringify(remoteState) === stableStringify(workingCopy) ? gen : null;
    }
    setDb((current) => ({...current, loading: false, ...update}));
  }

  function onServerDeleted() {
    onDbStatus({dbRevision: null, savedGen: null, noServerCopy: true, saving: false, saveError: null});
    setNotice('Server garage deleted. The working copy is still available in this browser.');
  }

  function retryHydrate() {
    epoch.current++;
    setGarageError(null);
    if (!hasUsableCache.current && !latest.current.state.cars?.length) setGarageStatus('loading');
    return runHydrate();
  }

  return {
    state,
    commit,
    chip: saveStatusChip({...db, dirty: db.savedGen !== editGeneration}),
    database: {editGeneration, busy, setBusy, onDbStatus, onServerDeleted},
    garageStatus,
    garageError,
    retryHydrate,
    hydrateMeta,
  };
}
