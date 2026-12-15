import React, {useState} from 'react';
import {DatabasePanel} from './DatabasePanel.jsx';
import {LocalAccountSettings} from './LocalAccountForm.jsx';
import {WorkspaceCopyPanel} from './WorkspaceCopyPanel.jsx';
import {empty, ingest} from './model.js';
import {workspaceSettingsTitle} from './shell-chrome.js';
import {
  readStandardEndpointPreference,
  writeStandardEndpointPreference,
} from './standard-endpoint-preference.js';

export function SettingsPage({apiBase, auth, localSession, localClient, onSessionExpired, session, workspaceId,
  storageKey, onAccount, state, commit, database, download, setEdits, setNotice, catalogPolicy, catalogPolicyOptions, setCatalogPolicy,
  /** Same identity Collection/Compare use (catalogPolicyIdentity). */
  preferenceWorkspaceId = null,
  prefStorage = typeof localStorage === 'undefined' ? null : localStorage}) {
  const prefId = preferenceWorkspaceId ?? workspaceId;
  const [endpointPref, setEndpointPref] = useState(
    () => readStandardEndpointPreference(prefId, prefStorage) ?? 'withhold',
  );
  function restore(snapshot) {
    try { if (commit(ingest(empty(), snapshot))) setEdits({}); } catch (e) { setNotice(e.message); }
  }
  function mergeCatalog(rows) {
    const next = structuredClone(state);
    let count = 0;
    for (const row of rows) {
      next.catalog[row.car_id] = row;
      const car = next.cars.find((c) => c.raw.carId === row.car_id);
      if (!car) continue;
      if (!car.class && row.class) car.class = row.class;
      if (car.maxStars == null && row.max_stars >= car.raw.star) car.maxStars = row.max_stars;
      count++;
    }
    if (commit(next)) setNotice(`Catalog matched ${count} cars. Current observations unchanged.`);
  }
  function setStandardEndpointPref(next) {
    const written = writeStandardEndpointPreference(next, prefId, prefStorage);
    setEndpointPref(written ?? 'withhold');
  }
  return <div className="settings-sections">
    {localSession ? <>
      <LocalAccountSettings client={localClient} session={localSession} onSignedOut={onSessionExpired}/>
      <article>
        <h2>Preferences</h2>
        <label>Reference catalog <select value={catalogPolicy} onChange={(e) => setCatalogPolicy(e.target.value)}>
          {catalogPolicyOptions.map((p) => <option key={p.value} value={p.value} disabled={p.disabled}>{p.label}</option>)}
        </select></label>
        <label>Standard endpoint preference{' '}
          <select
            value={endpointPref}
            onChange={(e) => setStandardEndpointPref(e.target.value)}
            data-testid="standard-endpoint-preference"
          >
            <option value="withhold">Withhold conflicted metrics</option>
            <option value="a9garage">Prefer A9Garage</option>
            <option value="asec">Prefer ASEC</option>
          </select>
        </label>
        <p className="muted">Applies only when a car has no explicit provider choice. Per-vehicle Withhold / ASEC / A9Garage in Custom Build wins. Remembered for this account in this browser.</p>
      </article>
    </> : <WorkspaceCopyPanel session={session} workspaceId={workspaceId} state={state} apiBase={apiBase} auth={auth}/>}
    <DatabasePanel apiBase={apiBase} auth={auth} download={download} session={session} localSession={localSession}
      onSessionExpired={onSessionExpired} workspaceId={workspaceId} state={state} {...database}
      onRestore={restore} onCatalog={mergeCatalog}/>
    {!localSession && <article>
      <h2>{workspaceSettingsTitle(workspaceId)}</h2>
      <p>{workspaceId
        ? <>Active slot <code>{workspaceId}</code> uses browser key <code>{storageKey}</code> and PostgreSQL owner <code>{workspaceId}</code>. Open without query param for the separate <code>local</code> workspace.</>
        : <>Browser-local working copy with explicit database save and restore. Export a backup before clearing browser data. For the populated 276-car validation garage use <code>?workspace=validation-rc1-276</code>.</>}</p>
      <button onClick={onAccount}>Account access</button>
    </article>}
  </div>;
}
