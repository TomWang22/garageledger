import React, {useState} from 'react';
import {PasswordField} from './PasswordField.jsx';
import {LOCAL_ACCOUNT_MODE, localAccountRequestInit} from './local-account.js';
import {apiPathForWorkspace} from './workspace-slot.js';
import {workspacePutErrorMessage} from './workspace-postgres.js';

export function DatabasePanel({apiBase, auth, download, session, localSession, onSessionExpired, workspaceId,
  state, editGeneration, busy, setBusy, onRestore, onCatalog, onDbStatus, onServerDeleted}) {
  const [revision, setRevision] = useState(null);
  const [remote, setRemote] = useState(null);
  const [inspection, setInspection] = useState('Not inspected');
  const [exportMessage, setExportMessage] = useState('');
  const [deleteMessage, setDeleteMessage] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const wsPath = apiPathForWorkspace(workspaceId);
  const slot = workspaceId || localSession?.username || session?.user?.email || 'local';

  async function request(path, options = {}) {
    const health = await fetch(`${apiBase}/health`).then((r) => r.json());
    if (health.mode !== (session ? 'account' : localSession ? LOCAL_ACCOUNT_MODE : 'local')) {
      throw Error('API mode does not match this workspace');
    }
    const headers = {...options.headers};
    if (session) {
      const {data} = await auth.auth.getSession();
      if (data.session?.user.id !== session.user.id) throw Error('Session changed');
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
    const init = localSession ? localAccountRequestInit({...options, headers}, localSession.csrfToken) : {...options, headers};
    const r = await fetch(apiBase + path, init);
    const body = await r.json();
    if (r.status === 401 && localSession && body.code !== 'INVALID_CREDENTIALS') {
      onSessionExpired?.();
      throw Error('Session expired — sign in again');
    }
    if (!r.ok) throw Error(body.error || 'Request failed');
    return body;
  }

  async function run(action, onError = setInspection) {
    setBusy(true);
    try { await action(); } catch (e) { onError(e.message); } finally { setBusy(false); }
  }

  async function inspect() {
    const d = await request(wsPath);
    setRevision(d.revision);
    setRemote(d.state);
    setInspection(d.state ? `Connected · ${slot} revision ${d.revision}` : `Connected · ${slot} has no server copy`);
    onDbStatus({dbRevision: d.state ? d.revision : null, remoteState: d.state, noServerCopy: !d.state, saveError: null, referenceFingerprint: d.reference_fingerprint ?? null});
  }

  async function saveSnapshot() {
    const localCars = Array.isArray(state?.cars) ? state.cars.length : 0;
    const remoteCars = Array.isArray(remote?.cars) ? remote.cars.length : 0;
    // Cold hydrate failure + over-budget sentinel can leave an empty browser
    // copy while inspect still shows a populated server garage. Never PUT that.
    if (localCars === 0 && remoteCars > 0) {
      setInspection(`Refused: browser copy is empty but the inspected server garage has ${remoteCars} cars. Restore from PostgreSQL or import first — saving would overwrite the server snapshot.`);
      return;
    }
    const prompt = localCars === 0
      ? `Save an EMPTY browser garage to PostgreSQL for ${slot}? This replaces any existing database snapshot.`
      : workspaceId
        ? `Save this browser workspace to PostgreSQL owner ${workspaceId}? The local owner will not be overwritten.`
        : `Save this browser workspace to PostgreSQL for ${slot}? Any existing database snapshot will be replaced.`;
    if (!window.confirm(prompt)) return;
    onDbStatus({saving: true, saveError: null});
    await run(async () => {
      try {
        const d = await request(wsPath, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({revision, state})});
        setRevision(d.revision);
        setRemote(state);
        setInspection(`Database saved · ${slot} revision ${d.revision}`);
        setDeleteMessage('');
        onDbStatus({saving: false, dbRevision: d.revision, savedGen: editGeneration, noServerCopy: false, referenceFingerprint: d.reference_fingerprint ?? null});
      } catch (error) {
        // request() throws Error(body.error); map 409-style messages when present.
        const message = /revision conflict/i.test(String(error?.message || ''))
          ? workspacePutErrorMessage({status: 409}, {error: error.message})
          : (error?.message || String(error));
        throw Error(message);
      }
    }, (message) => { setInspection(message); onDbStatus({saving: false, saveError: message}); });
  }

  async function deleteGarage(event) {
    event.preventDefault();
    setDeleteMessage('');
    if (!window.confirm(`Delete the server garage for ${localSession.username} (${localSession.ownerKey})? This cannot be undone. Your browser copy will remain.`)) return;
    await run(async () => {
      const d = await request('/workspace', {method: 'DELETE', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({confirm: true, currentPassword})});
      if (d.deleted !== true) throw Error('Server did not confirm deletion');
      setRevision(null);
      setRemote(null);
      setInspection('No server copy · inspect again before saving');
      setDeleteMessage('Server garage deleted. Your browser copy is unchanged.');
      onServerDeleted();
    }, setDeleteMessage);
    setCurrentPassword('');
  }

  return <>
    <article>
      <h2>Storage &amp; backups</h2>
      <p>Download a private backup of your current garage, including edits not yet saved to PostgreSQL.</p>
      <div className="toolbar">
        <button onClick={() => download(state, workspaceId ? `garageledger-${workspaceId}.json` : 'garageledger-backup.json')}>Back up browser copy</button>
        {(session || localSession) && <button disabled={busy} onClick={() => run(async () => {
          const d = await request('/workspace/export');
          if (!d.state) { setExportMessage('No server copy to export.'); return; }
          download(d.state, 'garageledger-account-export.json');
          setExportMessage('Exported account garage.');
        }, setExportMessage)}>Export account JSON</button>}
      </div>
      {exportMessage && <p role="status">{exportMessage}</p>}
    </article>
    <article>
      <h2>Advanced administration</h2>
      <p>Local PostgreSQL stores a snapshot. Browser edits are not automatically synchronized.
        {workspaceId && <> Saving uses <code>{wsPath}</code> and leaves <code>local</code> unchanged.</>}</p>
      <p role="status"><strong>Database inspection:</strong> {inspection}</p>
      <div className="toolbar">
        <button disabled={busy} onClick={() => run(inspect)}>Connect / inspect</button>
        <button disabled={busy || revision === null} onClick={saveSnapshot}>Save to PostgreSQL</button>
        <button disabled={busy || !remote} onClick={() => {
          if (window.confirm('Replace browser workspace with inspected database snapshot?')) onRestore(remote);
        }}>Restore inspected snapshot</button>
        <button disabled={busy} onClick={() => run(async () => {
          const rows = await request('/catalog');
          if (!rows.length) { setInspection('Catalog is empty. No reference data imported.'); return; }
          onCatalog(rows);
          setInspection(`Loaded ${rows.length} reference records`);
        })}>Load reference catalog</button>
      </div>
    </article>
    {localSession && <article className="settings-danger">
      <h2>Danger zone</h2>
      <p>Delete the PostgreSQL garage for <strong>{localSession.username}</strong> (<code>{localSession.ownerKey}</code>).
        This keeps your account and browser copy. Export a backup first if you need the server data.</p>
      <form aria-label="Delete server garage" onSubmit={deleteGarage}>
        <PasswordField label="Current password for deletion" autoComplete="current-password"
          value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}/>
        <button type="submit" disabled={busy || !currentPassword}>Delete server garage</button>
      </form>
      {deleteMessage && <p role="status">{deleteMessage}</p>}
    </article>}
  </>;
}
