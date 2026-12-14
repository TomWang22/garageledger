/**
 * Shared PostgreSQL workspace GET/PUT for Settings and Custom Build durable save.
 * Keeps revision conflict handling consistent; never mutates garage state itself.
 */

/**
 * @param {Response} response
 * @param {any} body
 */
export function workspacePutErrorMessage(response, body) {
  if (response?.status === 409) {
    const current = body?.current != null ? ` (server revision ${body.current})` : '';
    return `Revision conflict${current}. Your browser working copy was kept — inspect/reload server revision, then save again.`;
  }
  return body?.error || `PostgreSQL save failed (HTTP ${response?.status ?? '?'})`;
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
 * }} opts
 * @returns {Promise<{ok: true, revision: number|string}|{ok: false, status: number, error: string, body?: any}>}
 */
export async function putWorkspaceSnapshot({
  apiBase,
  path,
  state,
  revision,
  csrfToken = null,
  fetchImpl = fetch,
  credentials = 'include',
} = {}) {
  if (!apiBase || !path) {
    return {ok: false, status: 0, error: 'Missing API base or workspace path.'};
  }
  const headers = {'Content-Type': 'application/json'};
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response;
  try {
    response = await fetchImpl(`${apiBase}${path}`, {
      method: 'PUT',
      credentials,
      headers,
      body: JSON.stringify({revision, state}),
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
      body,
    };
  }
  return {ok: true, revision: body?.revision ?? revision};
}
