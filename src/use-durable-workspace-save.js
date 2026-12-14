/**
 * Durable PostgreSQL save for Custom Build "Save changes".
 * Keeps main.jsx within its line budget; never clears dirty on failure.
 */
import {useCallback} from 'react';
import {auth} from './Account.jsx';
import {localAccountRequestInit} from './local-account.js';
import {apiPathForWorkspace} from './workspace-slot.js';
import {putWorkspaceSnapshot} from './workspace-postgres.js';

/**
 * @param {{
 *   apiBase: string,
 *   localSession?: {csrfToken: string}|null,
 *   session?: {user: {id: string}}|null,
 *   workspaceId?: string|null,
 *   dbRevision?: number|string|null,
 *   database: {setBusy?: Function, onDbStatus?: Function, acknowledgePostgresSave?: Function},
 *   setNotice?: Function,
 * }} opts
 */
export function useDurableWorkspaceSave({
  apiBase,
  localSession = null,
  session = null,
  workspaceId = null,
  dbRevision = null,
  database,
  setNotice,
}) {
  return useCallback(async (nextState) => {
    if (!localSession && !session) {
      return {ok: false, error: 'Sign in required for durable PostgreSQL save.'};
    }
    const path = localSession ? '/workspace' : apiPathForWorkspace(workspaceId);
    if (!path) return {ok: false, error: 'No workspace path for durable save.'};
    const revision = dbRevision ?? 0;
    database.setBusy?.(true);
    database.onDbStatus?.({saving: true, saveError: null});
    try {
      if (localSession) {
        const result = await putWorkspaceSnapshot({
          apiBase,
          path,
          state: nextState,
          revision,
          csrfToken: localSession.csrfToken,
          fetchImpl: async (url, opts) => fetch(url, localAccountRequestInit(opts, localSession.csrfToken)),
        });
        if (!result.ok) {
          database.onDbStatus?.({saving: false, saveError: result.error});
          return result;
        }
        database.acknowledgePostgresSave?.(result.revision);
        setNotice?.(`Saved to PostgreSQL (revision ${result.revision}).`);
        return result;
      }
      const {data} = await auth.auth.getSession();
      if (data.session?.user.id !== session.user.id) {
        database.onDbStatus?.({saving: false, saveError: 'Session changed'});
        return {ok: false, error: 'Session changed'};
      }
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.session.access_token}`,
      };
      const result = await putWorkspaceSnapshot({
        apiBase,
        path,
        state: nextState,
        revision,
        fetchImpl: async (url, opts) => fetch(url, {
          ...opts,
          headers: {...headers, ...(opts?.headers || {})},
        }),
      });
      if (!result.ok) {
        database.onDbStatus?.({saving: false, saveError: result.error});
        return result;
      }
      database.acknowledgePostgresSave?.(result.revision);
      setNotice?.(`Saved to PostgreSQL (revision ${result.revision}).`);
      return result;
    } catch (error) {
      const message = error?.message || String(error);
      database.onDbStatus?.({saving: false, saveError: message});
      return {ok: false, error: message};
    } finally {
      database.setBusy?.(false);
    }
  }, [apiBase, localSession, session, workspaceId, dbRevision, database, setNotice]);
}
