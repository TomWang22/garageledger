/**
 * Resolve the browser API origin.
 *
 * Vite dev still defaults to the Compose API on 8787. A production build is
 * served by the v2 Caddy origin, so an empty base keeps cookies and CSRF on
 * the same HTTPS host instead of a second HTTP/1.1 port.
 */
export function resolveApiBase(env = import.meta.env) {
  const configured = String(env?.VITE_GL_API_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  if (env?.PROD) return '';
  return 'http://127.0.0.1:8787';
}
