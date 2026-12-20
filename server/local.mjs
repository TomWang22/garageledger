import {dispatchArtworkDevRequest, dispatchOwnerArtworkRequest, parseArtworkDevUrl} from '../src/artwork-import.js';
import {devAllowedOrigins, handleDevCors} from './dev-cors.mjs';
import {resolveIdentity} from './identity.mjs';
import {
  resolveStoreMode,
  readPersonalState,
  savePersonalState,
  deletePersonalData,
} from './personal-store.mjs';
import {assertSafeRuntime, createPools, devToolsEnabled, withTenant} from './tenant-db.mjs';
import {previewGuestAccountMigration} from './guest-migration.mjs';
import {
  AuthError,
  assertCsrf,
  bootstrapAccount,
  changePassword,
  clearSessionCookie,
  hasAccounts,
  isMutatingMethod,
  login,
  logout,
  resolveSession,
  sessionTokenFromCookieHeader,
  setSessionCookie,
  verifyAccountPassword,
} from './password-auth.mjs';
import {ClaimError, applyClaim, previewClaim} from './workspace-claim.mjs';
import {EvoCatalogError, listEvoReleases, loadEvoVehicleRowFromCatalog} from './evo-catalog-store.mjs';
import {loadPerformanceCatalogRelease} from './performance-catalog-store.mjs';
import {loadSharedStandardCatalog} from './shared-standard-catalog.mjs';
import http from 'node:http';
import {empty, ingest} from '../src/model.js';
import {resolveDropDurableCatalogMirror} from '../src/catalog-mirror.js';
import {
  assertWorkspacePinsOnlyNotStacked,
  resolveWorkspacePinsOnly,
  resolveWorkspacePinsOnlyAllowOwner,
  workspacePinsOnlyPersistenceAllowed,
} from '../src/workspace-pins-only.js';
import {
  annotateWorkspaceRead,
  fingerprintWorkspaceReferences,
  mergePreservedReferences,
} from '../src/workspace-reference-fingerprint.js';
import {expandDurableWorkspaceFromClient} from './expand-durable-workspace.mjs';

const runtime = assertSafeRuntime();
const devTools = devToolsEnabled();
const storeMode = resolveStoreMode();
// Stage I1: disposable accounts only; protected owners are refused in personal-store.
const dropDurableCatalogMirror = resolveDropDurableCatalogMirror(process.env);
// Stage I5: separate from Option A. Both true refuses to boot. Protected owners are refused per save
// unless GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER names one exact ownerKey.
const workspacePinsOnly = resolveWorkspacePinsOnly(process.env);
const pinsOnlyAllowOwner = resolveWorkspacePinsOnlyAllowOwner(process.env);
assertWorkspacePinsOnlyNotStacked({
  pinsOnly: workspacePinsOnly,
  dropDurableCatalogMirror,
});
const pools = createPools();
const pool = pools.runtime;
const port = Number(process.env.GL_API_PORT || 8787);
const bind = runtime.bind;
const authConfig = {
  mode: runtime.mode,
  url: process.env.GL_SUPABASE_URL,
  key: process.env.GL_SUPABASE_PUBLISHABLE_KEY,
};
if (authConfig.mode === 'account' && (!authConfig.url || !authConfig.key)) {
  throw Error('Invalid auth configuration');
}
const cookieOptions = {secure: process.env.GL_COOKIE_SECURE === 'true'};
const allowed = devAllowedOrigins();
const AUTH_BODY_LIMIT = 16_000;
// Shared catalog data only (no tenant state): release list, or one car's EVO reference row.
const EVO_REFERENCE_ROUTE = /^\/catalog\/evo-reference(?:\/([a-z0-9][a-z0-9-]{0,119}))?\/?$/;
const PERFORMANCE_RELEASE_ROUTE = /^\/catalog\/performance-release\/(asec|a9garage)\/([0-9]+)\/?$/;

