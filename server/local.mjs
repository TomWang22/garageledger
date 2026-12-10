import {dispatchArtworkDevRequest} from '../src/artwork-import.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {resolveIdentity} from './identity.mjs';
import {
  resolveStoreMode,
  readPersonalState,
  savePersonalState,
  deletePersonalData,
} from './personal-store.mjs';
import {assertSafeRuntime, createPools, withTenant} from './tenant-db.mjs';
import {previewGuestAccountMigration} from './guest-migration.mjs';
import http from 'node:http';
import {empty, ingest} from '../src/model.js';

const runtime = assertSafeRuntime();
const storeMode = resolveStoreMode();
const pools = createPools();
const pool = pools.runtime;
const port = Number(process.env.GL_API_PORT || 8787);
const bind = runtime.bind;
const authConfig = {
  mode: process.env.GL_AUTH_MODE || 'local',
  url: process.env.GL_SUPABASE_URL,
  key: process.env.GL_SUPABASE_PUBLISHABLE_KEY,
};
if (!['local', 'account'].includes(authConfig.mode) || (authConfig.mode === 'account' && (!authConfig.url || !authConfig.key))) {
  throw Error('Invalid auth configuration');
}
const allowed = new Set(
  (process.env.GL_ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function reply(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json'});
  res.end(JSON.stringify(data));
}

// Personal garage snapshots with display captures exceed 20MB JSON (~32MB measured).
async function readBody(req, limit = 64_000_000) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > limit) {
      const err = new Error('Backup too large');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
  }
  return body;
}

