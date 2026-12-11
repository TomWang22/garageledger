import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAIM_CONFIRM_PHRASE,
  ClaimError,
  applyClaim,
  claimCounts,
  previewClaim,
  stateFingerprint,
} from '../server/workspace-claim.mjs';

// Synthetic ids only — never the live personal-garage row.
const SOURCE = 'personal-garage-pr32-claim-fixture';
const OWNER = 'account:11111111-2222-4333-8444-555555555555';

const norm = (sql) => sql.replace(/\s+/g, ' ').trim();

function fixtureState(cars = 3) {
  return {
    schema: 'garageledger-1',
    imports: [{at: '2026-12-01'}],
    catalog: {},
    cars: Array.from({length: cars}, (_, i) => ({
      raw: {carId: `car-${i}`, car: `Car ${i}`},
      active: i !== 2,
      status: i === 0 ? 'verified' : 'draft',
    })),
  };
}

/** In-memory workspaces/personal_garages covering only the claim module's SQL. */
function createClaimPool({workspaces = {}, garages = {}} = {}) {
  let data = {
    workspaces: new Map(Object.entries(workspaces).map(([id, row]) => [id, {...row}])),
    garages: new Map(Object.entries(garages).map(([key, row]) => [key, {...row}])),
    runs: [],
  };
  const clone = () => ({
    workspaces: new Map([...data.workspaces].map(([k, v]) => [k, {...v}])),
    garages: new Map([...data.garages].map(([k, v]) => [k, {...v}])),
    runs: data.runs.map((r) => ({...r})),
  });
  function run(sql, params = []) {
    const q = norm(sql);
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(q)) return {rows: []};
    if (q.startsWith('SELECT revision::text AS revision, state FROM workspaces WHERE id = $1')) {
      const row = data.workspaces.get(params[0]);
      return {rows: row ? [{revision: String(row.revision), state: structuredClone(row.state)}] : []};
    }
    if (q.startsWith('SELECT id, revision::text AS revision, state FROM workspaces WHERE id = ANY')) {
      return {rows: params[0].filter((id) => data.workspaces.has(id)).sort().map((id) => ({
        id, revision: String(data.workspaces.get(id).revision), state: structuredClone(data.workspaces.get(id).state),
      }))};
    }
    if (q.startsWith('SELECT g.id, count(v.id)')) {
      const g = data.garages.get(params[0]);
      return {rows: g ? [{id: g.id, vehicles: g.vehicles}] : []};
    }
    if (q === 'SELECT 1 FROM workspaces WHERE id = $1') return {rows: data.workspaces.has(params[0]) ? [{}] : []};
    if (q.startsWith('DELETE FROM workspaces WHERE id = $1')) {
      data.workspaces.delete(params[0]);
      return {rows: []};
    }
    if (q.startsWith('DELETE FROM personal_garages WHERE owner_key = $1')) {
      data.garages.delete(params[0]);
      return {rows: []};
    }
    if (q.startsWith('UPDATE workspaces SET id = $2')) {
      const row = data.workspaces.get(params[0]);
      if (row) {
        data.workspaces.delete(params[0]);
        data.workspaces.set(params[1], row);
      }
      return {rows: []};
    }
    if (q.startsWith('UPDATE personal_garages SET owner_key = $2')) {
      const row = data.garages.get(params[0]);
      if (row) {
        data.garages.delete(params[0]);
        data.garages.set(params[1], row);
      }
      return {rows: []};
    }
    if (q.startsWith('UPDATE personal_migration_runs SET owner_key = $2')) return {rows: []};
    throw new Error(`claim fake: unhandled SQL: ${q}`);
  }
  return {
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
          if (q === 'BEGIN') saved = clone();
          if (q === 'ROLLBACK' && saved) data = saved;
          return run(sql, params);
        },
        release() {},
      };
    },
  };
}

async function rejectsClaim(promise, status) {
  await assert.rejects(promise, (e) => e instanceof ClaimError && e.status === status);
}

test('fingerprint is key-order independent and changes with content', () => {
  assert.equal(stateFingerprint({a: 1, b: [1, {c: 2, d: 3}]}), stateFingerprint({b: [1, {d: 3, c: 2}], a: 1}));
  assert.notEqual(stateFingerprint({a: 1}), stateFingerprint({a: 2}));
  assert.match(stateFingerprint(fixtureState()), /^[0-9a-f]{64}$/);
  assert.deepEqual(claimCounts(fixtureState()), {cars: 3, active: 2, imports: 1, byStatus: {verified: 1, draft: 2}});
});

test('preview reports revision, counts, fingerprint and an empty destination', async () => {
  const state = fixtureState();
  const pool = createClaimPool({workspaces: {[SOURCE]: {revision: 4, state}}});
  const preview = await previewClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER});
  assert.equal(preview.revision, '4');
  assert.equal(preview.fingerprint, stateFingerprint(state));
  assert.equal(preview.counts.cars, 3);
  assert.equal(preview.destination.exists, false);
  assert.equal(preview.canApply, true);
  assert.equal(preview.confirmPhrase, CLAIM_CONFIRM_PHRASE);
  assert.ok(pool.data.workspaces.has(SOURCE), 'preview is read-only');
});

