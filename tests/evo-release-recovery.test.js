/**
 * Stage G: EVO release recovery tooling (guards, pure inventory / pin / recovery
 * check / comparison logic, rehearsal seed plan, measurement guards, and static
 * safety of the backup and rehearsal scripts). Synthetic fixtures only; no database.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {
  RECOVERY_SCHEMA,
  RECOVERY_STATUSES,
  compareSnapshots,
  evoConfigurationInventory,
  isolationSummary,
  pinMetadata,
  readBaseline,
  recoveryCheck,
  resolveRecoveryPlan,
  runRecovery,
  summarizeRecoveryChecks,
  verifyReleaseContentFiles,
  writeRecoverySnapshot,
} from '../tools/evo-release-recovery.mjs';
import {rehearsalCars, resolveSeedPlan, verifyRehearsalChecks} from '../tools/evo-restore-rehearsal-seed.mjs';
import {resolveMeasurePlan, stats} from '../tools/evo-release-measure.mjs';
import {assembleEvoVehicleRow, attachEvoReleaseIdentity} from '../src/evo-catalog-release.js';
import {CAST_IRON_EQUIPPED, SHELBY_ID, shelbyBundle, shelbyCar, shelbyEvoConfiguration} from './helpers/evo-shelby-fixture.js';

const RELEASE = {id: '41', provider: 'asec-evo', version: 'fixture-t0', sha256: 'a'.repeat(64)};

function pinnedCar(releaseId, overrides = {}) {
  const config = shelbyEvoConfiguration();
  return shelbyCar({evoConfiguration: {...config, reference_selection: {...config.reference_selection, release_id: releaseId}, ...overrides}});
}

function servedRow(release = RELEASE) {
  return {status: 'ok', row: assembleEvoVehicleRow(SHELBY_ID, {asec: attachEvoReleaseIdentity(shelbyBundle(), release)})};
}

test('default action is a dry run with no database access', async () => {
  const plan = resolveRecoveryPlan([], {});
  assert.equal(plan.action, 'dry-run');
  assert.equal(plan.db, null);
  assert.match((await runRecovery(plan)).mutations, /never writes/);
});

test('port guards: 5544 refused; operator snapshots need confirmation; compare is 5556-only', () => {
  assert.throws(() => resolveRecoveryPlan(['--snapshot', '--port=5544', '--confirm-readonly-operator-db']), /Auction ETL/);
  assert.throws(() => resolveRecoveryPlan(['--snapshot'], {GL_DB_PORT: '5545'}), /--confirm-readonly-operator-db/);
  const operator = resolveRecoveryPlan(['--snapshot', '--confirm-readonly-operator-db'], {GL_DB_PORT: '5545'});
  assert.equal(operator.db.operatorDb, true);
  assert.throws(
    () => resolveRecoveryPlan(['--compare', '--baseline=x', '--confirm-readonly-operator-db'], {GL_DB_PORT: '5545'}),
    /disposable port 5556 only/,
  );
  assert.throws(() => resolveRecoveryPlan(['--compare'], {GL_DB_PORT: '5556'}), /--baseline/);
  assert.throws(() => resolveRecoveryPlan(['--snapshot', '--compare']), /not both/);
  assert.throws(() => resolveRecoveryPlan(['--snapshot', '--database=x;drop'], {GL_DB_PORT: '5556'}), /Invalid --database/);
  assert.throws(() => resolveRecoveryPlan(['--snapshot', '--schema=Bad'], {GL_DB_PORT: '5556'}), /Invalid --schema/);
  assert.throws(() => resolveRecoveryPlan(['--apply']), /Unknown flag/);
  const disposable = resolveRecoveryPlan(['--compare', '--baseline=/tmp/x', '--database=gl_restore_rehearsal_1_a'], {GL_DB_PORT: '5556'});
  assert.equal(disposable.db.database, 'gl_restore_rehearsal_1_a');
  assert.equal(disposable.db.operatorDb, false);
});

test('inventory records saved pointers only — historical flags never become configurations', () => {
  const flagOnly = shelbyCar({evoConfiguration: null, raw: {carId: 'flag-only'}});
  const rows = evoConfigurationInventory('account:x', {cars: [pinnedCar('41'), flagOnly]});
  assert.equal(rows.length, 1);
  assert.deepEqual(
    {provider: rows[0].provider, release_id: rows[0].release_id, version: rows[0].version, active_mode: rows[0].active_mode},
    {provider: 'asec', release_id: '41', version: 'fixture-t0', active_mode: 'evo'},
  );
  assert.deepEqual(rows[0].equipped, CAST_IRON_EQUIPPED);
  assert.ok(!('raw' in rows[0]) && rows[0].bytes > 0);
});

test('pin metadata reports resolvable, missing, cross-provider and unpinned selections', () => {
  const configs = [
    ...evoConfigurationInventory('a', {cars: [pinnedCar('41')]}),
    ...evoConfigurationInventory('b', {cars: [pinnedCar('41')]}),
    ...evoConfigurationInventory('c', {cars: [pinnedCar('42')]}),
    ...evoConfigurationInventory('d', {cars: [pinnedCar('999')]}),
    ...evoConfigurationInventory('e', {cars: [pinnedCar(null)]}),
  ];
  const catalog = {
    status: 'ok',
    releases: [
      {release_id: '41', provider: 'asec-evo', version: 'fixture-t0', sha256_verified: true},
      {release_id: '42', provider: 'a9garage-evo', version: 'fixture-t0', sha256_verified: true},
    ],
    pointers: [],
  };
  const pins = pinMetadata(configs, catalog);
  const byId = Object.fromEntries(pins.pinned.map((row) => [row.release_id, row]));
  assert.equal(byId['41'].references, 2);
  assert.equal(byId['41'].exists, true);
  assert.equal(byId['41'].version_matches, true);
  assert.equal(byId['42'].exists, false);
  assert.equal(byId['42'].provider_mismatch, true);
  assert.equal(byId['999'].exists, false);
  assert.equal(pins.unpinned_selections, 1);
  assert.equal(pins.pointer_activated, false);
  assert.equal(pins.all_pins_resolvable, false);
});

test('recovery checks mirror the runtime loader for every outcome', () => {
  const [config] = evoConfigurationInventory('w', {cars: [pinnedCar('41')]});
  assert.equal(recoveryCheck(config, servedRow()).status, 'recoverable');
  assert.equal(recoveryCheck(config, servedRow()).served_release_id, '41');
  assert.equal(recoveryCheck(config, null).status, 'catalog_not_migrated');
  assert.equal(recoveryCheck(config, {status: 'not_migrated', row: null}).status, 'catalog_not_migrated');
  const unavailable = {status: 'ok', row: assembleEvoVehicleRow(SHELBY_ID, {unavailable: {asec: {release_id: '41', reason: 'evo_reference_release_unavailable'}}})};
  assert.equal(recoveryCheck(config, unavailable).status, 'release_unavailable');
  const vehicleMissing = {status: 'ok', row: assembleEvoVehicleRow(SHELBY_ID, {unavailable: {asec: {release_id: '41', reason: 'evo_reference_release_vehicle_missing'}}})};
  assert.equal(recoveryCheck(config, vehicleMissing).status, 'release_vehicle_missing');
  assert.equal(recoveryCheck(config, servedRow({...RELEASE, id: '40'})).status, 'release_unavailable', 'never accept a substitute release');

  const [unpinned] = evoConfigurationInventory('w', {cars: [pinnedCar(null)]});
  assert.equal(recoveryCheck(unpinned, {status: 'ok', row: null}).status, 'pointer_inactive');

  const [missingPart] = evoConfigurationInventory('w', {cars: [pinnedCar('41', {equipped: {...CAST_IRON_EQUIPPED, engine: 'engine_gone'}})]});
  const missing = recoveryCheck(missingPart, servedRow());
  assert.equal(missing.status, 'component_missing');
  assert.deepEqual(missing.missing_components, ['engine:engine_gone']);

  const [partial] = evoConfigurationInventory('w', {cars: [pinnedCar('41', {equipped: {...CAST_IRON_EQUIPPED, specialPack: null}})]});
  assert.equal(recoveryCheck(partial, servedRow()).status, 'recoverable_incomplete');

  const [standard] = evoConfigurationInventory('w', {cars: [pinnedCar('41', {active_mode: 'standard'})]});
  assert.equal(recoveryCheck(standard, null).status, 'standard_mode');
  const [noProvider] = evoConfigurationInventory('w', {cars: [pinnedCar('41', {reference_selection: null})]});
  assert.equal(recoveryCheck(noProvider, null).status, 'provider_unselected');

  const summary = summarizeRecoveryChecks([missing, recoveryCheck(config, servedRow())]);
  assert.deepEqual(Object.keys(summary), [...RECOVERY_STATUSES]);
  assert.equal(summary.component_missing, 1);
  assert.equal(summary.recoverable, 1);
});

test('isolation summary flags account workspaces without an owning account', () => {
  const accountId = '00000000-0000-4000-8000-000000000001';
  const orphanId = '00000000-0000-4000-8000-000000000002';
  const accounts = {rows: [{account_id: accountId, username: 'a', workspace_id: `account:${accountId}`, has_workspace: true}]};
  const workspaces = [{id: `account:${accountId}`}, {id: `account:${orphanId}`}, {id: 'personal-garage'}];
  const configs = [{workspace_id: `account:${accountId}`}];
  const summary = isolationSummary(accounts, workspaces, configs);
  assert.equal(summary.ok, false);
  assert.equal(summary.legacy_workspaces, 1);
  assert.deepEqual(summary.orphan_account_workspaces, ['account:00000000…']);
  assert.equal(summary.by_account[0].evo_configurations, 1);
  assert.equal(isolationSummary(accounts, workspaces.slice(0, 1), configs).ok, true);
});

function snapshotFixture() {
  const configs = evoConfigurationInventory('account:a', {cars: [pinnedCar('41')]});
  const catalog = {
    status: 'ok',
    releases: [{release_id: '41', provider: 'asec-evo', version: 'fixture-t0', sha256: 'a', recomputed_sha256: 'a', sha256_verified: true, vehicle_count: 1, part_count: 9}],
    pointers: [],
    pointer_events: [],
  };
  return {
    schema: RECOVERY_SCHEMA,
    accounts: {rows: [{account_id: 'a', username: 'u', workspace_id: 'account:a', has_workspace: true}]},
    workspaces: [{id: 'account:a', revision: '3', fingerprint: 'f', state_md5: 'm'}],
    evo_configurations: configs,
    catalog,
    pins: pinMetadata(configs, catalog),
    recovery_checks: {rows: configs.map((c) => recoveryCheck(c, servedRow()))},
  };
}

test('snapshot comparison passes on identical restores and pinpoints every drift', () => {
  const baseline = snapshotFixture();
  assert.deepEqual(compareSnapshots(baseline, structuredClone(baseline)).differences, []);

  const drifted = structuredClone(baseline);
  drifted.workspaces[0].revision = '4';
  drifted.evo_configurations[0].release_id = '40';
  drifted.catalog.releases[0].recomputed_sha256 = 'b';
  drifted.catalog.releases[0].sha256_verified = false;
  drifted.catalog.pointers.push({provider: 'asec-evo', release_id: '41', previous_release_id: null});
  drifted.recovery_checks.rows[0].status = 'release_unavailable';
  const result = compareSnapshots(baseline, drifted);
  assert.equal(result.ok, false);
  const sections = new Set(result.differences.map((d) => d.section));
  for (const section of ['workspaces', 'evo_configurations', 'catalog.releases', 'catalog.pointers', 'recovery_checks', 'catalog.release_integrity']) {
    assert.ok(sections.has(section), section);
  }
});

test('snapshots are private, outside the public tree, and release content re-hashes', () => {
  assert.throws(() => writeRecoverySnapshot(path.resolve('docs'), {snapshot: {}}), /public tree/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-evo-recovery-'));
  try {
    const snapshot = snapshotFixture();
    const content = '{"vehicles":[]}';
    snapshot.catalog.releases[0].sha256 = createHash('sha256').update(content).digest('hex');
    const file = writeRecoverySnapshot(dir, {snapshot, contents: [{file: 'asec-evo-41.json', content}]});
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(readBaseline(dir).schema, RECOVERY_SCHEMA);
    assert.deepEqual(verifyReleaseContentFiles(dir, snapshot).map((r) => r.ok), [true]);
    fs.writeFileSync(path.join(dir, 'releases', 'asec-evo-41.json'), '{"tampered":true}');
    assert.deepEqual(verifyReleaseContentFiles(dir, snapshot).map((r) => r.ok), [false]);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('rehearsal seeding is refused outside disposable 5556 rehearsal databases', () => {
  const ok = ['--seed', '--database=gl_restore_rehearsal_20261213_a', '--confirm-disposable'];
  assert.equal(resolveSeedPlan(ok, {GL_DB_PORT: '5556'}).db.database, 'gl_restore_rehearsal_20261213_a');
  assert.throws(() => resolveSeedPlan(ok, {GL_DB_PORT: '5545'}), /5556 only/);
  assert.throws(() => resolveSeedPlan(ok, {GL_DB_PORT: '5544'}), /5556 only/);
  assert.throws(() => resolveSeedPlan(['--seed', '--database=garageledger', '--confirm-disposable'], {GL_DB_PORT: '5556'}), /disposable/);
  assert.throws(() => resolveSeedPlan(['--seed', '--database=gl_restore_rehearsal_x'], {GL_DB_PORT: '5556'}), /--confirm-disposable/);
  assert.throws(() => resolveSeedPlan(['--seed', '--verify']), /exactly one/);
});

test('rehearsal cars cover every pin and component outcome', () => {
  const vehicle = (id) => ({...shelbyBundle(), car_id: id});
  const asec = {release_id: '5', version: 'v1', vehicles: ['a', 'b', 'c', 'd', 'e'].map(vehicle)};
  const cars = rehearsalCars({asec, a9garage: {release_id: '6', version: 'v1', vehicles: []}});
  const expected = cars.map((c) => c.expect).sort();
  assert.deepEqual(expected, [
    'component_missing', 'pointer_inactive', 'recoverable', 'recoverable_incomplete',
    'release_unavailable', 'release_unavailable', 'release_vehicle_missing',
  ]);
  assert.equal(new Set(cars.map((c) => c.car.raw.carId)).size, cars.length, 'car ids are unique per workspace');
  const seeded = {workspace_id: 'w', expected: Object.fromEntries(cars.map((c) => [c.car.raw.carId, c.expect]))};
  const snapshot = {recovery_checks: {rows: cars.map((c) => ({workspace_id: 'w', car_id: c.car.raw.carId, status: c.expect}))}};
  assert.equal(verifyRehearsalChecks(snapshot, seeded).ok, true);
  snapshot.recovery_checks.rows[0].status = 'recoverable_incomplete';
  assert.equal(verifyRehearsalChecks(snapshot, seeded).ok, false);
});

test('measurement guards and stats', () => {
  assert.throws(() => resolveMeasurePlan([]), /--build and\/or --api/);
  assert.throws(() => resolveMeasurePlan(['--api'], {GL_DB_PORT: '5545', GL_DB_PASSWORD: 'x'}), /5556 only/);
  assert.throws(() => resolveMeasurePlan(['--api'], {GL_DB_PORT: '5556'}), /GL_DB_PASSWORD/);
  assert.equal(resolveMeasurePlan(['--build']).api, false);
  assert.deepEqual(stats([3, 1, 2]), {n: 3, min: 1, mean: 2, p95: 3, max: 3, total: 6});
  assert.equal(stats([]), null);
});

test('recovery tool is read-only and the seed tool never touches pointers or catalog rows', () => {
  const recovery = fs.readFileSync(new URL('../tools/evo-release-recovery.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(recovery, /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP)\s/);
  assert.doesNotMatch(recovery, /publishEvoReleases|activateEvoRelease|rollbackEvoRelease/);
  assert.match(recovery, /default_transaction_read_only=on/);
  assert.match(recovery, /READ ONLY/);
  const seed = fs.readFileSync(new URL('../tools/evo-restore-rehearsal-seed.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(seed, /evo_reference_pointers\s*\(|INSERT INTO (catalog_releases|evo_parts|car_versions|evo_reference)/);
  assert.doesNotMatch(seed, /activateEvoRelease|rollbackEvoRelease|publishEvoReleases/);
  const measure = fs.readFileSync(new URL('../tools/evo-release-measure.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(measure, /activateEvoRelease|rollbackEvoRelease/);
  const hci = fs.readFileSync(new URL('../tools/evo-stage-g-hci-capture.mjs', import.meta.url), 'utf8');
  assert.match(hci, /mockStageGApi\(page, origin\)/);
  assert.match(hci, /VITE_GL_API_URL = 'http:\/\/127\.0\.0\.1:9'/, 'captures never reach a real API');
  assert.doesNotMatch(hci, /from '\.\.\/server\/|from 'pg'/);
});

test('backup and rehearsal scripts stay on isolated 5556 and never activate pointers', () => {
  const read = (name) => fs.readFileSync(new URL(`../scripts/${name}`, import.meta.url), 'utf8');
  const lib = read('gl-lib.sh');
  assert.match(lib, /^GL_ISOLATED_PORT=5556$/m, 'isolated port is fixed, not overridable');
  assert.match(lib, /gl_require_rehearsal_db "\$1"\n {2}gl_isolated_psql postgres -qc "DROP DATABASE/);
  for (const name of ['gl-evo-backup.sh', 'gl-evo-restore-rehearsal.sh']) {
    const script = read(name);
    assert.match(script, /gl_isolated_validate/);
    assert.doesNotMatch(script, /gl_psql |gl_compose|docker compose/);
    assert.doesNotMatch(script, /GL_DB_PORT=55(44|45)|--port=55(44|45)|-p\s*55(44|45)|:55(44|45)\b/);
    assert.doesNotMatch(script, /--activate|--rollback|evo_reference_pointers\s+(SET|VALUES)/);
    assert.doesNotMatch(script, /DROP DATABASE/, 'drops go through the prefix-guarded helper');
  }
  const rehearsal = read('gl-evo-restore-rehearsal.sh');
  assert.match(rehearsal, /DB_A="\$\{GL_REHEARSAL_DB_PREFIX\}/);
  assert.match(rehearsal, /phase4_source_unchanged=ok/);
});