http.createServer(async (req, res) => {
  try {
    const origin = req.headers.origin;
    if (origin && !allowed.has(origin)) return reply(res, 403, {error: 'Origin not allowed'});
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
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
        rlsEnforced: pools.rlsEnforced,
        bind,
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

    // Owner key is server-derived only — never trust client-supplied tenant IDs.
    const identity = await resolveIdentity(req.headers.authorization, authConfig);

    const artwork = await dispatchArtworkDevRequest(req, {mode: authConfig.mode, identity});
    if (artwork) {
      res.writeHead(artwork.status, artwork.headers);
      res.end(artwork.body);
      return;
    }

    if (req.url === '/workspace/migration-preview' && req.method === 'POST') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      if (authConfig.mode === 'local') return reply(res, 400, {error: 'Guest migration preview requires account mode'});
      let d;
      try {
        d = JSON.parse(await readBody(req));
      } catch (e) {
        if (e.code === 'PAYLOAD_TOO_LARGE') return reply(res, 413, {error: e.message});
        return reply(res, 400, {error: 'Invalid JSON'});
      }
      const account = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode));
      const preview = previewGuestAccountMigration(account.state, d.guestState);
      return reply(res, 200, preview);
    }

    if (req.url === '/workspace/export' && req.method === 'GET') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      const out = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode));
      return reply(res, 200, {revision: out.revision, state: out.state, store: out.store, exportedAt: new Date().toISOString()});
    }

    if (req.url === '/workspace' && req.method === 'DELETE') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      const confirm = req.headers['x-confirm-delete'];
      if (confirm !== 'DELETE-MY-GARAGE') {
        return reply(res, 400, {error: 'Confirmation required: header X-Confirm-Delete=DELETE-MY-GARAGE'});
      }
      await withTenant(pool, identity, async (client) => deletePersonalData(client, identity));
      return reply(res, 200, {deleted: true, ownerDerivedServerSide: true});
    }

    // Local-dev only: named validation / personal workspaces (never the account tenant path).
    // Allowed: validation-rc1[-slug], personal-garage[-slug]. Does not read/write `local`.
    const DEV_WS = /^\/dev\/workspace(?:\/((?:validation-rc1|personal-garage)(?:-[a-z0-9-]+)?))?\/?$/;
    const devMatch = DEV_WS.exec(req.url?.split('?')[0] || '');
    if (devMatch) {
      if (authConfig.mode !== 'local') {
        return reply(res, 403, {error: 'Named workspaces are local-development only'});
      }
      if (req.method === 'GET' && !devMatch[1]) {
        const {rows} = await pool.query(
          `SELECT id, revision FROM workspaces
           WHERE id = 'validation-rc1' OR id LIKE 'validation-rc1-%'
              OR id = 'personal-garage' OR id LIKE 'personal-garage-%'
           ORDER BY id`,
        );
        return reply(res, 200, {workspaces: rows, local_untouched: true});
      }
      const wsId = devMatch[1];
      if (!wsId) return reply(res, 400, {error: 'Workspace id required'});
      if (req.method === 'GET') {
        const {rows} = await pool.query(
          `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
          [wsId],
        );
        if (!rows.length) return reply(res, 404, {error: 'Named workspace not found', id: wsId});
        return reply(res, 200, {
          id: wsId,
          revision: rows[0].revision,
          state: rows[0].state,
          store: 'jsonb',
          note: 'Named workspace — does not overwrite local',
        });
      }
      if (req.method === 'PUT') {
        let d;
        try {
          d = JSON.parse(await readBody(req));
        } catch (e) {
          if (e.code === 'PAYLOAD_TOO_LARGE') return reply(res, 413, {error: e.message});
          return reply(res, 400, {error: 'Invalid JSON'});
        }
        if (d.ownerKey || d.owner_key || d.accountId || d.userId) {
          return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
        }
        if (!/^\d+$/.test(String(d.revision)) || d.state?.schema !== 'garageledger-1'
          || !Array.isArray(d.state.cars) || !Array.isArray(d.state.imports)) {
          return reply(res, 400, {error: 'Invalid snapshot'});
        }
        try {
          ingest(empty(), d.state);
        } catch (e) {
          return reply(res, 400, {error: e.message});
        }
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const cur = await client.query(
            `SELECT revision::text AS revision FROM workspaces WHERE id = $1 FOR UPDATE`,
            [wsId],
          );
          const expected = String(d.revision);
          if (!cur.rows.length) {
            if (expected !== '0') {
              await client.query('ROLLBACK');
              return reply(res, 409, {error: 'Workspace missing; create with revision 0'});
            }
            await client.query(
              `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
              [wsId, JSON.stringify(d.state)],
            );
          } else if (cur.rows[0].revision !== expected) {
            await client.query('ROLLBACK');
            return reply(res, 409, {error: 'Revision conflict', current: cur.rows[0].revision});
          } else {
            await client.query(
              `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
              [wsId, JSON.stringify(d.state)],
            );
          }
          const localCheck = await client.query(`SELECT revision::text AS revision FROM workspaces WHERE id = 'local'`);
          await client.query('COMMIT');
          const after = await pool.query(
            `SELECT revision::text AS revision FROM workspaces WHERE id = $1`,
            [wsId],
          );
          return reply(res, 200, {
            id: wsId,
            revision: after.rows[0].revision,
            store: 'jsonb',
            local_revision: localCheck.rows[0]?.revision ?? null,
            local_untouched: true,
          });
        } catch (e) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
          throw e;
        } finally {
          client.release();
        }
      }
      return reply(res, 405, {error: 'Method not allowed'});
    }

    if (req.url !== '/workspace') return reply(res, 404, {error: 'Not found'});
    if (!identity) return reply(res, 401, {error: 'Authentication required'});

    if (req.method === 'GET') {
      const out = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode));
      return reply(res, 200, {revision: out.revision, state: out.state, store: out.store});
    }

    if (req.method === 'PUT') {
      let d;
      try {
        d = JSON.parse(await readBody(req));
      } catch (e) {
        if (e.code === 'PAYLOAD_TOO_LARGE') return reply(res, 413, {error: e.message});
        return reply(res, 400, {error: 'Invalid JSON'});
      }
      // Reject client-supplied owner impersonation fields if present.
      if (d.ownerKey || d.owner_key || d.accountId || d.userId) {
        return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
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
    if (e.code === 'MISSING_TENANT') return reply(res, 401, {error: 'Missing tenant context'});
    reply(res, 503, {error: 'Database unavailable or request failed'});
  }
}).listen(port, bind, () => console.log(`Local API http://${bind}:${port} mode=${authConfig.mode} store=${storeMode} rls=${pools.rlsEnforced}`));