test('claim refuses validation, local, account and unknown sources', async () => {
  const pool = createClaimPool({workspaces: {
    'validation-rc1-276': {revision: 9, state: fixtureState()},
    local: {revision: 1, state: fixtureState()},
  }});
  for (const sourceWorkspaceId of ['validation-rc1-276', 'validation-rc1', 'local', OWNER, 'personal-garage/../local', '', undefined]) {
    await rejectsClaim(previewClaim(pool, {sourceWorkspaceId, ownerKey: OWNER}), 400);
    await rejectsClaim(applyClaim(pool, {sourceWorkspaceId, ownerKey: OWNER, expectedRevision: '9', confirmPhrase: CLAIM_CONFIRM_PHRASE}), 400);
  }
  await rejectsClaim(previewClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER}), 404);
  for (const ownerKey of ['local', 'personal-garage', 'account:not-a-uuid', undefined]) {
    await rejectsClaim(previewClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey}), 401);
  }
  assert.equal(pool.data.workspaces.get('validation-rc1-276').revision, 9);
  assert.equal(pool.data.workspaces.get('local').revision, 1);
});

test('apply requires the typed phrase and the previewed revision', async () => {
  const pool = createClaimPool({workspaces: {[SOURCE]: {revision: 4, state: fixtureState()}}});
  const base = {sourceWorkspaceId: SOURCE, ownerKey: OWNER, expectedRevision: '4'};
  await rejectsClaim(applyClaim(pool, {...base}), 400);
  await rejectsClaim(applyClaim(pool, {...base, confirmPhrase: 'claim-personal-garage'}), 400);
  await rejectsClaim(applyClaim(pool, {...base, confirmPhrase: CLAIM_CONFIRM_PHRASE, expectedRevision: undefined}), 400);
  await rejectsClaim(applyClaim(pool, {...base, confirmPhrase: CLAIM_CONFIRM_PHRASE, expectedRevision: '3'}), 409);
  assert.ok(pool.data.workspaces.has(SOURCE));
  assert.equal(pool.data.workspaces.has(OWNER), false);
});

test('apply re-keys the workspace and normalized garage while preserving revision and fingerprint', async () => {
  const state = fixtureState();
  const pool = createClaimPool({
    workspaces: {[SOURCE]: {revision: 4, state}},
    garages: {[SOURCE]: {id: 'g-1', vehicles: 3}},
  });
  const preview = await previewClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER});
  const out = await applyClaim(pool, {
    sourceWorkspaceId: SOURCE,
    ownerKey: OWNER,
    expectedRevision: preview.revision,
    confirmPhrase: CLAIM_CONFIRM_PHRASE,
  });
  assert.equal(out.claimed, true);
  assert.equal(out.revision, '4');
  assert.equal(out.fingerprint, preview.fingerprint);
  assert.deepEqual(out.counts, preview.counts);
  assert.equal(pool.data.workspaces.has(SOURCE), false);
  assert.equal(pool.data.workspaces.get(OWNER).revision, 4);
  assert.equal(pool.data.garages.get(OWNER).id, 'g-1');
  assert.equal(pool.data.garages.has(SOURCE), false);
  await rejectsClaim(applyClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE}), 404);
});

test('apply refuses a destination that already has cars and leaves both rows intact', async () => {
  const pool = createClaimPool({workspaces: {
    [SOURCE]: {revision: 4, state: fixtureState()},
    [OWNER]: {revision: 2, state: fixtureState(1)},
  }});
  const preview = await previewClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER});
  assert.equal(preview.canApply, false);
  assert.equal(preview.destination.cars, 1);
  await rejectsClaim(applyClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE}), 409);
  assert.equal(pool.data.workspaces.get(SOURCE).revision, 4);
  assert.equal(pool.data.workspaces.get(OWNER).revision, 2);

  const normalizedOnly = createClaimPool({
    workspaces: {[SOURCE]: {revision: 4, state: fixtureState()}},
    garages: {[OWNER]: {id: 'g-2', vehicles: 5}},
  });
  await rejectsClaim(applyClaim(normalizedOnly, {sourceWorkspaceId: SOURCE, ownerKey: OWNER, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE}), 409);
});

test('apply replaces an empty destination workspace', async () => {
  const pool = createClaimPool({workspaces: {
    [SOURCE]: {revision: 4, state: fixtureState()},
    [OWNER]: {revision: 1, state: fixtureState(0)},
  }});
  const out = await applyClaim(pool, {sourceWorkspaceId: SOURCE, ownerKey: OWNER, expectedRevision: '4', confirmPhrase: CLAIM_CONFIRM_PHRASE});
  assert.equal(out.revision, '4');
  assert.equal(pool.data.workspaces.get(OWNER).state.cars.length, 3);
});
