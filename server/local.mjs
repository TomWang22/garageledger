import {mergeReferences} from '../src/catalog-merge.js';
import {resolveIdentity} from './identity.mjs';
import {
  resolveStoreMode,
  readPersonalState,
  savePersonalState,
} from './personal-store.mjs';
import http from 'node:http';
import {empty, ingest} from '../src/model.js';
import pg from 'pg';

const {Pool} = pg;
const pool = new Pool({
  host: '127.0.0.1',
  port: Number(process.env.GL_DB_PORT || 5545),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});
const authConfig = {
  mode: process.env.GL_AUTH_MODE || 'local',
  url: process.env.GL_SUPABASE_URL,
  key: process.env.GL_SUPABASE_PUBLISHABLE_KEY,
};
if (!['local', 'account'].includes(authConfig.mode) || (authConfig.mode === 'account' && (!authConfig.url || !authConfig.key))) {
  throw Error('Invalid auth configuration');
}
const storeMode = resolveStoreMode();
const port = Number(process.env.GL_API_PORT || 8787);
const allowed = new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);

function reply(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json'});
  res.end(JSON.stringify(data));
}

http.createServer(async (req, res) => {
  try {
    const origin = req.headers.origin;
    if (origin && !allowed.has(origin)) return reply(res, 403, {error: 'Origin not allowed'});
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    if (req.url === '/health' && req.method === 'GET') {
      await pool.query('SELECT 1');
      return reply(res, 200, {
        ok: true,
        mode: authConfig.mode,
        personalStore: storeMode,
        note: authConfig.mode === 'local'
          ? 'Local-development mode must never be exposed on the public internet'
          : undefined,
      });
    }

    if (req.url === '/catalog' && req.method === 'GET') {
      const {rows} = await pool.query(
        `SELECT DISTINCT ON (v.car_id,r.provider) v.*,c.name,r.provider,r.version,r.source_url
         FROM car_versions v JOIN cars c USING(car_id)
         JOIN catalog_releases r ON r.id=v.release_id
         ORDER BY v.car_id,r.provider,r.id DESC`,
      );
      return reply(res, 200, mergeReferences(rows));
    }

    if (req.url !== '/workspace') return reply(res, 404, {error: 'Not found'});

    // Owner key is server-derived only — never trust client-supplied tenant IDs.
    const identity = await resolveIdentity(req.headers.authorization, authConfig);
    if (!identity) return reply(res, 401, {error: 'Authentication required'});

    if (req.method === 'GET') {
      const client = await pool.connect();
      try {
        const out = await readPersonalState(client, identity, storeMode);
        return reply(res, 200, {revision: out.revision, state: out.state, store: out.store});
      } finally {
        client.release();
      }
    }

    if (req.method === 'PUT') {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 20_000_000) return reply(res, 413, {error: 'Backup too large'});
      }
      let d;
      try {
        d = JSON.parse(body);
      } catch {
        return reply(res, 400, {error: 'Invalid JSON'});
      }
      if (!/^\d+$/.test(String(d.revision)) || d.state?.schema !== 'garageledger-1' || !Array.isArray(d.state.cars) || !Array.isArray(d.state.imports)) {
        return reply(res, 400, {error: 'Invalid snapshot'});
      }
      try {
        ingest(empty(), d.state);
      } catch (e) {
        return reply(res, 400, {error: e.message});
      }
      try {
        const saved = await savePersonalState(pool, identity, d.revision, d.state, storeMode);
        return reply(res, 200, {revision: saved.revision, store: saved.store});
      } catch (e) {
        if (e.code === 'REVISION_CONFLICT') return reply(res, 409, {error: e.message});
        throw e;
      }
    }

    return reply(res, 405, {error: 'Method not allowed'});
  } catch (e) {
    console.error(e.message);
    reply(res, 503, {error: 'Database unavailable or request failed'});
  }
}).listen(port, '127.0.0.1', () => console.log(`Local API http://127.0.0.1:${port} personalStore=${storeMode}`));
