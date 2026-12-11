import {useEffect, useRef, useState} from 'react';
import {localAccountRequestInit} from './local-account.js';
import {empty, ingest} from './model.js';
import {saveStatusChip, stableStringify} from './shell-chrome.js';
import {apiPathForWorkspace} from './workspace-slot.js';

export function useWorkspacePersistence({apiBase, session, localOwner, workspaceId, storageKey, setNotice, onSessionExpired}) {
  const [state, setState] = useState(() => {
    try { return ingest(empty(), JSON.parse(localStorage.getItem(storageKey))); } catch { return empty(); }
  });
  const [editGeneration, setGeneration] = useState(0);
  const [db, setDb] = useState({dbRevision: null, savedGen: null});
  const [busy, setBusy] = useState(false);
  const latest = useRef();
  latest.current = {state, editGeneration};
  // An old hydration response must not overwrite edits or a later delete/inspect acknowledgement.
  const epoch = useRef(0);

  useEffect(() => {
    const path = localOwner ? '/workspace' : !session && workspaceId ? apiPathForWorkspace(workspaceId) : null;
    if (!path) return;
    const label = localOwner ? 'Your account garage' : `Workspace ${workspaceId}`;
    const started = epoch.current;
    let active = true;
    const current = () => active && epoch.current === started;
    async function hydrate() {
      try {
        try { if (JSON.parse(localStorage.getItem(storageKey))?.cars?.length) return; } catch { /* use server copy */ }
        setDb((s) => ({...s, loading: true}));
        const r = await fetch(apiBase + path, localOwner ? localAccountRequestInit() : undefined);
        if (r.status === 401 && localOwner) { if (current()) onSessionExpired?.(); return; }
        if (!r.ok) throw Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (!current()) return;
        if (!d.state) { setDb({dbRevision: null, savedGen: null, noServerCopy: true}); return; }
        const validated = ingest(empty(), d.state);
        let cached = false;
        try { localStorage.setItem(storageKey, JSON.stringify(validated)); cached = true; } catch { /* keep memory copy */ }
        setState(validated);
        setGeneration(0);
        setDb({dbRevision: d.revision ?? null, savedGen: 0});
        setNotice(cached
          ? `${label} loaded from PostgreSQL${localOwner ? '' : ' (local untouched)'}.`
          : `${label} loaded from PostgreSQL into memory — browser storage quota exceeded; use Save to PostgreSQL / private backup.`);
      } catch (e) {
        if (current()) setNotice(`${label} load failed: ${e.message}`);
      } finally {
        if (active) setDb((s) => s.loading ? {...s, loading: false} : s);
      }
    }
    hydrate();
    return () => { active = false; };
  }, [session, workspaceId, storageKey, localOwner, apiBase, onSessionExpired, setNotice]);

  function commit(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setNotice('Saved locally.');
    } catch (e) {
      if (!workspaceId && !localOwner) { setNotice(`Storage failed: ${e.message}`); return false; }
      setNotice(`Browser storage quota exceeded — kept in memory. Persist with Save to PostgreSQL or Backup JSON. ${e.message}`);
    }
    epoch.current++;
    setState(next);
    setGeneration((g) => g + 1);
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

  return {state, commit, chip: saveStatusChip({...db, dirty: db.savedGen !== editGeneration}),
    database: {editGeneration, busy, setBusy, onDbStatus, onServerDeleted}};
}
