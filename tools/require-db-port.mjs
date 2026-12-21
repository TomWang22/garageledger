/** Fail closed unless the operator names a GarageLedger port. Retired 5545 and ETL 5544 are refused. */
export function requireGarageLedgerPort(env = process.env) {
  const raw = env.GL_DB_PORT;
  if (raw === undefined || raw === '') {
    throw new Error('GL_DB_PORT is required. Use isolated Postgres 5556, or the fresh-install probe on 5546.');
  }
  const port = Number(raw);
  if (port === 5544 || port === 5545) {
    throw new Error(`Refusing GL_DB_PORT=${port} (Auction ETL 5544 or retired Compose 5545).`);
  }
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid GL_DB_PORT=${raw}`);
  }
  return port;
}
