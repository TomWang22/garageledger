import {sessionTokenFromCookieHeader} from './password-auth.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function headerFrom(reqOrHeader, name) {
  if (reqOrHeader == null || typeof reqOrHeader === 'string') return reqOrHeader ?? undefined;
  const value = reqOrHeader.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

async function supabaseIdentity(header, config, fetcher) {
  if (!config.url || !config.key) throw Error('Account mode is not configured');
  const match = /^Bearer ([^\s]+)$/.exec(header ?? '');
  if (!match) return null;
  const r = await fetcher(new URL('/auth/v1/user', config.url), {
    headers: {apikey: config.key, Authorization: header},
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw Error('Identity provider unavailable');
  const user = await r.json();
  return typeof user.id === 'string' && UUID_RE.test(user.id) ? `account:${user.id.toLowerCase()}` : null;
}

/**
 * Resolve the tenant owner key from a request (or a bare header string, for tests).
 * Never accept a tenant identifier from the request body or query string.
 *
 * - `local`: always `'local'`.
 * - `account`: Supabase bearer token from the Authorization header.
 * - `local_account`: `gl_session` cookie resolved through `opts.resolveSession(token)`.
 *
 * `opts` may be a fetcher function for backward compatibility with account-mode callers.
 */
export async function resolveIdentity(reqOrHeader, config, opts = {}) {
  const options = typeof opts === 'function' ? {fetcher: opts} : (opts ?? {});
  const mode = config?.mode;
  switch (mode) {
    case 'local':
      return 'local';
    case 'account':
      return supabaseIdentity(headerFrom(reqOrHeader, 'authorization'), config, options.fetcher ?? fetch);
    case 'local_account': {
      if (typeof options.resolveSession !== 'function') throw Error('local_account mode requires a session resolver');
      const token = sessionTokenFromCookieHeader(headerFrom(reqOrHeader, 'cookie'));
      if (!token) return null;
      const session = await options.resolveSession(token);
      return typeof session?.ownerKey === 'string' && session.ownerKey.startsWith('account:') ? session.ownerKey : null;
    }
    default: {
      const unknown = mode;
      throw Error(`Unknown auth mode: ${String(unknown)}`);
    }
  }
}
