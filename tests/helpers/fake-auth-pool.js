/**
 * In-memory stand-in for the PostgreSQL auth tables used by server/password-auth.mjs.
 * Matches the module's SQL by statement shape; unknown SQL throws so drift is loud.
 * Real-database coverage lives in tests/integration/auth-accounts.test.js.
 */
import {randomUUID} from 'node:crypto';

const norm = (sql) => sql.replace(/\s+/g, ' ').trim();

export function createFakeAuthPool() {
  let data = {accounts: [], sessions: [], attempts: new Map()};
  const log = [];

  function run(sql, params = []) {
    const q = norm(sql);
    log.push(q);
    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return {rows: [], rowCount: 0};
    if (q.startsWith('SELECT pg_advisory_xact_lock')) return {rows: [{}], rowCount: 1};
    if (q.startsWith('SELECT EXISTS (SELECT 1 FROM accounts)')) {
      return {rows: [{present: data.accounts.length > 0}], rowCount: 1};
    }
    if (q === 'SELECT 1 FROM accounts LIMIT 1') {
      const rows = data.accounts.slice(0, 1).map(() => ({'?column?': 1}));
      return {rows, rowCount: rows.length};
    }
    if (q.startsWith('INSERT INTO accounts(')) {
      const [username, passwordHash, now] = params;
      if (data.accounts.some((a) => a.username === username)) throw Object.assign(new Error('duplicate username'), {code: '23505'});
      const row = {id: randomUUID(), username, password_hash: passwordHash, created_at: now, updated_at: now, password_changed_at: now};
      data.accounts.push(row);
      return {rows: [{id: row.id, username: row.username}], rowCount: 1};
    }
    if (q.startsWith('SELECT id, username::text AS username, password_hash FROM accounts WHERE username = $1')) {
      const rows = data.accounts.filter((a) => a.username === params[0]).map(({id, username, password_hash}) => ({id, username, password_hash}));
      return {rows, rowCount: rows.length};
    }
    if (q.startsWith('SELECT password_hash FROM accounts WHERE id = $1')) {
      const rows = data.accounts.filter((a) => a.id === params[0]).map(({password_hash}) => ({password_hash}));
      return {rows, rowCount: rows.length};
    }
    if (q === 'SELECT id FROM accounts WHERE id = $1 AND password_hash = $2 FOR SHARE') {
      const rows = data.accounts.filter(a => a.id === params[0] && a.password_hash === params[1]).map(({id}) => ({id}));
      return {rows, rowCount: rows.length};
    }
    if (q.startsWith('UPDATE accounts SET password_hash = $2')) {
      const byName = q.includes('WHERE username = $1 RETURNING id, username::text AS username');
      const account = data.accounts.find(a => byName ? a.username === params[0] : a.id === params[0] && a.password_hash === params[3]);
      if (!account) return {rows: [], rowCount: 0};
      Object.assign(account, {password_hash: params[1], password_changed_at: params[2], updated_at: params[2]});
      return {rows: byName ? [{id: account.id, username: account.username}] : [], rowCount: 1};
    }
    if (q.startsWith('INSERT INTO sessions(')) {
      const [accountId, tokenHash, csrfSecret, expiresAt, createdAt, ipHash, userAgentHash] = params;
      if (!data.accounts.some((a) => a.id === accountId)) throw new Error('session FK violation');
      const row = {
        id: randomUUID(), account_id: accountId, token_hash: tokenHash, csrf_secret: csrfSecret,
        expires_at: expiresAt, created_at: createdAt, revoked_at: null, ip_hash: ipHash, user_agent_hash: userAgentHash,
      };
      data.sessions.push(row);
      return {rows: [{id: row.id}], rowCount: 1};
    }
    if (q.startsWith('UPDATE sessions SET revoked_at = $2 WHERE token_hash = $1')) {
      const hits = data.sessions.filter((s) => s.token_hash === params[0] && !s.revoked_at);
      for (const s of hits) s.revoked_at = params[1];
      return {rows: [], rowCount: hits.length};
    }
    if (q.startsWith('UPDATE sessions SET revoked_at = $2 WHERE account_id = $1')) {
      const hits = data.sessions.filter((s) => s.account_id === params[0] && !s.revoked_at);
      for (const s of hits) s.revoked_at = params[1];
      return {rows: [], rowCount: hits.length};
    }
    if (q.startsWith('SELECT s.id AS session_id')) {
      const [tokenHash, now] = params;
      const rows = data.sessions
        .filter((s) => s.token_hash === tokenHash && !s.revoked_at && new Date(s.expires_at) > new Date(now))
        .map((s) => ({
          session_id: s.id,
          account_id: s.account_id,
          csrf_secret: s.csrf_secret,
          username: data.accounts.find((a) => a.id === s.account_id).username,
        }));
      return {rows, rowCount: rows.length};
    }
    if (q.startsWith('SELECT attempt_key, fail_count, window_start FROM login_attempts')) {
      const rows = params[0].filter((k) => data.attempts.has(k)).map((k) => ({attempt_key: k, ...data.attempts.get(k)}));
      return {rows, rowCount: rows.length};
    }
    if (q.startsWith('INSERT INTO login_attempts(')) {
      const [key, now, floor] = params;
      const prev = data.attempts.get(key);
      if (!prev || new Date(prev.window_start) <= new Date(floor)) data.attempts.set(key, {fail_count: 1, window_start: now});
      else data.attempts.set(key, {fail_count: prev.fail_count + 1, window_start: prev.window_start});
      return {rows: [], rowCount: 1};
    }
    if (q.startsWith('DELETE FROM login_attempts WHERE attempt_key = ANY')) {
      let n = 0;
      for (const k of params[0]) if (data.attempts.delete(k)) n += 1;
      return {rows: [], rowCount: n};
    }
    throw new Error(`fake-auth-pool: unhandled SQL: ${q}`);
  }

  function snapshot() {
    return {
      accounts: data.accounts.map((a) => ({...a})),
      sessions: data.sessions.map((s) => ({...s})),
      attempts: new Map([...data.attempts].map(([k, v]) => [k, {...v}])),
    };
  }

  const pool = {
    log,
    get data() {
      return data;
    },
    async query(sql, params) {
      return run(sql, params);
    },
    async connect() {
      let saved = null;
      return {
        async query(sql, params) {
          const q = norm(sql);
          if (q === 'BEGIN') saved = snapshot();
          if (q === 'ROLLBACK' && saved) data = saved;
          if (q === 'COMMIT') saved = null;
          return run(sql, params);
        },
        release() {},
      };
    },
  };
  return pool;
}
