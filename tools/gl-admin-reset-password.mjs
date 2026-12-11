import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';
import {parseArgs} from 'node:util';
import pg from 'pg';
import {adminResetPassword, AuthError, MAX_PASSWORD_LENGTH, normalizeUsername} from '../server/password-auth.mjs';

const usage = `Usage: gl-admin-reset-password.sh --db-port PORT --username NAME
  [--db-host HOST] [--db-name DATABASE] [--db-user ROLE]
  [--i-understand-live-5545] [--allow-frozen-account=tw5126]
See docs/AUTH.md for database credentials and live-target confirmation.`;

class OperatorError extends Error {}

function options() {
  try {
    return parseArgs({options: {
      'db-port': {type: 'string'},
      'db-host': {type: 'string', default: '127.0.0.1'},
      'db-name': {type: 'string', default: 'garageledger'},
      'db-user': {type: 'string', default: 'garageledger'},
      username: {type: 'string'},
      'i-understand-live-5545': {type: 'boolean'},
      'allow-frozen-account': {type: 'string'},
      help: {type: 'boolean'},
    }}).values;
  } catch {
    // Argument parser errors can quote arbitrary user input.
    throw new OperatorError(usage);
  }
}

function checkPort(port, liveConfirmed) {
  if (port === 5544) throw new OperatorError('Refusing port 5544 (Auction ETL).');
  if (port === 5545 && !liveConfirmed) throw new OperatorError(
    'Refusing live port 5545 without --i-understand-live-5545 and GL_ADMIN_RESET_CONFIRM_LIVE_5545=1.',
  );
}

async function passwordPair() {
  if (process.env.GL_ADMIN_RESET_ALLOW_ENV === '1') {
    if (process.env.GL_ADMIN_NEW_PASSWORD !== undefined) {
      return [process.env.GL_ADMIN_NEW_PASSWORD, process.env.GL_ADMIN_NEW_PASSWORD];
    }
    if (!process.stdin.isTTY) {
      const chunks = [];
      let size = 0;
      try {
        for await (const chunk of process.stdin) {
          size += chunk.length;
          if (size > MAX_PASSWORD_LENGTH * 12 + 512) throw Error();
          chunks.push(chunk);
        }
        const {newPassword, confirmation} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof newPassword !== 'string' || typeof confirmation !== 'string') throw Error();
        return [newPassword, confirmation];
      } catch {
        throw new OperatorError('Expected test input JSON with newPassword and confirmation strings.');
      }
    }
  }
  if (!process.stdin.isTTY) throw new OperatorError('A terminal is required for hidden password entry.');
  // readline handles editing and terminal restoration. Discard its echo, including on paste.
  const muted = new Writable({write(_chunk, _encoding, done) { done(); }});
  const rl = createInterface({input: process.stdin, output: muted, terminal: true, historySize: 0});
  rl.once('SIGINT', () => rl.close());
  const lines = rl[Symbol.asyncIterator]();
  try {
    const pair = [];
    for (const prompt of ['New password: ', 'Confirm new password: ']) {
      process.stderr.write(prompt);
      const {value, done} = await lines.next();
      if (done) throw new OperatorError('Password entry cancelled.');
      pair.push(value);
      process.stderr.write('\n');
    }
    return pair;
  } finally {
    rl.close();
  }
}

async function main() {
  const args = options();
  if (args.help) return console.log(usage);
  const port = Number(args['db-port']);
  if (!/^[0-9]+$/.test(args['db-port'] ?? '') || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new OperatorError('An explicit --db-port in the range 1–65535 is required.');
  }
  const liveConfirmed = args['i-understand-live-5545'] && process.env.GL_ADMIN_RESET_CONFIRM_LIVE_5545 === '1';
  checkPort(port, liveConfirmed);
  const username = normalizeUsername(args.username);
  if (username === 'tw5126' && args['allow-frozen-account'] !== username) {
    throw new OperatorError('Refusing frozen account tw5126.');
  }
  const host = args['db-host'], database = args['db-name'], user = args['db-user'];
  if (!host || host.includes('/') || !database || !user) throw new OperatorError('Specify a TCP host, database and user.');
  const [newPassword, confirmation] = await passwordPair();
  if (newPassword !== confirmation) throw new OperatorError('New passwords do not match.');
  const pool = new pg.Pool({
    host, port, database, user, password: process.env.GL_DB_PASSWORD || process.env.PGPASSWORD,
    connectionTimeoutMillis: 5000,
    async onConnect(client) {
      const {rows: [row]} = await client.query('SELECT current_database() AS db, current_user AS usr, inet_server_port() AS port');
      checkPort(row.port, liveConfirmed);
      // Compose maps the explicit host port to PostgreSQL's container port 5432.
      if (row.db !== database || row.usr !== user || (row.port !== port && row.port !== 5432)) {
        throw new OperatorError('PostgreSQL database, user or server port does not match the requested target.');
      }
    },
  });
  try {
    console.log(JSON.stringify(await adminResetPassword(pool, {username, newPassword})));
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  // PostgreSQL diagnostics may include query parameters or a failing row. Never print them.
  console.error(error instanceof OperatorError || error instanceof AuthError ? error.message : 'Database recovery operation failed.');
  process.exitCode = 1;
});