function reply(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  if (res.glOmitBody) {
    res.end();
    return;
  }
  res.end(body);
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

async function readJson(req, res, limit) {
  try {
    return JSON.parse(await readBody(req, limit));
  } catch (e) {
    if (e.code === 'PAYLOAD_TOO_LARGE') reply(res, 413, {error: e.message});
    else reply(res, 400, {error: 'Invalid JSON'});
    return null;
  }
}

function hasOwnerFields(d) {
  return !!(d?.ownerKey || d?.owner_key || d?.accountId || d?.userId);
}

function isJsonRequest(req) {
  return String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() === 'application/json';
}

function signedInPayload(result) {
  return {
    authenticated: true,
    account: result.account,
    ownerKey: result.ownerKey,
    csrfToken: result.csrfToken,
    expiresAt: result.expiresAt,
  };
}

async function handleAuthRoute(req, res, pathname) {
  const ip = req.socket?.remoteAddress || null;
  const userAgent = req.headers['user-agent'] ? String(req.headers['user-agent']) : null;
  const token = sessionTokenFromCookieHeader(req.headers.cookie);

  if (pathname === '/auth/me') {
    if (req.method !== 'GET') return reply(res, 405, {error: 'Method not allowed'});
    const session = await resolveSession(pool, token);
    if (!session) return reply(res, 401, {authenticated: false, bootstrapRequired: !(await hasAccounts(pool))});
    return reply(res, 200, {
      authenticated: true,
      account: {id: session.accountId, username: session.username},
      ownerKey: session.ownerKey,
      csrfToken: session.csrfSecret,
    });
  }

  if (req.method !== 'POST') return reply(res, 405, {error: 'Method not allowed'});

  if (pathname === '/auth/bootstrap' || pathname === '/auth/login') {
    // Login/bootstrap have no session yet; a JSON content type forces a CORS preflight for cross-site callers.
    if (!isJsonRequest(req)) return reply(res, 415, {error: 'Content-Type must be application/json'});
    const d = await readJson(req, res, AUTH_BODY_LIMIT);
    if (!d) return;
    const result = pathname === '/auth/bootstrap'
      ? await bootstrapAccount(pool, {username: d.username, password: d.password, bootstrapToken: d.bootstrapToken, env: process.env, ip, userAgent})
      : await login(pool, {username: d.username, password: d.password, ip, userAgent});
    setSessionCookie(res, result.sessionToken, cookieOptions);
    return reply(res, pathname === '/auth/bootstrap' ? 201 : 200, signedInPayload(result));
  }

  if (pathname === '/auth/logout') {
    const session = await resolveSession(pool, token);
    if (session) {
      assertCsrf(session, req.headers['x-csrf-token']);
      await logout(pool, token);
    }
    clearSessionCookie(res, cookieOptions);
    return reply(res, 200, {loggedOut: true});
  }

  if (pathname === '/auth/password') {
    const session = await resolveSession(pool, token);
    if (!session) return reply(res, 401, {error: 'Authentication required'});
    assertCsrf(session, req.headers['x-csrf-token']);
    const d = await readJson(req, res, AUTH_BODY_LIMIT);
    if (!d) return;
    const out = await changePassword(pool, {accountId: session.accountId, currentPassword: d.currentPassword, newPassword: d.newPassword});
    clearSessionCookie(res, cookieOptions);
    return reply(res, 200, {...out, reloginRequired: true});
  }

  return reply(res, 404, {error: 'Not found'});
}

http.createServer(async (req, res) => {
  try {
    res.glOmitBody = req.method === 'HEAD';
    if (res.glOmitBody) req.method = 'GET';
    if (handleDevCors(req, res, allowed)) return;
    const pathname = (req.url || '').split('?')[0];

    if (pathname === '/health' && req.method === 'GET') {
      await pool.query('SELECT 1');
      return reply(res, 200, {
        ok: true,
        mode: authConfig.mode,
        personalStore: storeMode,
        rlsEnforced: pools.rlsEnforced,
        bind,
        devTools,
        bootstrapRequired: authConfig.mode === 'local_account' ? !(await hasAccounts(pool)) : undefined,
        note: authConfig.mode === 'account'
          ? undefined
          : 'Local modes are loopback-only and must never be exposed on the public internet',
      });
    }

    if (pathname === '/catalog' && req.method === 'GET') {
      // EVO reference releases are served per car below and never merged into the standard catalog.
      // Verified Standard performance trees replace the fixture car_versions table when present.
      try {
        return reply(res, 200, await loadSharedStandardCatalog(pool), {
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        });
      } catch (e) {
        return reply(res, e.status || 400, {error: e.message, code: e.code});
      }
    }

    const performanceMatch = PERFORMANCE_RELEASE_ROUTE.exec(pathname);
    if (performanceMatch) {
      if (req.method !== 'GET') return reply(res, 405, {error: 'Method not allowed'});
      try {
        return reply(res, 200, await loadPerformanceCatalogRelease(pool, {
          provider: performanceMatch[1],
          release_id: performanceMatch[2],
        }), {
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
        });
      } catch (e) {
        return reply(res, e.status || 400, {error: e.message, code: e.code});
      }
    }

    const evoMatch = EVO_REFERENCE_ROUTE.exec(pathname);
    if (evoMatch) {
      if (req.method !== 'GET') return reply(res, 405, {error: 'Method not allowed'});
      if (!evoMatch[1]) {
        return reply(res, 200, await listEvoReleases(pool), {
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        });
      }
      const query = new URL(req.url, 'http://127.0.0.1').searchParams;
      try {
        return reply(res, 200, await loadEvoVehicleRowFromCatalog(pool, evoMatch[1], {
          asec: query.get('asec_release'),
          a9garage: query.get('a9garage_release'),
        }), {
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
        });
      } catch (e) {
        if (e instanceof EvoCatalogError) return reply(res, 400, {error: e.message, code: e.code});
        throw e;
      }
    }

    if (pathname.startsWith('/auth/')) {
      if (authConfig.mode !== 'local_account') return reply(res, 404, {error: 'Local accounts are disabled'});
      return await handleAuthRoute(req, res, pathname);
    }

    // Owner key is server-derived only — never trust client-supplied tenant IDs.
    let session = null;
    const identity = await resolveIdentity(req, authConfig, {
      resolveSession: async (token) => (session = await resolveSession(pool, token)),
    });

    if (authConfig.mode === 'local_account' && isMutatingMethod(req.method)) {
      if (!session) return reply(res, 401, {error: 'Authentication required'});
      assertCsrf(session, req.headers['x-csrf-token']);
    }

    if (parseArtworkDevUrl(req.url)) {
      if (!devTools) return reply(res, 403, {error: 'Developer tools are disabled (GL_AUTH_MODE=local and GL_DEV_TOOLS=true required)'});
      const artwork = await dispatchArtworkDevRequest(req, {mode: authConfig.mode, identity});
      res.writeHead(artwork.status, artwork.headers);
      res.end(res.glOmitBody ? undefined : artwork.body);
      return;
    }

    const ownerArtwork = await dispatchOwnerArtworkRequest(req, {identity});
    if (ownerArtwork) {
      res.writeHead(ownerArtwork.status, ownerArtwork.headers);
      res.end(res.glOmitBody ? undefined : ownerArtwork.body);
      return;
    }

    if (pathname === '/workspace/claim-preview' || pathname === '/workspace/claim') {
      if (authConfig.mode !== 'local_account') return reply(res, 404, {error: 'Workspace claim requires local_account mode'});
      if (req.method !== 'POST') return reply(res, 405, {error: 'Method not allowed'});
      if (!session) return reply(res, 401, {error: 'Authentication required'});
      const d = await readJson(req, res, AUTH_BODY_LIMIT);
      if (!d) return;
      if (hasOwnerFields(d)) return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
      if (pathname === '/workspace/claim-preview') {
        return reply(res, 200, await previewClaim(pools.admin, {sourceWorkspaceId: d.sourceWorkspaceId, ownerKey: session.ownerKey}));
      }
      await verifyAccountPassword(pool, {accountId: session.accountId, password: d.password});
      return reply(res, 200, await applyClaim(pools.admin, {
        sourceWorkspaceId: d.sourceWorkspaceId,
        ownerKey: session.ownerKey,
        expectedRevision: d.expectedRevision,
        confirmPhrase: d.confirmPhrase,
      }));
    }

    if (pathname === '/workspace/migration-preview' && req.method === 'POST') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      if (authConfig.mode === 'local') return reply(res, 400, {error: 'Guest migration preview requires account mode'});
      const d = await readJson(req, res);
      if (!d) return;
      const account = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode));
      const preview = previewGuestAccountMigration(account.state, d.guestState);
      return reply(res, 200, preview);
    }

    if (pathname === '/workspace/export' && req.method === 'GET') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      const out = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode));
      return reply(res, 200, await annotateWorkspaceRead(out, {exportedAt: new Date().toISOString()}));
    }

    if (pathname === '/workspace' && req.method === 'DELETE') {
      if (!identity) return reply(res, 401, {error: 'Authentication required'});
      if (!session) return reply(res, 403, {error: 'Garage deletion requires a password-verified local account'});
      if (!isJsonRequest(req)) return reply(res, 415, {error: 'Content-Type must be application/json'});
      const d = await readJson(req, res, AUTH_BODY_LIMIT);
      if (res.headersSent) return;
      if (hasOwnerFields(d)) return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
      if (d?.confirm !== true || typeof d.currentPassword !== 'string' || !d.currentPassword) {
        return reply(res, 400, {error: 'Confirmation and current password required'});
      }
      await verifyAccountPassword(pool, {accountId: session.accountId, password: d.currentPassword});
      await withTenant(pool, identity, async (client) => deletePersonalData(client, identity));
      return reply(res, 200, {deleted: true, ownerDerivedServerSide: true});
    }

    // Local-dev only: named validation / personal workspaces (never the account tenant path).
    // Allowed: validation-rc1[-slug], personal-garage[-slug]. Does not read/write `local`.
    const DEV_WS = /^\/dev\/workspace(?:\/((?:validation-rc1|personal-garage)(?:-[a-z0-9-]+)?))?\/?$/;
    const devMatch = DEV_WS.exec(pathname);
    if (devMatch) {
      if (!devTools) {
        return reply(res, 403, {error: 'Named workspaces require GL_AUTH_MODE=local and GL_DEV_TOOLS=true on a loopback bind'});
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
        const client = await pool.connect();
        try {
          const {rows} = await client.query(
            `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
            [wsId],
          );
          if (!rows.length) return reply(res, 404, {error: 'Named workspace not found', id: wsId});
          // I4b: expand mirror + pins so /dev readers see verified catalog trees.
          const state = await expandDurableWorkspaceFromClient(client, rows[0].state);
          return reply(res, 200, await annotateWorkspaceRead({
            revision: rows[0].revision,
            state,
            store: 'jsonb',
          }, {
            id: wsId,
            note: 'Named workspace — does not overwrite local',
          }));
        } catch (e) {
          if (
            e.code === 'REFERENCE_PIN_INCOMPLETE'
            || e.code === 'REFERENCE_PIN_DRIFT'
            || e.code === 'UNSUPPORTED_WORKSPACE_STORAGE'
            || e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION'
            || e.code === 'OVERLAY_CONFLICT'
            || e.code === 'OVERLAY_INCOMPATIBLE'
            || e.code === 'missing_release'
            || e.code === 'corrupt_release'
            || e.code === 'incompatible_release'
          ) {
            return reply(res, e.status || 409, {
              error: e.message,
              code: e.code,
              ...(e.reference_status != null ? {reference_status: e.reference_status} : {}),
            });
          }
          throw e;
        } finally {
          client.release();
        }
      }
      if (req.method === 'PUT') {
        const d = await readJson(req, res);
        if (!d) return;
        if (hasOwnerFields(d)) {
          return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
        }
        if (!/^\d+$/.test(String(d.revision)) || d.state?.schema !== 'garageledger-1'
          || !Array.isArray(d.state.cars) || !Array.isArray(d.state.imports)) {
          return reply(res, 400, {error: 'Invalid snapshot'});
        }
        const omit = d.omit_unchanged_references === true;
        if (!omit) {
          try {
            ingest(empty(), d.state);
          } catch (e) {
            return reply(res, 400, {error: e.message});
          }
        }
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const cur = await client.query(
            `SELECT revision::text AS revision${omit ? ', state' : ''} FROM workspaces WHERE id = $1 FOR UPDATE`,
            [wsId],
          );
          const expected = String(d.revision);
          let nextState = d.state;
          if (!cur.rows.length) {
            if (omit) {
              await client.query('ROLLBACK');
              return reply(res, 409, {
                error: 'Server cannot retain catalog references; send a full snapshot',
                code: 'FULL_SAVE_REQUIRED',
              });
            }
            if (expected !== '0') {
              await client.query('ROLLBACK');
              return reply(res, 409, {error: 'Workspace missing; create with revision 0', code: 'REVISION_CONFLICT'});
            }
          } else if (cur.rows[0].revision !== expected) {
            await client.query('ROLLBACK');
            return reply(res, 409, {error: 'Revision conflict', current: cur.rows[0].revision, code: 'REVISION_CONFLICT'});
          } else if (omit) {
            try {
              nextState = await mergePreservedReferences(d.state, cur.rows[0].state, d.reference_fingerprint);
              ingest(empty(), nextState);
            } catch (e) {
              await client.query('ROLLBACK');
              return reply(res, e.status || 409, {error: e.message, code: e.code || 'FULL_SAVE_REQUIRED'});
            }
            if (nextState.catalog == null || typeof nextState.catalog !== 'object' || Array.isArray(nextState.catalog)) {
              await client.query('ROLLBACK');
              return reply(res, 409, {
                error: 'Server cannot retain catalog references; send a full snapshot',
                code: 'FULL_SAVE_REQUIRED',
              });
            }
          }
          if (!cur.rows.length) {
            await client.query(
              `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
              [wsId, JSON.stringify(nextState)],
            );
          } else {
            await client.query(
              `UPDATE workspaces SET revision = revision + 1, state = $2::jsonb WHERE id = $1`,
              [wsId, JSON.stringify(nextState)],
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
            reference_fingerprint: await fingerprintWorkspaceReferences(nextState),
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

    if (pathname !== '/workspace') return reply(res, 404, {error: 'Not found'});
    if (!identity) return reply(res, 401, {error: 'Authentication required'});

    if (req.method === 'GET') {
      try {
        const out = await withTenant(pool, identity, async (client) => readPersonalState(client, identity, storeMode, {expand: false}));
        return reply(res, 200, await annotateWorkspaceRead(out));
      } catch (e) {
        if (
          e.code === 'REFERENCE_PIN_INCOMPLETE'
          || e.code === 'REFERENCE_PIN_DRIFT'
          || e.code === 'UNSUPPORTED_WORKSPACE_STORAGE'
          || e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION'
          || e.code === 'OVERLAY_CONFLICT'
          || e.code === 'OVERLAY_INCOMPATIBLE'
          || e.code === 'missing_release'
          || e.code === 'corrupt_release'
          || e.code === 'incompatible_release'
        ) {
          return reply(res, e.status || 409, {
            error: e.message,
            code: e.code,
            ...(e.reference_status != null ? {reference_status: e.reference_status} : {}),
          });
        }
        throw e;
      }
    }

    if (req.method === 'PUT') {
      const started = performance.now();
      const d = await readJson(req, res);
      const parseMs = Math.round(performance.now() - started);
      if (!d) return;
      // Reject client-supplied owner impersonation fields if present.
      if (hasOwnerFields(d)) {
        return reply(res, 400, {error: 'Client-supplied owner identity is not accepted'});
      }
      if (!/^\d+$/.test(String(d.revision)) || d.state?.schema !== 'garageledger-1' || !Array.isArray(d.state.cars) || !Array.isArray(d.state.imports)) {
        return reply(res, 400, {error: 'Invalid snapshot'});
      }
      const omit = d.omit_unchanged_references === true;
      const pinsOnlyAllowed = workspacePinsOnlyPersistenceAllowed({
        enabled: workspacePinsOnly,
        ownerKey: identity,
        allowOwnerExact: pinsOnlyAllowOwner,
      });
      if (!omit) {
        try {
          ingest(empty(), d.state, {allowPinsOnly: pinsOnlyAllowed});
        } catch (e) {
          return reply(res, 400, {error: e.message});
        }
      }
      try {
        const saved = await savePersonalState(pool, identity, d.revision, d.state, storeMode, {
          omitUnchangedReferences: omit,
          referenceFingerprint: d.reference_fingerprint,
          profile: d.profile === true,
          dropDurableCatalogMirror,
          workspacePinsOnly,
          pinsOnlyAllowOwner,
        });
        const body = {
          revision: saved.revision,
          store: saved.store,
          reference_fingerprint: saved.referenceFingerprint,
        };
        if (d.profile === true) {
          body.profile = {
            parse_ms: parseMs,
            ...(saved.profile || {}),
            total_ms: Math.round(performance.now() - started),
          };
        }
        return reply(res, 200, body);
      } catch (e) {
        if (e.code === 'REVISION_CONFLICT') {
          return reply(res, 409, {error: e.message, code: e.code, ...(e.current != null ? {current: e.current} : {})});
        }
        if (
          e.code === 'REFERENCE_FINGERPRINT_MISMATCH'
          || e.code === 'FULL_SAVE_REQUIRED'
          || e.code === 'INVALID_SNAPSHOT'
          || e.code === 'REFERENCE_PIN_INCOMPLETE'
          || e.code === 'REFERENCE_PIN_DRIFT'
          || e.code === 'UNSUPPORTED_WORKSPACE_STORAGE'
          || e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION'
          || e.code === 'OVERLAY_CONFLICT'
          || e.code === 'OVERLAY_INCOMPATIBLE'
          || e.code === 'UNRECOVERABLE_REFERENCE'
          || e.code === 'REFERENCE_RESTORE_CONFLICT'
          || e.code === 'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR'
          || e.code === 'missing_release'
          || e.code === 'corrupt_release'
          || e.code === 'incompatible_release'
        ) {
          return reply(res, e.status || 409, {
            error: e.message,
            code: e.code,
            ...(e.reference_status != null ? {reference_status: e.reference_status} : {}),
          });
        }
        throw e;
      }
    }

    return reply(res, 405, {error: 'Method not allowed'});
  } catch (e) {
    if (e instanceof AuthError) {
      const headers = e.retryAfterSeconds ? {'Retry-After': String(e.retryAfterSeconds)} : {};
      return reply(res, e.status, {error: e.message, code: e.code}, headers);
    }
    if (e instanceof ClaimError) return reply(res, e.status, {error: e.message});
    console.error(e.message);
    if (e.code === 'MISSING_TENANT') return reply(res, 401, {error: 'Missing tenant context'});
    reply(res, 503, {error: 'Database unavailable or request failed'});
  }
}).listen(port, bind, () => console.log(`Local API http://${bind}:${port} mode=${authConfig.mode} store=${storeMode} rls=${pools.rlsEnforced} devTools=${devTools} catalogMirror=${dropDurableCatalogMirror ? 'drop' : 'keep'} pinsOnly=${workspacePinsOnly ? 'on' : 'off'}`));
