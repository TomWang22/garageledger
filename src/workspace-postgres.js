/**
 * Shared PostgreSQL workspace GET/PUT for Settings and Custom Build durable save.
 * Keeps revision conflict handling consistent; never mutates garage state itself.
 */
import {buildWorkspacePutBody} from './workspace-reference-fingerprint.js';

const FULL_SAVE_CODES = new Set(['REFERENCE_FINGERPRINT_MISMATCH', 'FULL_SAVE_REQUIRED']);

/**
 * @param {Response} response
 * @param {any} body
 */
export function workspacePutErrorMessage(response, body) {
  if (FULL_SAVE_CODES.has(body?.code)) {
    return body?.error || 'Catalog references changed; a full snapshot save is required.';
  }
  if (response?.status === 409) {
    const current = body?.current != null ? ` (server revision ${body.current})` : '';
    return `Revision conflict${current}. Your browser working copy was kept — inspect/reload server revision, then save again.`;
  }
  return body?.error || `PostgreSQL save failed (HTTP ${response?.status ?? '?'})`;
}

/** @param {{ok?: boolean, code?: string}|null|undefined} result */
export function workspaceSaveNeedsFullRetry(result) {
  return result?.ok === false && FULL_SAVE_CODES.has(result.code);
}

/**
 * Acknowledge a durable save only after PostgreSQL accepts it.
 * Failure leaves the browser dirty and does not advance the reference fingerprint.
 * @param {{onDbStatus?: Function, acknowledgePostgresSave?: Function}|null|undefined} database
 * @param {Function|undefined} setNotice
 * @param {{ok?: boolean, error?: string, revision?: number|string, referenceFingerprint?: string|null}} result
 */
export function settleDurableWorkspaceSave(database, setNotice, result) {
  if (!result?.ok) {
    database?.onDbStatus?.({saving: false, saveError: result?.error || 'PostgreSQL save failed'});
    return result;
  }
  database?.acknowledgePostgresSave?.(result.revision, {
    referenceFingerprint: result.referenceFingerprint ?? null,
  });
  setNotice?.(`Saved to PostgreSQL (revision ${result.revision}).`);
  return result;
}

/**
 * PUT the browser workspace snapshot.
 * @param {{
 *   apiBase: string,
 *   path: string,
 *   state: object,
 *   revision: number|string|null,
 *   csrfToken?: string|null,
 *   fetchImpl?: typeof fetch,
 *   credentials?: RequestCredentials,
 *   acknowledgedReferenceFingerprint?: string|null,
 *   forceFullSave?: boolean,
 * }} opts
 * @returns {Promise<{ok: true, revision: number|string, referenceFingerprint: string|null}|{ok: false, status: number, error: string, code?: string, body?: any}>}
 */
export async function putWorkspaceSnapshot({
  apiBase,
  path,
  state,
  revision,
  csrfToken = null,
  fetchImpl = fetch,
  credentials = 'include',
  acknowledgedReferenceFingerprint = null,
  forceFullSave = false,
} = {}) {
  if (!apiBase || !path) {
    return {ok: false, status: 0, error: 'Missing API base or workspace path.'};
  }
  const attempt = async (full) => sendWorkspacePut({
    apiBase,
    path,
    state,
    revision,
    csrfToken,
    fetchImpl,
    credentials,
    acknowledgedReferenceFingerprint,
    forceFullSave: full,
  });
  const first = await attempt(forceFullSave === true);
  if (forceFullSave === true || !workspaceSaveNeedsFullRetry(first)) return first;
  return attempt(true);
}

async function sendWorkspacePut({
  apiBase,
  path,
  state,
  revision,
  csrfToken,
  fetchImpl,
  credentials,
  acknowledgedReferenceFingerprint,
  forceFullSave,
}) {
  const headers = {'Content-Type': 'application/json'};
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  const payload = await buildWorkspacePutBody({
    state,
    revision,
    acknowledgedReferenceFingerprint,
    forceFullSave,
  });
  let response;
  try {
    response = await fetchImpl(`${apiBase}${path}`, {
      method: 'PUT',
      credentials,
      headers,
      body: JSON.stringify(payload),
    });
  } catch (error) {
    return {ok: false, status: 0, error: error?.message || 'Network error during PostgreSQL save.'};
  }
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: workspacePutErrorMessage(response, body),
      code: body?.code,
      body,
    };
  }
  return {
    ok: true,
    revision: body?.revision ?? revision,
    referenceFingerprint: body?.reference_fingerprint ?? payload.reference_fingerprint ?? null,
  };
}
