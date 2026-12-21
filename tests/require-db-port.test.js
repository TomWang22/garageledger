import test from 'node:test';
import assert from 'node:assert/strict';
import {requireGarageLedgerPort} from '../tools/require-db-port.mjs';

test('operator tools require an explicit GarageLedger port and refuse 5544 and 5545', () => {
  assert.equal(requireGarageLedgerPort({GL_DB_PORT: '5556'}), 5556);
  assert.equal(requireGarageLedgerPort({GL_DB_PORT: '5546'}), 5546);
  assert.throws(() => requireGarageLedgerPort({}), /GL_DB_PORT is required/);
  assert.throws(() => requireGarageLedgerPort({GL_DB_PORT: '5545'}), /5545/);
  assert.throws(() => requireGarageLedgerPort({GL_DB_PORT: '5544'}), /5544/);
});
