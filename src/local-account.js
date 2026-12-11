/**
 * Browser client for GL_AUTH_MODE=local_account.
 * The session lives in the API's HttpOnly `gl_session` cookie; the CSRF token is
 * held in React state only (never localStorage) and passwords are never stored.
 */

export const LOCAL_ACCOUNT_MODE = 'local_account';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isMutatingMethod(method) {
  return MUTATING_METHODS.has(String(method || 'GET').toUpperCase());
}

/** fetch init for cookie-session requests: always credentialed, CSRF on mutations. */
export function localAccountRequestInit(options = {}, csrfToken = null) {
  const headers = {...options.headers};
  if (isMutatingMethod(options.method) && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  return {...options, headers, credentials: 'include'};
}

/** Normalize /auth/login, /auth/bootstrap, and /auth/me bodies into the in-memory session. */
export function sessionFromAuthBody(body) {
  if (!body?.authenticated || !body.account?.id || typeof body.csrfToken !== 'string') return null;
  return {
    accountId: body.account.id,
    username: body.account.username,
    ownerKey: body.ownerKey,
    csrfToken: body.csrfToken,
  };
}

export async function fetchApiHealth(apiBase, fetcher = fetch) {
  const r = await fetcher(`${apiBase}/health`, {signal: AbortSignal.timeout(4000)});
  if (!r.ok) throw Error('API unavailable');
  return r.json();
}

export function createLocalAccountClient(apiBase, fetcher = fetch) {
  async function call(path, options = {}, csrfToken = null) {
    const r = await fetcher(apiBase + path, localAccountRequestInit(options, csrfToken));
    let body = null;
    try {
      body = await r.json();
    } catch {
      body = null;
    }
    return {ok: r.ok, status: r.status, body};
  }
  const post = (path, payload, csrfToken) => call(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload ?? {}),
  }, csrfToken);
  return {
    me: () => call('/auth/me'),
    login: ({username, password}) => post('/auth/login', {username, password}),
    bootstrap: ({username, password, bootstrapToken}) => post('/auth/bootstrap', {username, password, bootstrapToken}),
    logout: (csrfToken) => post('/auth/logout', {}, csrfToken),
    changePassword: ({currentPassword, newPassword}, csrfToken) => post('/auth/password', {currentPassword, newPassword}, csrfToken),
  };
}
