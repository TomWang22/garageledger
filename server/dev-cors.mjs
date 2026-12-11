/**
 * Global CORS policy for the local dev API.
 * OPTIONS is answered here, before route handlers, so browsers read this allow-list.
 */

export function devAllowedOrigins(env = process.env) {
  return new Set(
    (env.GL_ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  );
}

/**
 * Apply the dev CORS headers. Returns true when the response is finished
 * (forbidden origin or preflight).
 */
export function handleDevCors(req, res, allowed) {
  const origin = req.headers.origin;
  if (origin && !allowed.has(origin)) {
    res.writeHead(403, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({error: 'Origin not allowed'}));
    return true;
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    // Cookie sessions (local_account) need credentialed requests from the allow-listed origin only.
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Artwork-Rights, X-CSRF-Token, X-Confirm-Delete');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true;
  }
  return false;
}
